"""FastAPI entry point. Run with: uvicorn app.main:app --reload"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

import app.models  # noqa: F401  (registers every table on Base.metadata)
from app.database import Base, SessionLocal, engine, ensure_columns
from app.services.planner_runs import fail_stale_runs
from app.routers import (alerts, audit, calendar, constraints, courses, depots, disruptions, drivers, enrollments, health,
                         fairness, live, llm, planner, reminders, responsible_ai, rooms, sessions, sim, solver, tracking, trainers)
from app.services.errors import DomainError
from app.simulator.clock import SimNotSeededError

ROUTERS = [health.router, llm.router, sim.router, depots.router, drivers.router, trainers.router, rooms.router,
           courses.router, sessions.router, enrollments.router, calendar.router,
           tracking.router, alerts.router, constraints.router, solver.router, planner.router,
           disruptions.router, reminders.router, live.router, fairness.router,
           responsible_ai.router, audit.router]

def frontend_origins() -> list[str]:
    """Origins from CORS_ORIGINS (comma-separated); localhost by default."""
    from app.config import get_settings
    return [o.strip().rstrip("/") for o in get_settings().CORS_ORIGINS.split(",") if o.strip()]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(engine)
    ensure_columns(engine)
    with SessionLocal() as db:
        fail_stale_runs(db)
    yield


def _validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Validation errors follow the {"detail": str, "code": str} convention."""
    parts = []
    for err in exc.errors():
        field = ".".join(str(p) for p in err.get("loc", ()) if p != "body")
        parts.append(f"{field}: {err.get('msg')}" if field else str(err.get("msg")))
    return JSONResponse(status_code=422, content={"detail": "; ".join(parts) or "Invalid request.",
                                                  "code": "validation_error"})


def _sim_not_seeded(_request: Request, exc: SimNotSeededError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": str(exc), "code": "sim_not_seeded"})


def _domain_error(_request: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse(status_code=exc.status, content={**exc.extra, "detail": exc.detail, "code": exc.code})


def create_app(create_tables: bool = True) -> FastAPI:
    """Build the app. Tests pass create_tables=False and use their own in-memory engine."""
    application = FastAPI(
        title="Training Optimiser v2",
        version="0.1.0",
        lifespan=lifespan if create_tables else None,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=frontend_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_exception_handler(RequestValidationError, _validation_error)
    application.add_exception_handler(SimNotSeededError, _sim_not_seeded)
    application.add_exception_handler(DomainError, _domain_error)
    for router in ROUTERS:
        application.include_router(router, prefix="/api")
    return application


app = create_app()
