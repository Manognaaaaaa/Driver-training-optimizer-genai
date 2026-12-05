"""The one way to call an LLM (CLAUDE.md rule 8).

call(request) -> LLMResult
  1. Cache, per request.cache_policy (use | bypass | replay_only). Demo mode replays first.
  2. Providers in PROVIDER_ORDER, skipping unavailable ones and ones over their token budget.
     - timeout or 5xx: retry once after 1 second
     - 429: retry once if retry-after <= 5 seconds, otherwise move on
     - invalid JSON or schema error: send one repair message to the same provider, then move on
  3. Every provider failed: raise LLMError("unavailable"). Callers use their own fallback.

Every attempt, including failures and cache hits, is written to llm_calls (rule 9). Full prompts
and API keys are never stored: only prompt_version and a 200 character preview.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from functools import lru_cache
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.llm.base import LLMError, LLMProvider, LLMRequest, LLMResult, ProviderReply
from app.llm.budget import TokenBudget, estimate_request_tokens, limits_from_settings
from app.llm.cache import cache_get, cache_key, cache_put
from app.llm.providers import build_providers, parse_json_text
from app.models import LLMCall

REPAIR_MESSAGE = "Your last reply was not valid. Error: {error}. Reply with only the corrected JSON."
MAX_RETRY_AFTER_SECONDS = 5.0
RETRY_DELAY_SECONDS = 1.0
CACHE_PROVIDER = "cache"

# llm_calls.status allows: ok, invalid_json, schema_error, rate_limited, error, fallback
_STATUS_FOR_KIND = {"invalid_json": "invalid_json", "schema_error": "schema_error", "rate_limited": "rate_limited"}


def validate_reply(text: str, schema: type[BaseModel]) -> BaseModel:
    """Parse model text as JSON and validate it. Raises LLMError(invalid_json | schema_error)."""
    try:
        data = parse_json_text(text)
    except ValueError as exc:
        raise LLMError("invalid_json", str(exc)) from exc
    try:
        return schema.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first.get("loc", ())) or "reply"
        raise LLMError("schema_error", f"{where}: {first.get('msg', 'invalid value')}") from exc


class LLMRouter:
    def __init__(
        self,
        providers: Sequence[LLMProvider],
        session_factory: Callable[[], Session],
        settings: Settings,
        budget: TokenBudget | None = None,
        sleep: Callable[[float], None] = time.sleep,
        timer: Callable[[], float] = time.perf_counter,
    ) -> None:
        self.providers = list(providers)
        self.session_factory = session_factory
        self.settings = settings
        self.budget = budget or TokenBudget(limits_from_settings(settings))
        self.sleep = sleep
        self.timer = timer

    # ---- public ---------------------------------------------------------------------------

    def call(self, request: LLMRequest) -> LLMResult:
        if self.settings.LLM_DEMO_MODE and request.cache_policy != "replay_only":
            try:
                return self._call(request.model_copy(update={"cache_policy": "replay_only"}))
            except LLMError as exc:
                if exc.kind != "unavailable":
                    raise
            request = request.model_copy(update={"cache_policy": "use"})
        return self._call(request)

    def configured_providers(self) -> list[LLMProvider]:
        return [p for p in self.providers if getattr(p, "configured", True)]

    # ---- flow -----------------------------------------------------------------------------

    def _call(self, request: LLMRequest) -> LLMResult:
        messages = request.message_dicts()
        providers = self.configured_providers()

        cached = self._read_cache(request, messages, providers)
        if cached is not None:
            return cached
        if request.cache_policy == "replay_only":
            raise LLMError("unavailable", f"No cached reply for task '{request.task}' (replay only)")

        first_name = providers[0].name if providers else None
        reasons: list[str] = []
        for provider in providers:
            if not provider.is_available():
                reasons.append(f"{provider.name}: not reachable")
                continue
            model = provider.model_for(request.task)
            estimate = estimate_request_tokens(messages, request.max_tokens)
            if self.budget.before_call(provider.name, model, estimate) == "skip":
                reasons.append(f"{provider.name}: token budget reached for {model}")
                continue
            result = self._try_provider(provider, model, request, messages)
            if result is not None:
                result.fallback_used = provider.name != first_name
                return result
            reasons.append(f"{provider.name}: failed")

        detail = "; ".join(reasons) if reasons else "no LLM provider is configured"
        raise LLMError("unavailable", f"All LLM providers failed for task '{request.task}' ({detail})")

    def _cache_enabled(self, request: LLMRequest) -> bool:
        return self.settings.LLM_CACHE_ENABLED or request.cache_policy == "replay_only"

    def _read_cache(self, request: LLMRequest, messages: list[dict[str, str]], providers: list[LLMProvider]) -> LLMResult | None:
        if request.cache_policy == "bypass" or not self._cache_enabled(request):
            return None
        start = self.timer()
        for provider in providers:
            model = provider.model_for(request.task)
            key = cache_key(request.task, request.prompt_version, model, messages, request.temperature, request.sample_nonce)
            with self.session_factory() as db:
                stored = cache_get(db, key)
            if stored is None:
                continue
            try:
                parsed = validate_reply(stored["raw_text"], request.response_schema)
            except (LLMError, KeyError):
                continue  # schema changed since this was cached: treat as a miss
            latency = self._ms_since(start)
            self._log(request, provider=CACHE_PROVIDER, model=model, status="ok", cache_hit=True, latency_ms=latency)
            return LLMResult(
                parsed=parsed, raw_text=stored["raw_text"], provider=CACHE_PROVIDER, model=model,
                cache_hit=True, latency_ms=latency,
            )
        return None

    def _try_provider(self, provider: LLMProvider, model: str, request: LLMRequest, messages: list[dict[str, str]]) -> LLMResult | None:
        conversation = list(messages)
        for repair_round in range(2):
            sent = self._send_with_retries(provider, model, request, conversation)
            if sent is None:
                return None
            reply, latency = sent
            self.budget.record(provider.name, model, reply.input_tokens + reply.output_tokens)
            try:
                parsed = validate_reply(reply.text, request.response_schema)
            except LLMError as exc:
                self._log(request, provider=provider.name, model=model, status=exc.kind, reply=reply,
                          latency_ms=latency, error=exc.message, secrets=_secrets(provider))
                if repair_round == 0:
                    conversation = conversation + [
                        {"role": "assistant", "content": reply.text},
                        {"role": "user", "content": REPAIR_MESSAGE.format(error=exc.message)},
                    ]
                    continue
                return None

            self._log(request, provider=provider.name, model=model, status="ok", reply=reply, latency_ms=latency)
            self._write_cache(request, model, messages, provider.name, reply.text)
            return LLMResult(
                parsed=parsed, raw_text=reply.text, provider=provider.name, model=model,
                input_tokens=reply.input_tokens, output_tokens=reply.output_tokens,
                tokens_estimated=reply.usage_estimated, latency_ms=latency,
            )
        return None

    def _send_with_retries(
        self, provider: LLMProvider, model: str, request: LLMRequest, conversation: list[dict[str, str]],
    ) -> tuple[ProviderReply, int] | None:
        retried = False
        while True:
            start = self.timer()
            try:
                reply = provider.complete(conversation, model, request)
                return reply, self._ms_since(start)
            except LLMError as exc:
                self._log(request, provider=provider.name, model=model, status=_STATUS_FOR_KIND.get(exc.kind, "error"),
                          latency_ms=self._ms_since(start), error=f"{exc.kind}: {exc.message}", secrets=_secrets(provider))
                if retried:
                    return None
                if exc.kind in ("timeout", "http_error"):
                    self.sleep(RETRY_DELAY_SECONDS)
                elif exc.kind == "rate_limited" and exc.retry_after is not None and exc.retry_after <= MAX_RETRY_AFTER_SECONDS:
                    self.sleep(exc.retry_after)
                else:
                    return None
                retried = True

    def _write_cache(self, request: LLMRequest, model: str, messages: list[dict[str, str]], provider: str, text: str) -> None:
        if request.cache_policy not in ("use", "bypass") or not self.settings.LLM_CACHE_ENABLED:
            return
        key = cache_key(request.task, request.prompt_version, model, messages, request.temperature, request.sample_nonce)
        with self.session_factory() as db:
            cache_put(db, key, task=request.task, model=model, prompt_version=request.prompt_version,
                      response={"raw_text": text, "provider": provider, "model": model})

    # ---- logging --------------------------------------------------------------------------

    def _log(
        self,
        request: LLMRequest,
        *,
        provider: str,
        model: str,
        status: str,
        latency_ms: int,
        cache_hit: bool = False,
        reply: ProviderReply | None = None,
        error: str | None = None,
        secrets: Sequence[str] = (),
    ) -> None:
        if error:
            for secret in secrets:
                error = error.replace(secret, "***")
            error = error[:500]
        row = LLMCall(
            task=request.task,
            provider=provider,
            model=model,
            prompt_version=request.prompt_version,
            prompt_preview=request.last_user_preview(),
            cache_hit=cache_hit,
            input_tokens=reply.input_tokens if reply else 0,
            output_tokens=reply.output_tokens if reply else 0,
            latency_ms=latency_ms,
            status=status,
            error=error,
            related_type=request.related_type,
            related_id=request.related_id,
        )
        # Own short session, so a caller's rollback never erases the log.
        with self.session_factory() as db:
            db.add(row)
            db.commit()

    def _ms_since(self, start: float) -> int:
        return int(round((self.timer() - start) * 1000))


def _secrets(provider: Any) -> list[str]:
    getter = getattr(provider, "secrets", None)
    return list(getter()) if callable(getter) else []


# ---- default router -------------------------------------------------------------------------

@lru_cache
def get_router() -> LLMRouter:
    """The app-wide router with real providers. Tests build their own LLMRouter instead."""
    from app.database import SessionLocal

    settings = get_settings()
    router = LLMRouter(build_providers(settings), SessionLocal, settings)
    with SessionLocal() as db:
        router.budget.rebuild_from_db(db)
    return router


def call(request: LLMRequest) -> LLMResult:
    return get_router().call(request)
