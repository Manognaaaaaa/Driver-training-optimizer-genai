"""Core types for the LLM layer: request, result, errors and the provider interface.

Every LLM call in the app goes through app.llm.router (CLAUDE.md rule 8). Features build an
LLMRequest, the router picks a provider, validates the JSON and logs the call.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

CachePolicy = Literal["use", "bypass", "replay_only"]
ReasoningEffort = Literal["low", "medium", "high"]

ERROR_KINDS = (
    "rate_limited",
    "timeout",
    "http_error",
    "invalid_json",
    "schema_error",
    "unavailable",
    "budget_exceeded",
)
ErrorKind = Literal[
    "rate_limited", "timeout", "http_error", "invalid_json", "schema_error", "unavailable", "budget_exceeded",
]


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class LLMRequest(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    task: str
    messages: list[ChatMessage]
    response_schema: type[BaseModel]
    prompt_version: str
    temperature: float = 0.0
    max_tokens: int = 1024
    cache_policy: CachePolicy = "use"
    sample_nonce: str | None = None
    reasoning_effort: ReasoningEffort | None = None
    related_type: str | None = None
    related_id: int | None = None

    def message_dicts(self) -> list[dict[str, str]]:
        return [m.model_dump() for m in self.messages]

    def last_user_preview(self, limit: int = 200) -> str | None:
        for m in reversed(self.messages):
            if m.role == "user":
                return m.content[:limit]
        return None


class LLMResult(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    parsed: Any = Field(description="Instance of the request's response_schema")
    raw_text: str
    provider: str
    model: str
    cache_hit: bool = False
    input_tokens: int = 0
    output_tokens: int = 0
    tokens_estimated: bool = False  # True when the provider sent no usage and tokens are len/4
    latency_ms: int = 0
    fallback_used: bool = False


class LLMError(Exception):
    """A failed LLM call. `kind` is one of ERROR_KINDS; callers branch on it."""

    def __init__(self, kind: ErrorKind, message: str = "", retry_after: float | None = None):
        if kind not in ERROR_KINDS:
            raise ValueError(f"Unknown LLMError kind: {kind}")
        super().__init__(f"{kind}: {message}" if message else kind)
        self.kind = kind
        self.message = message
        self.retry_after = retry_after


@dataclass
class ProviderReply:
    text: str
    input_tokens: int
    output_tokens: int
    usage_estimated: bool = False


class LLMProvider(Protocol):
    """Anything the router can send a chat request to (real HTTP provider or FakeLLMClient)."""

    name: str

    def model_for(self, task: str) -> str: ...

    def is_available(self) -> bool: ...

    def complete(self, messages: list[dict[str, str]], model: str, request: LLMRequest) -> ProviderReply: ...


def estimate_tokens(text: str) -> int:
    """Rough token count when a provider returns no usage: about 4 characters per token."""
    return max(1, len(text) // 4) if text else 0
