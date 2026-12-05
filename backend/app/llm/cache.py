"""LLM response cache on the llm_cache table.

Key = sha256 of canonical JSON of {task, prompt_version, model, messages, temperature, sample_nonce}.
Repeat calls with the same key cost 0 tokens. The strategist passes a sample_nonce so fresh runs
stay random, while demo mode can replay a stored run.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from sqlalchemy.orm import Session

from app.models import LLMCache


def cache_key(
    task: str,
    prompt_version: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    sample_nonce: str | None,
) -> str:
    canonical = json.dumps(
        {
            "task": task,
            "prompt_version": prompt_version,
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "sample_nonce": sample_nonce,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def cache_get(db: Session, key: str) -> dict[str, Any] | None:
    row = db.get(LLMCache, key)
    return dict(row.response) if row else None


def cache_put(db: Session, key: str, *, task: str, model: str, prompt_version: str, response: dict[str, Any]) -> None:
    row = db.get(LLMCache, key)
    if row is None:
        db.add(LLMCache(key=key, task=task, model=model, prompt_version=prompt_version, response=response))
    else:
        row.response = response
    db.commit()
