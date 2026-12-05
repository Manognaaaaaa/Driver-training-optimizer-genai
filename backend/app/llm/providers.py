"""OpenAI-compatible chat completion providers (Groq, Gemini, Ollama).

Only app.llm.router uses these (CLAUDE.md rule 8). API keys live only in the Authorization
header and are never put into errors or logs.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable
from typing import Any

import httpx

from app.config import Settings
from app.llm.base import LLMError, LLMRequest, ProviderReply, estimate_tokens

TASKS = ("strategist", "synth", "parser", "explainer", "reminders", "reviewer", "smoke")

# Groq gpt-oss reasoning effort per task (decided in Phase 1). LLMRequest.reasoning_effort overrides.
GROQ_REASONING_EFFORT: dict[str, str] = {
    "strategist": "medium",
    "synth": "medium",
    "parser": "low",
    "explainer": "low",
    "reminders": "low",
    "reviewer": "low",
    "smoke": "low",
}

REACHABILITY_TTL_SECONDS = 60.0
REACHABILITY_TIMEOUT_SECONDS = 2.0

ExtraParams = Callable[[str, LLMRequest], dict[str, Any]]


def _no_extra(_model: str, _request: LLMRequest) -> dict[str, Any]:
    return {}


def groq_extra_params(model: str, request: LLMRequest) -> dict[str, Any]:
    if not model.startswith("openai/gpt-oss"):
        return {}
    effort = request.reasoning_effort or GROQ_REASONING_EFFORT.get(request.task, "low")
    return {"reasoning_effort": effort, "include_reasoning": False}


class OpenAICompatibleProvider:
    def __init__(
        self,
        name: str,
        base_url: str,
        api_key: str | None,
        model_for_task: dict[str, str],
        default_model: str,
        *,
        timeout_seconds: float = 60.0,
        max_tokens_param: str = "max_tokens",
        extra_params: ExtraParams = _no_extra,
        requires_key: bool = True,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.name = name
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key or ""
        self.model_for_task = dict(model_for_task)
        self.default_model = default_model
        self.timeout_seconds = timeout_seconds
        self.max_tokens_param = max_tokens_param
        self.extra_params = extra_params
        self.requires_key = requires_key
        self._transport = transport
        self.supports_json_mode = True
        self._reachable: tuple[float, bool] | None = None

    # ---- info -----------------------------------------------------------------------------

    @property
    def configured(self) -> bool:
        return bool(self._api_key) or not self.requires_key

    def model_for(self, task: str) -> str:
        return self.model_for_task.get(task, self.default_model)

    def models(self) -> list[str]:
        return sorted(set(self.model_for_task.values()) | {self.default_model})

    def secrets(self) -> list[str]:
        """Values that must never appear in logs (used by the router to scrub error text)."""
        return [self._api_key] if self._api_key else []

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        return headers

    def _client(self, timeout: float) -> httpx.Client:
        return httpx.Client(timeout=timeout, transport=self._transport)

    # ---- reachability ---------------------------------------------------------------------

    def probe(self) -> bool:
        """2 second GET /models, cached for 60 seconds."""
        now = time.monotonic()
        if self._reachable and now - self._reachable[0] < REACHABILITY_TTL_SECONDS:
            return self._reachable[1]
        ok = False
        if self.configured:
            try:
                with self._client(REACHABILITY_TIMEOUT_SECONDS) as client:
                    resp = client.get(f"{self.base_url}/models", headers=self._headers())
                ok = resp.status_code < 400
            except httpx.HTTPError:
                ok = False
        self._reachable = (now, ok)
        return ok

    def is_available(self) -> bool:
        """Hosted providers: available when a key is set. Keyless (Ollama): must answer /models."""
        if not self.configured:
            return False
        return self.probe() if not self.requires_key else True

    # ---- chat -----------------------------------------------------------------------------

    def _payload(self, messages: list[dict[str, str]], model: str, request: LLMRequest, json_mode: bool) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": request.temperature,
            self.max_tokens_param: request.max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        payload.update(self.extra_params(model, request))
        return payload

    def complete(self, messages: list[dict[str, str]], model: str, request: LLMRequest) -> ProviderReply:
        resp = self._post(self._payload(messages, model, request, self.supports_json_mode))
        if resp.status_code == 400 and self.supports_json_mode and "response_format" in resp.text:
            # Provider rejects JSON mode: remember that and retry once without it.
            self.supports_json_mode = False
            resp = self._post(self._payload(messages, model, request, json_mode=False))
        self._raise_for_status(resp)
        return self._parse_reply(resp, messages)

    def _post(self, payload: dict[str, Any]) -> httpx.Response:
        try:
            with self._client(self.timeout_seconds) as client:
                return client.post(f"{self.base_url}/chat/completions", json=payload, headers=self._headers())
        except httpx.TimeoutException as exc:
            raise LLMError("timeout", f"{self.name} did not answer in {self.timeout_seconds:.0f}s") from exc
        except httpx.HTTPError as exc:
            raise LLMError("http_error", f"{self.name} connection failed: {exc.__class__.__name__}") from exc

    def _raise_for_status(self, resp: httpx.Response) -> None:
        if resp.status_code < 400:
            return
        detail = _error_detail(resp)
        if resp.status_code == 429:
            raise LLMError("rate_limited", f"{self.name} 429: {detail}", retry_after=_retry_after(resp))
        raise LLMError("http_error", f"{self.name} {resp.status_code}: {detail}")

    def _parse_reply(self, resp: httpx.Response, messages: list[dict[str, str]]) -> ProviderReply:
        try:
            body = resp.json()
            text = body["choices"][0]["message"].get("content") or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMError("http_error", f"{self.name} returned an unexpected response shape") from exc

        usage = body.get("usage") or {}
        prompt_tokens = usage.get("prompt_tokens")
        completion_tokens = usage.get("completion_tokens")
        if isinstance(prompt_tokens, int) and isinstance(completion_tokens, int):
            return ProviderReply(text=text, input_tokens=prompt_tokens, output_tokens=completion_tokens)
        prompt_text = "".join(m["content"] for m in messages)
        return ProviderReply(
            text=text,
            input_tokens=estimate_tokens(prompt_text),
            output_tokens=estimate_tokens(text),
            usage_estimated=True,
        )


def _retry_after(resp: httpx.Response) -> float | None:
    value = resp.headers.get("retry-after")
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _error_detail(resp: httpx.Response) -> str:
    try:
        err = resp.json().get("error")
        if isinstance(err, dict) and err.get("message"):
            return str(err["message"])[:300]
        if isinstance(err, str):
            return err[:300]
    except (ValueError, AttributeError):
        pass
    return resp.text[:300]


# ---- JSON helpers ---------------------------------------------------------------------------

_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_json_text(text: str) -> Any:
    """Parse a JSON object from model text. Strips code fences, then reads the first {...} object.

    Raises ValueError when no JSON object can be read.
    """
    cleaned = _FENCE.sub("", text.strip()).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    if start == -1:
        raise ValueError("No JSON object found in the reply")
    try:
        obj, _end = json.JSONDecoder().raw_decode(cleaned[start:])
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON: {exc.msg} at position {exc.pos}") from exc
    return obj


# ---- factory --------------------------------------------------------------------------------

def build_providers(settings: Settings) -> list[OpenAICompatibleProvider]:
    """All providers named in PROVIDER_ORDER, in that order, whether configured or not."""
    timeout = float(settings.LLM_TIMEOUT_SECONDS)
    groq_models = {
        "strategist": settings.STRATEGIST_MODEL,
        "synth": settings.SYNTH_MODEL,
        "parser": settings.PARSER_MODEL,
        "explainer": settings.EXPLAINER_MODEL,
        "reminders": settings.REMINDER_MODEL,
        "reviewer": settings.REVIEWER_MODEL,
        "smoke": settings.PARSER_MODEL,
    }
    factories: dict[str, Callable[[], OpenAICompatibleProvider]] = {
        "groq": lambda: OpenAICompatibleProvider(
            "groq", settings.GROQ_BASE_URL, settings.GROQ_API_KEY, groq_models, settings.PARSER_MODEL,
            timeout_seconds=timeout, max_tokens_param="max_completion_tokens", extra_params=groq_extra_params,
        ),
        "gemini": lambda: OpenAICompatibleProvider(
            "gemini", settings.GEMINI_BASE_URL, settings.GEMINI_API_KEY, {}, settings.GEMINI_MODEL,
            timeout_seconds=timeout,
        ),
        "ollama": lambda: OpenAICompatibleProvider(
            "ollama", settings.OLLAMA_BASE_URL, None, {}, settings.OLLAMA_MODEL,
            timeout_seconds=timeout, requires_key=False,
        ),
    }
    providers = []
    for name in settings.provider_list:
        if name not in factories:
            raise ValueError(f"Unknown provider in PROVIDER_ORDER: {name}")
        providers.append(factories[name]())
    return providers
