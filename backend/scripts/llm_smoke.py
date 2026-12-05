"""Live smoke test: one call to each configured LLM provider.

Run from backend/ with the venv active:
    python -m scripts.llm_smoke

Each provider gets its own one-provider router, so a failure is reported instead of silently
falling through to the next provider. Calls use cache_policy="bypass" and are logged to
llm_calls in the real database, so they appear on the LLM usage page.
"""

from __future__ import annotations

import sys

import app.models  # noqa: F401  (registers tables)
from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.llm.base import LLMError, LLMRequest
from app.llm.prompts import load_prompt, prompt_version
from app.llm.providers import build_providers
from app.llm.router import LLMRouter
from app.llm.schemas import SmokeTestReply

WORDS = {"groq": "falcon", "gemini": "comet", "ollama": "harbor"}


def main() -> int:
    Base.metadata.create_all(engine)
    settings = get_settings()
    providers = build_providers(settings)

    print(f"{'provider':<8} {'model':<28} {'status':<12} {'in':>6} {'out':>6} {'latency':>9}  reply")
    print("-" * 90)
    failures = 0
    for provider in providers:
        if not provider.configured:
            print(f"{provider.name:<8} {'-':<28} {'skipped':<12} {'':>6} {'':>6} {'':>9}  no API key set")
            continue
        model = provider.model_for("smoke")
        if not provider.is_available():
            failures += 1
            print(f"{provider.name:<8} {model:<28} {'unreachable':<12} {'':>6} {'':>6} {'':>9}  "
                  f"is the server running at {provider.base_url}?")
            continue

        word = WORDS.get(provider.name, "check")
        request = LLMRequest(
            task="smoke",
            messages=[{"role": "user", "content": load_prompt("smoke", 1, word=word)}],
            response_schema=SmokeTestReply,
            prompt_version=prompt_version("smoke", 1),
            temperature=0.0,
            max_tokens=256,
            cache_policy="bypass",
        )
        router = LLMRouter([provider], SessionLocal, settings)
        try:
            result = router.call(request)
        except LLMError as exc:
            failures += 1
            print(f"{provider.name:<8} {model:<28} {'FAILED':<12} {'':>6} {'':>6} {'':>9}  {exc}")
            continue

        reply = result.parsed
        status = "ok" if reply.ok and reply.echo == word else "wrong reply"
        if status != "ok":
            failures += 1
        mark = "~" if result.tokens_estimated else ""
        one_line = " ".join(result.raw_text.split())[:60]
        print(f"{provider.name:<8} {result.model:<28} {status:<12} {mark + str(result.input_tokens):>6} "
              f"{mark + str(result.output_tokens):>6} {result.latency_ms:>7}ms  {one_line}")

    print("-" * 90)
    print("~ = estimated as characters / 4 because the provider sent no usage numbers.")
    print("All configured providers answered." if failures == 0 else f"{failures} provider(s) failed.")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
