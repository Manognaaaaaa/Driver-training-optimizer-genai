"""Router behaviour with FakeLLMClient only (no network)."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.llm.base import LLMError, LLMRequest
from app.llm.budget import Limits, TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.prompts import PromptError, load_prompt
from app.llm.router import REPAIR_MESSAGE, LLMRouter
from app.llm.schemas import SmokeTestReply
from app.models import LLMCache, LLMCall

GOOD = {"ok": True, "echo": "hello"}
SECRET = "sk-very-secret-key-000"


class KeyedFake(FakeLLMClient):
    """A fake that, like a real provider, holds an API key the router must never log."""

    def secrets(self):
        return [SECRET]


def settings(**overrides) -> Settings:
    base = dict(LLM_CACHE_ENABLED=True, LLM_DEMO_MODE=False)
    base.update(overrides)
    return Settings(_env_file=None, **base)


def make_router(engine, providers, budget=None, **setting_overrides):
    sleeps: list[float] = []
    router = LLMRouter(
        providers,
        sessionmaker(bind=engine, expire_on_commit=False),
        settings(**setting_overrides),
        budget=budget or TokenBudget({}),
        sleep=sleeps.append,
    )
    return router, sleeps


def req(task="parser", cache_policy="use", nonce=None, text="Please echo hello") -> LLMRequest:
    return LLMRequest(
        task=task,
        messages=[{"role": "system", "content": "You reply in JSON."}, {"role": "user", "content": text}],
        response_schema=SmokeTestReply,
        prompt_version="smoke_v1",
        cache_policy=cache_policy,
        sample_nonce=nonce,
    )


def calls(db):
    return db.scalars(select(LLMCall).order_by(LLMCall.id)).all()


# ---- the cases from the Phase 1 prompt ------------------------------------------------------

def test_cache_hit_returns_cached_result_with_zero_tokens(engine, db):
    fake = FakeLLMClient({"parser": [GOOD]})
    router, _ = make_router(engine, [fake])

    first = router.call(req())
    second = router.call(req())

    assert first.cache_hit is False and first.input_tokens > 0
    assert second.cache_hit is True
    assert (second.input_tokens, second.output_tokens) == (0, 0)
    assert second.parsed == SmokeTestReply(**GOOD)
    assert len(fake.calls) == 1
    rows = calls(db)
    assert [(r.provider, r.cache_hit, r.input_tokens + r.output_tokens) for r in rows][-1] == ("cache", True, 0)


def test_different_sample_nonce_is_a_cache_miss(engine):
    fake = FakeLLMClient({"strategist": [GOOD, {"ok": True, "echo": "again"}]})
    router, _ = make_router(engine, [fake])

    a = router.call(req("strategist", nonce="run-1"))
    b = router.call(req("strategist", nonce="run-2"))
    c = router.call(req("strategist", nonce="run-1"))

    assert (a.cache_hit, b.cache_hit, c.cache_hit) == (False, False, True)
    assert b.parsed.echo == "again"
    assert len(fake.calls) == 2


def test_rate_limit_falls_through_to_next_provider(engine, db):
    p1 = FakeLLMClient({"parser": [LLMError("rate_limited", "429", retry_after=30)]}, name="groq")
    p2 = FakeLLMClient({"parser": [GOOD]}, name="gemini")
    router, sleeps = make_router(engine, [p1, p2])

    result = router.call(req())

    assert result.provider == "gemini" and result.fallback_used is True
    assert sleeps == []  # retry-after over 5 seconds: no waiting
    assert [(r.provider, r.status) for r in calls(db)] == [("groq", "rate_limited"), ("gemini", "ok")]


def test_invalid_json_then_valid_repair_on_same_provider(engine, db):
    fake = FakeLLMClient({"parser": ['{"ok": true, "echo": ', GOOD]})
    router, _ = make_router(engine, [fake])

    result = router.call(req())

    assert result.provider == "fake" and result.fallback_used is False
    repair = fake.calls[1].messages
    assert repair[-2] == {"role": "assistant", "content": '{"ok": true, "echo": '}
    assert repair[-1]["role"] == "user"
    assert repair[-1]["content"].startswith("Your last reply was not valid. Error: ")
    assert repair[-1]["content"].endswith(". Reply with only the corrected JSON.")
    assert [r.status for r in calls(db)] == ["invalid_json", "ok"]


def test_invalid_twice_moves_to_next_provider(engine, db):
    p1 = FakeLLMClient({"parser": ["not json", {"ok": "maybe", "echo": 3}]}, name="groq")
    p2 = FakeLLMClient({"parser": [GOOD]}, name="ollama")
    router, _ = make_router(engine, [p1, p2])

    result = router.call(req())

    assert result.provider == "ollama" and result.fallback_used is True
    assert [(r.provider, r.status) for r in calls(db)] == [
        ("groq", "invalid_json"), ("groq", "schema_error"), ("ollama", "ok"),
    ]


def test_all_providers_fail_raises_unavailable(engine):
    p1 = FakeLLMClient({"parser": [LLMError("http_error", "500"), LLMError("http_error", "500")]}, name="groq")
    p2 = FakeLLMClient({"parser": ["nope", "still nope"]}, name="gemini")
    router, sleeps = make_router(engine, [p1, p2])

    with pytest.raises(LLMError) as exc:
        router.call(req())

    assert exc.value.kind == "unavailable"
    assert sleeps == [1.0]  # one retry after 1 second on the 5xx


def test_budget_skip_uses_next_provider(engine, db):
    budget = TokenBudget({"groq": Limits(tpm=100, tpd=0)})
    p1 = FakeLLMClient({"parser": [GOOD]}, name="groq")
    p2 = FakeLLMClient({"parser": [GOOD]}, name="gemini")
    router, _ = make_router(engine, [p1, p2], budget=budget)

    result = router.call(req())  # estimate includes max_tokens=1024 > 100

    assert result.provider == "gemini"
    assert p1.calls == []
    assert [r.provider for r in calls(db)] == ["gemini"]  # a skip is not an attempt


def test_replay_only_miss_raises_unavailable(engine, db):
    fake = FakeLLMClient({"parser": [GOOD]})
    router, _ = make_router(engine, [fake])

    with pytest.raises(LLMError) as exc:
        router.call(req(cache_policy="replay_only"))

    assert exc.value.kind == "unavailable"
    assert fake.calls == []


def test_every_attempt_logged_and_no_key_in_rows(engine, db):
    p1 = KeyedFake(
        {"parser": [LLMError("http_error", f"bad key {SECRET}"), LLMError("timeout", "slow"), "{bad"]},
        name="groq",
    )
    p2 = KeyedFake({"parser": ["also bad", GOOD]}, name="gemini")
    router, _ = make_router(engine, [p1, p2])

    router.call(req(text="x" * 500))

    rows = calls(db)
    assert [(r.provider, r.status) for r in rows] == [
        ("groq", "error"), ("groq", "error"), ("gemini", "invalid_json"), ("gemini", "ok"),
    ]
    for r in rows:
        assert r.prompt_version == "smoke_v1"
        assert r.prompt_preview == "x" * 200
        for value in vars(r).values():
            assert SECRET not in str(value)
    assert rows[0].error.startswith("http_error: bad key ***")


# ---- extra behaviour ------------------------------------------------------------------------

def test_short_retry_after_waits_and_retries_same_provider(engine):
    fake = FakeLLMClient({"parser": [LLMError("rate_limited", "429", retry_after=2), GOOD]})
    router, sleeps = make_router(engine, [fake])
    assert router.call(req()).provider == "fake"
    assert sleeps == [2]


def test_timeout_retried_once(engine, db):
    fake = FakeLLMClient({"parser": [LLMError("timeout", "slow"), GOOD]})
    router, sleeps = make_router(engine, [fake])
    assert router.call(req()).provider == "fake"
    assert sleeps == [1.0]
    assert [r.status for r in calls(db)] == ["error", "ok"]


def test_bypass_skips_read_but_writes_cache(engine, db):
    fake = FakeLLMClient({"parser": [GOOD, GOOD]})
    router, _ = make_router(engine, [fake])
    router.call(req(cache_policy="bypass"))
    router.call(req(cache_policy="bypass"))
    assert len(fake.calls) == 2
    assert len(db.scalars(select(LLMCache)).all()) == 1


def test_demo_mode_replays_then_goes_live(engine):
    fake = FakeLLMClient({"parser": [GOOD]})
    router, _ = make_router(engine, [fake], LLM_DEMO_MODE=True)
    live = router.call(req())
    replay = router.call(req())
    assert (live.cache_hit, replay.cache_hit) == (False, True)


def test_unavailable_provider_is_skipped(engine):
    down = FakeLLMClient({"parser": [GOOD]}, name="ollama", available=False)
    up = FakeLLMClient({"parser": [GOOD]}, name="gemini")
    router, _ = make_router(engine, [down, up])
    assert router.call(req()).provider == "gemini"
    assert down.calls == []


def test_cache_disabled_never_reads(engine):
    fake = FakeLLMClient({"parser": [GOOD, GOOD]})
    router, _ = make_router(engine, [fake], LLM_CACHE_ENABLED=False)
    router.call(req())
    assert router.call(req()).cache_hit is False


def test_repair_message_text_matches_spec():
    assert REPAIR_MESSAGE.format(error="E") == "Your last reply was not valid. Error: E. Reply with only the corrected JSON."


def test_load_prompt_fills_and_checks_placeholders():
    assert '"echo": the string "cat"' in load_prompt("smoke", 1, word="cat")
    with pytest.raises(PromptError):
        load_prompt("smoke", 1)
    with pytest.raises(PromptError):
        load_prompt("smoke", 99, word="cat")
