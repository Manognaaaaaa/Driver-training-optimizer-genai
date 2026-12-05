"""Provider HTTP behaviour, tested with httpx.MockTransport (no network)."""

import json

import httpx
import pytest

from app.config import Settings
from app.llm.base import LLMError, LLMRequest
from app.llm.providers import OpenAICompatibleProvider, build_providers, groq_extra_params, parse_json_text
from app.llm.schemas import SmokeTestReply

SECRET = "gsk_test_secret_value_123"


def make_request(task: str = "parser", **kw) -> LLMRequest:
    return LLMRequest(
        task=task, messages=[{"role": "user", "content": "Say ok in JSON"}],
        response_schema=SmokeTestReply, prompt_version="smoke_v1", **kw,
    )


def provider_with(handler, **kw) -> OpenAICompatibleProvider:
    defaults = dict(name="groq", base_url="https://example.test/v1", api_key=SECRET, model_for_task={}, default_model="m")
    defaults.update(kw)
    return OpenAICompatibleProvider(**defaults, transport=httpx.MockTransport(handler))


def ok_body(content: str, usage: dict | None = None) -> dict:
    body = {"choices": [{"message": {"role": "assistant", "content": content}}]}
    if usage is not None:
        body["usage"] = usage
    return body


def test_sends_json_mode_and_reads_usage():
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["auth"] = req.headers.get("authorization")
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json=ok_body('{"ok": true, "echo": "a"}', {"prompt_tokens": 12, "completion_tokens": 5}))

    p = provider_with(handler, max_tokens_param="max_completion_tokens")
    reply = p.complete([{"role": "user", "content": "hi"}], "m", make_request(max_tokens=50))
    assert seen["url"] == "https://example.test/v1/chat/completions"
    assert seen["auth"] == f"Bearer {SECRET}"
    assert seen["body"]["response_format"] == {"type": "json_object"}
    assert seen["body"]["max_completion_tokens"] == 50
    assert (reply.input_tokens, reply.output_tokens, reply.usage_estimated) == (12, 5, False)


def test_estimates_tokens_without_usage():
    p = provider_with(lambda req: httpx.Response(200, json=ok_body("x" * 40)))
    reply = p.complete([{"role": "user", "content": "y" * 80}], "m", make_request())
    assert (reply.input_tokens, reply.output_tokens, reply.usage_estimated) == (20, 10, True)


def test_429_maps_to_rate_limited_with_retry_after():
    p = provider_with(lambda req: httpx.Response(429, headers={"retry-after": "3"}, json={"error": {"message": "slow down"}}))
    with pytest.raises(LLMError) as exc:
        p.complete([{"role": "user", "content": "hi"}], "m", make_request())
    assert exc.value.kind == "rate_limited"
    assert exc.value.retry_after == 3.0
    assert SECRET not in str(exc.value)


def test_5xx_maps_to_http_error():
    p = provider_with(lambda req: httpx.Response(503, text="busy"))
    with pytest.raises(LLMError) as exc:
        p.complete([{"role": "user", "content": "hi"}], "m", make_request())
    assert exc.value.kind == "http_error"


def test_timeout_maps_to_timeout():
    def handler(req):
        raise httpx.ReadTimeout("slow", request=req)

    with pytest.raises(LLMError) as exc:
        provider_with(handler).complete([{"role": "user", "content": "hi"}], "m", make_request())
    assert exc.value.kind == "timeout"


def test_retries_once_without_response_format_when_rejected():
    bodies = []

    def handler(req):
        body = json.loads(req.content)
        bodies.append(body)
        if "response_format" in body:
            return httpx.Response(400, json={"error": {"message": "response_format is not supported"}})
        return httpx.Response(200, json=ok_body('Sure: {"ok": true, "echo": "b"}'))

    p = provider_with(handler)
    reply = p.complete([{"role": "user", "content": "hi"}], "m", make_request())
    assert len(bodies) == 2 and "response_format" not in bodies[1]
    assert parse_json_text(reply.text) == {"ok": True, "echo": "b"}
    assert p.supports_json_mode is False


def test_groq_reasoning_params_per_task_and_override():
    assert groq_extra_params("openai/gpt-oss-120b", make_request("strategist")) == {
        "reasoning_effort": "medium", "include_reasoning": False,
    }
    assert groq_extra_params("openai/gpt-oss-20b", make_request("parser"))["reasoning_effort"] == "low"
    assert groq_extra_params("openai/gpt-oss-20b", make_request("parser", reasoning_effort="high"))["reasoning_effort"] == "high"
    assert groq_extra_params("llama-3.1-8b-instant", make_request("parser")) == {}


def test_keyless_provider_probes_models_and_caches():
    calls = []

    def handler(req):
        calls.append(str(req.url))
        return httpx.Response(200, json={"data": []})

    p = provider_with(handler, name="ollama", api_key=None, requires_key=False)
    assert p.is_available() and p.is_available()
    assert calls == ["https://example.test/v1/models"]


def test_build_providers_skips_nothing_but_marks_configured():
    s = Settings(_env_file=None, GROQ_API_KEY="k", GEMINI_API_KEY="", PROVIDER_ORDER="groq,gemini,ollama")
    names = [(p.name, p.configured) for p in build_providers(s)]
    assert names == [("groq", True), ("gemini", False), ("ollama", True)]
    groq = build_providers(s)[0]
    assert groq.model_for("strategist") == s.STRATEGIST_MODEL
    assert groq.model_for("smoke") == s.PARSER_MODEL


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ('{"ok": true, "echo": "x"}', {"ok": True, "echo": "x"}),
        ('```json\n{"ok": true, "echo": "x"}\n```', {"ok": True, "echo": "x"}),
        ('Here you go: {"ok": false, "echo": "y"} thanks', {"ok": False, "echo": "y"}),
    ],
)
def test_parse_json_text(text, expected):
    assert parse_json_text(text) == expected


@pytest.mark.parametrize("text", ["no json here", '{"ok": tru'])
def test_parse_json_text_rejects(text):
    with pytest.raises(ValueError):
        parse_json_text(text)
