"""Live updates over Server-Sent Events (Phase 11): GET /api/live/stream."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.live.bus import bus, sse_format

router = APIRouter(prefix="/live", tags=["live"])

KEEP_ALIVE_SECONDS = 15


@router.get("/stream")
async def stream(request: Request, max_events: int | None = Query(None, ge=1, le=1000,
                                                                  description="Stop after this many events (tests)")):
    """One event per change, as `data: {"id", "type", "data", "at"}`. Starts with a `hello` event."""
    sub = bus.subscribe()

    async def events():
        sent = 0
        try:
            yield "retry: 3000\n" + sse_format(bus.make("hello", {"subscribers": bus.subscribers}))
            sent += 1
            while max_events is None or sent < max_events:
                try:
                    ev = await asyncio.wait_for(sub.queue.get(), KEEP_ALIVE_SECONDS)
                except TimeoutError:
                    if await request.is_disconnected():
                        break
                    yield ": keep-alive\n\n"
                    continue
                yield sse_format(ev)
                sent += 1
        finally:
            bus.unsubscribe(sub)

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
