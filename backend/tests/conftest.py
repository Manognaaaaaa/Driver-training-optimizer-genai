"""Shared fixtures: an in-memory SQLite database and a TestClient wired to it."""

import os
from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

# Rule 7: tests never reach Google, whatever the developer's .env says (environment beats .env).
os.environ["CALENDAR_SYNC_ENABLED"] = "false"

import app.models  # noqa: E402,F401  (registers every table)
from app.database import Base, enable_sqlite_foreign_keys, get_db, get_engine
from app.main import create_app


@pytest.fixture(autouse=True)
def block_network(monkeypatch: pytest.MonkeyPatch) -> None:
    """CLAUDE.md rule 7: tests never call the network. Real httpx transports fail loudly.
    httpx.MockTransport is unaffected, so provider tests can still fake HTTP replies."""

    def _blocked(self, request):
        raise RuntimeError(f"Network access blocked in tests: {request.method} {request.url}")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", _blocked)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", _blocked)


@pytest.fixture
def engine() -> Iterator[Engine]:
    eng = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    enable_sqlite_foreign_keys(eng)
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture
def db(engine: Engine) -> Iterator[Session]:
    session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    """TestClient without the startup create_all on the real database file."""
    test_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def _get_db() -> Iterator[Session]:
        s = test_session()
        try:
            yield s
        finally:
            s.close()

    application = create_app(create_tables=False)
    application.dependency_overrides[get_db] = _get_db
    application.dependency_overrides[get_engine] = lambda: engine
    with TestClient(application) as c:
        yield c


@pytest.fixture
def fake_router(engine: Engine):
    """make(script, available=True) -> (FakeLLMClient, LLMRouter) on the test database. No network."""
    from app.config import Settings
    from app.llm.budget import TokenBudget
    from app.llm.fake import FakeLLMClient
    from app.llm.router import LLMRouter

    def make(script, available: bool = True):
        fake = FakeLLMClient(script=script, available=available)
        router = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                           Settings(_env_file=None, LLM_CACHE_ENABLED=True, LLM_DEMO_MODE=False),
                           budget=TokenBudget({}), sleep=lambda s: None)
        return fake, router

    return make


@pytest.fixture
def march(db: Session) -> Session:
    """Seed 42 with the clock on Sun 1 Mar 2026 00:00: the day the labelled disruption messages use."""
    from datetime import datetime

    from app.simulator.clock import set_sim_now
    from app.simulator.seed import seed_database

    seed_database(db, 42)
    set_sim_now(db, datetime(2026, 3, 1))
    db.commit()
    return db
