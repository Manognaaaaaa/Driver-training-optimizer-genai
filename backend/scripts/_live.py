"""Helpers shared by the live scripts (strategist_smoke, parser_eval). They call the real LLM."""

from __future__ import annotations

import time

from app.llm.base import LLMRequest, LLMResult
from app.llm.budget import estimate_request_tokens
from app.llm.router import LLMRouter

MAX_WAIT = 60.0


def waiting_call(router: LLMRouter, wait: bool, max_wait: float = MAX_WAIT):
    """router.call, but first wait (up to max_wait seconds) until Groq's rolling minute has room for
    this request, so a script's calls all go to Groq instead of falling back."""
    def call(request: LLMRequest) -> LLMResult:
        if wait:
            groq = next((p for p in router.configured_providers() if p.name == "groq"), None)
            if groq is not None:
                model = groq.model_for(request.task)
                need = estimate_request_tokens(request.message_dicts(), request.max_tokens)
                start = time.monotonic()
                while router.budget.before_call("groq", model, need) == "skip" and time.monotonic() - start < max_wait:
                    time.sleep(2)
        return router.call(request)
    return call
