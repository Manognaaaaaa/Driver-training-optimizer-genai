"""FakeLLMClient: a scripted provider for tests (CLAUDE.md rule 7, no network in tests)."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.llm.base import LLMError, LLMRequest, ProviderReply, estimate_tokens

ScriptItem = dict[str, Any] | str | LLMError | Callable[[list[dict[str, str]]], Any]


@dataclass
class FakeCall:
    task: str
    model: str
    messages: list[dict[str, str]]


@dataclass
class FakeLLMClient:
    """Plays back scripted replies per task, in order.

    script = {"parser": [{"ok": True, "echo": "hi"}, "not json", LLMError("rate_limited")]}
    - dict: returned as JSON text
    - str: returned as raw text (use it to simulate broken JSON)
    - LLMError: raised
    - callable: called with the messages; its result is used as above (for replies that depend on the prompt)
    """

    script: dict[str, list[ScriptItem]]
    name: str = "fake"
    model: str = "fake-model"
    available: bool = True
    calls: list[FakeCall] = field(default_factory=list)

    def __post_init__(self) -> None:
        self._queues = {task: list(items) for task, items in self.script.items()}

    def model_for(self, task: str) -> str:
        return self.model

    def is_available(self) -> bool:
        return self.available

    def complete(self, messages: list[dict[str, str]], model: str, request: LLMRequest) -> ProviderReply:
        self.calls.append(FakeCall(task=request.task, model=model, messages=[dict(m) for m in messages]))
        queue = self._queues.get(request.task)
        if not queue:
            raise AssertionError(f"FakeLLMClient '{self.name}' has no scripted reply left for task '{request.task}'")
        item = queue.pop(0)
        if callable(item):
            item = item([dict(m) for m in messages])
        if isinstance(item, LLMError):
            raise item
        text = item if isinstance(item, str) else json.dumps(item)
        prompt_text = "".join(m["content"] for m in messages)
        return ProviderReply(text=text, input_tokens=estimate_tokens(prompt_text), output_tokens=estimate_tokens(text))

    def remaining(self, task: str) -> int:
        return len(self._queues.get(task, []))
