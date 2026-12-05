"""LLM usage and provider status for the LLM usage page."""

from datetime import date, datetime
from functools import lru_cache

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.llm.providers import OpenAICompatibleProvider, build_providers
from app.models import LLMCall

router = APIRouter(prefix="/llm", tags=["llm"])


class UsageRow(BaseModel):
    task: str
    provider: str
    model: str
    calls: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    cache_hits: int
    failures: int
    avg_latency_ms: int


class UsageResponse(BaseModel):
    today: list[UsageRow]
    all_time: list[UsageRow]


class ProviderStatus(BaseModel):
    name: str
    configured: bool
    reachable: bool
    models: list[str]


def usage_rows(db: Session, since: datetime | None = None) -> list[UsageRow]:
    stmt = select(
        LLMCall.task,
        LLMCall.provider,
        LLMCall.model,
        func.count().label("calls"),
        func.coalesce(func.sum(LLMCall.input_tokens), 0).label("input_tokens"),
        func.coalesce(func.sum(LLMCall.output_tokens), 0).label("output_tokens"),
        func.coalesce(func.sum(case((LLMCall.cache_hit.is_(True), 1), else_=0)), 0).label("cache_hits"),
        func.coalesce(func.sum(case((LLMCall.status != "ok", 1), else_=0)), 0).label("failures"),
        func.coalesce(func.avg(LLMCall.latency_ms), 0).label("avg_latency_ms"),
    ).group_by(LLMCall.task, LLMCall.provider, LLMCall.model).order_by(LLMCall.task, LLMCall.provider, LLMCall.model)
    if since is not None:
        stmt = stmt.where(LLMCall.created_at >= since)
    return [
        UsageRow(
            task=r.task, provider=r.provider, model=r.model, calls=r.calls,
            input_tokens=r.input_tokens, output_tokens=r.output_tokens,
            total_tokens=r.input_tokens + r.output_tokens,
            cache_hits=r.cache_hits, failures=r.failures, avg_latency_ms=round(r.avg_latency_ms),
        )
        for r in db.execute(stmt)
    ]


@router.get("/usage", response_model=UsageResponse)
def llm_usage(db: Session = Depends(get_db)) -> UsageResponse:
    """Real calendar day (provider limits are real-world), not the simulated clock."""
    start_of_today = datetime.combine(date.today(), datetime.min.time())
    return UsageResponse(today=usage_rows(db, since=start_of_today), all_time=usage_rows(db))


@lru_cache
def get_providers() -> list[OpenAICompatibleProvider]:
    """Shared provider objects, so their 60 second reachability cache works across requests."""
    return build_providers(get_settings())


@router.get("/providers", response_model=list[ProviderStatus])
def llm_providers(providers: list[OpenAICompatibleProvider] = Depends(get_providers)) -> list[ProviderStatus]:
    """Which providers are configured and reachable. Never returns keys or URLs."""
    return [
        ProviderStatus(
            name=p.name,
            configured=p.configured,
            reachable=p.probe() if p.configured else False,
            models=p.models(),
        )
        for p in providers
    ]
