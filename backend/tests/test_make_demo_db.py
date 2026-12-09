"""Phase 13 demo database script and the demo-mode nonce, without the network."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from app.llm.strategist import demo_nonce
from app.models import Alert, Plan, PlannerRun
from scripts.make_demo_db import build


def test_demo_nonce_is_stable_per_course_and_day():
    a = demo_nonce(3, datetime(2026, 5, 21, 0, 0))
    assert a == demo_nonce(3, datetime(2026, 5, 21, 9, 0)) == "demo:3:2026-05-21"
    assert a != demo_nonce(4, datetime(2026, 5, 21)) and a != demo_nonce(3, datetime(2026, 5, 22))


def test_build_seeds_advances_and_plans(engine, fake_router):
    fake, router = fake_router({}, available=False)          # no LLM: rule-based strategies and templates
    lines = []
    out = build(42, 20, True, call=router.call, db_factory=sessionmaker(bind=engine, expire_on_commit=False),
                log=lines.append)
    assert out["now"].startswith("2026-05-21") and out["alerts"] >= 1
    assert out["runs"] >= 1 and out["fallback_runs"] == out["runs"]
    with sessionmaker(bind=engine)() as db:
        assert db.scalar(select(func.count()).select_from(PlannerRun)) == out["runs"]
        assert db.scalar(select(func.count()).select_from(Plan)) > 0
        assert db.scalar(select(func.count()).select_from(Alert).where(Alert.status == "plans_ready")) >= 1
    assert any("Planner run" in line for line in lines)
