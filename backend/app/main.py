"""FastAPI entry point. Run with: uvicorn app.main:app --reload"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import app.models  # noqa: F401  (registers every table on Base.metadata)
from app.database import Base, engine
from app.routers import health, llm

ROUTERS = [health.router, llm.router]

FRONTEND_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(engine)
    yield


def create_app(create_tables: bool = True) -> FastAPI:
    """Build the app. Tests pass create_tables=False and use their own in-memory engine."""
    application = FastAPI(
        title="Training Optimiser v2",
        version="0.1.0",
        lifespan=lifespan if create_tables else None,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=FRONTEND_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for router in ROUTERS:
        application.include_router(router, prefix="/api")
    return application


app = create_app()
