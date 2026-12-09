"""Planner runs: start one in the background, read its progress and results, and the agent metrics."""

from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.database import get_db, get_engine
from app.llm.strategist import LLMCallFn, execute_run
from app.services import planner_runs as svc

router = APIRouter(prefix="/planner", tags=["planner"])


def get_llm_call() -> LLMCallFn:
    """The LLM entry point for the strategist (rule 8). Tests override it with a FakeLLMClient router."""
    from app.llm.router import call
    return call


def get_session_factory(engine: Engine = Depends(get_engine)) -> Callable[[], Session]:
    """The background run opens its own session: the request's session closes with the response."""
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class StartRun(BaseModel):
    alert_id: int


@router.post("/runs", status_code=202)
def start(body: StartRun, background: BackgroundTasks, db: Session = Depends(get_db),
          call: LLMCallFn = Depends(get_llm_call),
          factory: Callable[[], Session] = Depends(get_session_factory)) -> dict[str, Any]:
    run = svc.start_run(db, body.alert_id)
    background.add_task(execute_run, factory, run.id, call)
    return svc.run_view(db, run.id)


@router.get("/runs")
def list_runs(alert_id: int | None = None, limit: int = Query(10, ge=1, le=100),
              db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return svc.list_runs(db, alert_id, limit)


@router.get("/runs/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    return svc.run_view(db, run_id)


@router.get("/runs/{run_id}/timeline")
def get_timeline(run_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """The run step by step: alert, digest, LLM rounds, solver, reviewer, ranking, message, decision."""
    from app.services.audit_views import run_timeline
    return run_timeline(db, run_id)


@router.get("/metrics")
def get_metrics(db: Session = Depends(get_db)) -> dict[str, Any]:
    return svc.metrics(db)
