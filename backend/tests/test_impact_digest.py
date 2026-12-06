"""The impact digest holds counts and plain words only (CLAUDE.md rules 2 and 3)."""

from __future__ import annotations

import json
import re

import pytest
from sqlalchemy import select

from app.llm.base import estimate_tokens
from app.models import Driver
from app.services.impact_digest import build_digest
from app.simulator.clock import get_sim_now
from scripts.solver_eval import active_alerts, build_world

TOKEN_LIMIT = 1400


@pytest.fixture(scope="module")
def world():
    db = build_world(42, 20)
    yield db
    db.close()


def keys(value) -> list[str]:
    if isinstance(value, dict):
        return [k for k, v in value.items() for k in (k, *keys(v))]
    if isinstance(value, list):
        return [k for v in value for k in keys(v)]
    return []


def test_digest_has_no_names_ids_or_nationality(world):
    db = world
    names = [n for (n,) in db.execute(select(Driver.name))]
    codes = [c for (c,) in db.execute(select(Driver.employee_code))]
    alerts = active_alerts(db, "all")
    assert alerts
    for alert in alerts:
        digest = build_digest(db, alert, now=get_sim_now(db))
        text = json.dumps(digest)
        assert "nationality" not in text.lower()
        assert not re.search(r"\bD\d{4}\b", text)
        assert not any(c in text for c in codes)
        assert not any(n in text for n in names)
        bad = [k for k in keys(digest) if k == "id" or k.endswith("_id") or k.endswith("_ids")]
        assert bad == []
        assert estimate_tokens(json.dumps(digest, separators=(",", ":"))) <= TOKEN_LIMIT


def test_digest_matches_what_the_solver_can_do(world):
    db = world
    by_course = {a.course_id: build_digest(db, a) for a in active_alerts(db, "all")}
    digests = {d["course"]: d for d in by_course.values()}
    first_aid = digests["First Aid"]
    # every First Aid free seat is in a 09:00 session, which no driver can take
    assert first_aid["levers_possible"]["fill_free_seats"]["possible"] is False
    assert "morning" in first_aid["levers_possible"]["fill_free_seats"]["why"]
    assert first_aid["levers_possible"]["add_sessions"]["possible"] is True
    assert first_aid["max_useful_gain"] > 0
    hazmat = digests["Hazmat Awareness"]
    assert hazmat["forecast"]["shortfall_type"] == "pool_gap" and hazmat["max_useful_gain"] == 0
    for d in digests.values():
        assert set(d["levers_possible"]) == {"fill_free_seats", "move_to_fitting_shift_slot", "add_sessions",
                                             "larger_sessions", "use_evening_slots", "prefer_high_show_up"}
        assert d["reasons"] and all(isinstance(r, str) for r in d["reasons"])


def test_levers_that_only_work_with_new_sessions_say_so(world):
    db = world
    for alert in active_alerts(db, "all"):
        d = build_digest(db, alert)
        levers = d["levers_possible"]
        for name in ("larger_sessions", "use_evening_slots"):
            if levers[name]["possible"]:
                assert levers[name]["needs"] == "add_sessions"
        move = levers["move_to_fitting_shift_slot"]
        if move["possible"] and d["drivers"]["movable_into_existing_sessions"] == 0:
            assert move["needs"] == "add_sessions"
