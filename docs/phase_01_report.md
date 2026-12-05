# Phase 1 report: LLM layer

Status: done.

Phase 1 adds one way to call any LLM, with provider fallback, JSON validation, caching, token budgets and logging. Nothing in the app uses it yet except the smoke test and the LLM usage page.

## Design note

Every call goes through `app/llm/router.py` (CLAUDE.md rule 8). A feature builds an `LLMRequest` with a task, messages, a pydantic response schema and a prompt version. The router then does these steps in order:

1. **Cache.** It looks up the key `sha256(task, prompt_version, model, messages, temperature, sample_nonce)` for each configured provider's model.
   - `use` reads and writes the cache, `bypass` only writes, and `replay_only` only reads and raises `unavailable` on a miss.
   - With `LLM_DEMO_MODE=true`, every call tries a replay first and goes live only on a miss.
   - A cached reply that no longer fits the schema is treated as a miss.
2. **Providers** are tried in `PROVIDER_ORDER` (Groq, then Gemini, then Ollama).
   - A provider is skipped when it has no key or isn't reachable. For Ollama, reachability is a 2 second `GET /models`, cached for 60 seconds.
   - A provider is also skipped when the token budget says the call would go over the limit for that model.
3. **Retries.** A timeout or 5xx gets one retry after 1 second. A 429 gets one retry if `retry-after` is 5 seconds or less, and otherwise the router moves to the next provider.
4. **Validation.** The reply is parsed as JSON (code fences and text around the object are allowed) and validated with the response schema. If that fails, one repair message goes to the same provider. If the repaired reply also fails, the router moves to the next provider.
5. If every provider fails, the router raises `LLMError("unavailable")`, and the caller uses its own deterministic fallback.

Every attempt is written to `llm_calls`, including failed attempts and cache hits.

- Each row stores `prompt_version` and `prompt_preview` (the first 200 characters of the last user message). Full prompts are never stored.
- Error text is cut to 500 characters, and API key values are replaced with `***`.
- Each row is written in its own short database session, so a caller's rollback can't erase it.
- Budget skips are not attempts, so they are not logged.

**Token budget** (`budget.py`) keeps a rolling 60-second count and a calendar-day count for each provider and model.

- Groq uses `GROQ_TPM_LIMIT` and `GROQ_TPD_LIMIT`, since its limits are per model.
- Gemini uses `GEMINI_TPM_LIMIT` and `GEMINI_TPD_LIMIT`, where 0 means off (the default). Ollama has no limit.
- The estimate for a call is the prompt characters divided by 4, plus `max_tokens`.
- The counts are rebuilt from today's `llm_calls` rows when the router starts.
- It uses real time, not the simulated clock, because provider limits are real-world limits.

**Testing.** `FakeLLMClient` stands in for a provider in tests. It plays back scripted replies per task (a dict, raw text, or an `LLMError`) and records every request it gets. An autouse fixture in `tests/conftest.py` blocks every real `httpx` connection, so any network call fails the test. Provider HTTP behaviour is tested with `httpx.MockTransport`.

### Provider details (from the docs, checked 2026-12-04)

| Provider | Token limit parameter | JSON mode | Notes |
|---|---|---|---|
| Groq | `max_completion_tokens` | `response_format: {"type": "json_object"}` | Limits are per model. The free gpt-oss limits are 8K TPM and 200K TPD. |
| Gemini (OpenAI-compatible) | `max_tokens` | Not confirmed in the docs. If a 400 mentions `response_format`, the provider retries once without it and stops sending it. | The smoke call worked with JSON mode on. |
| Ollama | `max_tokens` | `response_format` is supported | No key. The router checks it with `GET /v1/models`. |

All three providers returned a real `usage` object in the smoke test. If a provider ever sends none, tokens are estimated as characters / 4 and the smoke output marks them with `~`.

### Groq reasoning effort per task

The gpt-oss models always reason before answering, and those tokens count against the 8K TPM limit. Defaults live in `GROQ_REASONING_EFFORT` in `providers.py`, and `LLMRequest.reasoning_effort` can override them per call. Every gpt-oss call also sends `include_reasoning: false`, because nothing reads the reasoning text.

| Task | Effort | Why |
|---|---|---|
| strategist | medium | The main generative step: 5 varied strategies, refined from solver scores |
| synth | medium | One-time data generation, cached |
| parser, explainer, reminders, reviewer, smoke | low | Short JSON tasks. Code checks the facts afterwards. |

## Files

| File | What it holds |
|---|---|
| `app/llm/base.py` | `LLMRequest`, `LLMResult`, `LLMError` (7 kinds), `ProviderReply`, the `LLMProvider` protocol |
| `app/llm/providers.py` | `OpenAICompatibleProvider`, `build_providers(settings)`, `parse_json_text` |
| `app/llm/cache.py` | `cache_key`, `cache_get`, `cache_put` on `llm_cache` |
| `app/llm/budget.py` | `TokenBudget`, `estimate_request_tokens` |
| `app/llm/router.py` | `LLMRouter`, `get_router()`, `call(request)` |
| `app/llm/fake.py` | `FakeLLMClient` |
| `app/llm/schemas.py` | `SmokeTestReply` (later phases add their schemas here) |
| `app/llm/prompts/` | `load_prompt(task, version, **values)` and `smoke_v1.txt` |
| `app/routers/llm.py` | `GET /api/llm/usage`, `GET /api/llm/providers` |
| `scripts/llm_smoke.py` | Live smoke test: `python -m scripts.llm_smoke` |
| `frontend/src/pages/LlmUsagePage.tsx` | Provider status cards and a usage table with a Today / All time toggle |

Schema change: `llm_calls` has a new `prompt_preview` column. Delete `backend/training.db` after pulling, because there are no migrations yet.

New settings: `GEMINI_TPM_LIMIT=0` and `GEMINI_TPD_LIMIT=0` in `.env.example`.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 50 passed |
| `python -m scripts.llm_smoke` | Groq, Gemini and Ollama all answered |
| LLM usage page | Shows the smoke calls. All three providers show "Reachable". |
| `npm run build` | Passes with no type errors |

Smoke test output (second run, with Ollama's model already loaded):

```text
provider model                        status           in    out   latency  reply
------------------------------------------------------------------------------------------
groq     openai/gpt-oss-20b           ok              138     36     567ms  {"ok":true,"echo":"falcon"}
gemini   gemini-flash-lite-latest     ok               47     19    1062ms  { "ok": true, "echo": "comet" }
ollama   qwen2.5:7b                   ok               72     11    4598ms  {"ok":true,"echo":"harbor"}
------------------------------------------------------------------------------------------
~ = estimated as characters / 4 because the provider sent no usage numbers.
All configured providers answered.
```

On the first run, Ollama's first attempt timed out after 60 seconds while it loaded `qwen2.5:7b` into memory. The router retried once, as designed, and the retry answered in 20 seconds. The LLM usage page shows this as one failed attempt for Ollama.

## Notes for later phases

- Ollama is slow when the model is not loaded yet. It is the last fallback, so this only matters when Groq and Gemini both fail. If it becomes a problem, send a warm-up call at startup or raise `LLM_TIMEOUT_SECONDS`.
- Groq's reasoning docs advise putting instructions in the user message rather than a system prompt for gpt-oss. Keep this in mind when writing the Phase 2 and Phase 7 prompts.
- To use the router, a feature imports `call` from `app.llm.router`, builds an `LLMRequest` with a schema from `app.llm.schemas`, and catches `LLMError` with `kind == "unavailable"` to switch to its fallback.
