"""Token budgets per (provider, model): a rolling 60-second window and a calendar day.

Provider rate limits are real-world limits, so this uses wall-clock time, not the simulated
clock (CLAUDE.md rule 6 is about domain time). Groq limits are per model.
"""

from __future__ import annotations

import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import LLMCall

Decision = Literal["ok", "skip"]


@dataclass(frozen=True)
class Limits:
    tpm: int = 0  # 0 = no limit
    tpd: int = 0


def limits_from_settings(settings: Settings) -> dict[str, Limits]:
    return {
        "groq": Limits(settings.GROQ_TPM_LIMIT, settings.GROQ_TPD_LIMIT),
        "gemini": Limits(settings.GEMINI_TPM_LIMIT, settings.GEMINI_TPD_LIMIT),
        "ollama": Limits(),
    }


class TokenBudget:
    def __init__(
        self,
        limits: dict[str, Limits],
        clock: Callable[[], float] = time.time,
        today: Callable[[], date] = date.today,
    ) -> None:
        self.limits = limits
        self._clock = clock
        self._today = today
        self._minute: dict[tuple[str, str], deque[tuple[float, int]]] = {}
        self._day: dict[tuple[str, str], int] = {}
        self._day_date = today()

    def _roll_day(self) -> None:
        if self._today() != self._day_date:
            self._day_date = self._today()
            self._day.clear()

    def _minute_total(self, key: tuple[str, str]) -> int:
        window = self._minute.setdefault(key, deque())
        cutoff = self._clock() - 60.0
        while window and window[0][0] < cutoff:
            window.popleft()
        return sum(tokens for _, tokens in window)

    def used(self, provider: str, model: str) -> tuple[int, int]:
        """(tokens in the last 60 seconds, tokens today)."""
        self._roll_day()
        key = (provider, model)
        return self._minute_total(key), self._day.get(key, 0)

    def before_call(self, provider: str, model: str, estimated_tokens: int) -> Decision:
        limits = self.limits.get(provider, Limits())
        minute_used, day_used = self.used(provider, model)
        if limits.tpm and minute_used + estimated_tokens > limits.tpm:
            return "skip"
        if limits.tpd and day_used + estimated_tokens > limits.tpd:
            return "skip"
        return "ok"

    def record(self, provider: str, model: str, tokens: int, at: float | None = None) -> None:
        if tokens <= 0:
            return
        self._roll_day()
        key = (provider, model)
        self._minute.setdefault(key, deque()).append((self._clock() if at is None else at, tokens))
        self._day[key] = self._day.get(key, 0) + tokens

    def rebuild_from_db(self, db: Session) -> None:
        """Reload today's usage from llm_calls (cache hits excluded), e.g. after a restart."""
        self._minute.clear()
        self._day.clear()
        self._day_date = self._today()
        start = datetime.combine(self._day_date, datetime.min.time())
        rows = db.execute(
            select(LLMCall.provider, LLMCall.model, LLMCall.input_tokens, LLMCall.output_tokens, LLMCall.created_at)
            .where(LLMCall.created_at >= start, LLMCall.created_at < start + timedelta(days=1))
            .where(LLMCall.cache_hit.is_(False))
        ).all()
        now_wall = datetime.now()
        for provider, model, inp, out, created_at in rows:
            age = (now_wall - created_at).total_seconds()
            self.record(provider, model, (inp or 0) + (out or 0), at=self._clock() - max(age, 0.0))


def estimate_request_tokens(messages: list[dict[str, str]], max_tokens: int) -> int:
    """Worst-case tokens for a call: prompt characters / 4 plus the reply limit."""
    return sum(len(m["content"]) for m in messages) // 4 + max_tokens
