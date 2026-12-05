from datetime import date, datetime

from app.llm.budget import Limits, TokenBudget, estimate_request_tokens
from app.llm.cache import cache_get, cache_key, cache_put
from app.models import LLMCall

MSGS = [{"role": "user", "content": "hello"}]


def test_cache_key_is_stable_and_sensitive():
    base = cache_key("parser", "parser_v1", "m", MSGS, 0.0, None)
    assert base == cache_key("parser", "parser_v1", "m", [dict(MSGS[0])], 0.0, None)
    assert len(base) == 64
    for changed in (
        cache_key("explainer", "parser_v1", "m", MSGS, 0.0, None),
        cache_key("parser", "parser_v2", "m", MSGS, 0.0, None),
        cache_key("parser", "parser_v1", "m2", MSGS, 0.0, None),
        cache_key("parser", "parser_v1", "m", [{"role": "user", "content": "hi"}], 0.0, None),
        cache_key("parser", "parser_v1", "m", MSGS, 0.5, None),
        cache_key("parser", "parser_v1", "m", MSGS, 0.0, "nonce-1"),
    ):
        assert changed != base


def test_cache_put_get_and_upsert(db):
    key = cache_key("parser", "parser_v1", "m", MSGS, 0.0, None)
    assert cache_get(db, key) is None
    cache_put(db, key, task="parser", model="m", prompt_version="parser_v1", response={"raw_text": "a"})
    cache_put(db, key, task="parser", model="m", prompt_version="parser_v1", response={"raw_text": "b"})
    assert cache_get(db, key) == {"raw_text": "b"}


class FakeClock:
    def __init__(self, t: float = 1000.0):
        self.t = t

    def __call__(self) -> float:
        return self.t


def test_budget_minute_window_rolls_off():
    clock = FakeClock()
    b = TokenBudget({"groq": Limits(tpm=1000, tpd=0)}, clock=clock)
    b.record("groq", "m", 900)
    assert b.before_call("groq", "m", 200) == "skip"
    assert b.before_call("groq", "other-model", 200) == "ok"  # limits are per model
    clock.t += 61
    assert b.before_call("groq", "m", 200) == "ok"


def test_budget_day_limit_and_rollover():
    day = {"d": date(2026, 12, 5)}
    clock = FakeClock()
    b = TokenBudget({"groq": Limits(tpm=0, tpd=1000)}, clock=clock, today=lambda: day["d"])
    b.record("groq", "m", 950)
    clock.t += 3600
    assert b.before_call("groq", "m", 100) == "skip"
    day["d"] = date(2026, 12, 6)
    assert b.before_call("groq", "m", 100) == "ok"


def test_budget_no_limits_for_ollama():
    b = TokenBudget({"ollama": Limits()})
    b.record("ollama", "qwen", 10**9)
    assert b.before_call("ollama", "qwen", 10**9) == "ok"


def test_budget_rebuild_from_db_counts_today_without_cache_hits(db):
    now = datetime.now()
    common = dict(task="parser", prompt_version="p_v1", latency_ms=1, status="ok")
    db.add_all([
        LLMCall(provider="groq", model="m", input_tokens=300, output_tokens=200, created_at=now, **common),
        LLMCall(provider="groq", model="m", input_tokens=999, output_tokens=0, cache_hit=True, created_at=now, **common),
        LLMCall(provider="groq", model="m", input_tokens=999, output_tokens=0, created_at=datetime(2020, 1, 1), **common),
    ])
    db.commit()
    b = TokenBudget({"groq": Limits(tpm=1000, tpd=10_000)})
    b.rebuild_from_db(db)
    assert b.used("groq", "m") == (500, 500)


def test_estimate_request_tokens():
    assert estimate_request_tokens([{"role": "user", "content": "x" * 400}], 100) == 200
