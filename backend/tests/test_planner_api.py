"""Planner API: start a run in the background, read it, metrics, and the 409 guards.
The LLM is a FakeLLMClient router (rule 7); BackgroundTasks run right after the response in TestClient."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.router import LLMRouter
from app.models import Alert, AuditLog, PlannerRun, SimState
from app.routers.planner import get_llm_call
from app.services.planner_runs import fail_stale_runs
from tests.test_solver import NOW, world  # noqa: F401  (fixture)
from tests.test_strategist import FIVE, r2_replacements, refine, strategist_calls


def use_fake(client, engine, script, available=True):
    fake = FakeLLMClient(script=script, available=available)
    router = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                       Settings(_env_file=None, LLM_CACHE_ENABLED=True, LLM_DEMO_MODE=False),
                       budget=TokenBudget({}), sleep=lambda s: None)
    client.app.dependency_overrides[get_llm_call] = lambda: router.call
    return fake


def seed_clock(db):
    db.add(SimState(id=1, now=NOW, started_at=NOW, seed=1))
    db.commit()


def test_start_then_read_a_run(client, engine, db, world):  # noqa: F811
    seed_clock(db)
    fake = use_fake(client, engine, {"strategist": [{"strategies": FIVE},
                                                    refine(["Gap first", "Sure bets", "Few changes"],
                                                           r2_replacements())]})
    r = client.post("/api/planner/runs", json={"alert_id": world["alert"].id})
    assert r.status_code == 202, r.text
    run_id = r.json()["id"]
    assert r.json()["status"] == "queued"
    out = client.get(f"/api/planner/runs/{run_id}").json()
    assert out["status"] == "done" and out["llm_calls"] == 2 and out["total_tokens"] > 0
    assert [g["round"] for g in out["rounds"]] == [1, 2]
    assert len(out["rounds"][0]["specs"]) == 5 and len(out["rounds"][1]["specs"]) == 2
    assert out["greedy"]["source"] == "greedy"
    kept = [s for s in out["rounds"][0]["specs"] if s["status"] == "kept"]
    assert kept and all(s["plan"]["status"] in ("proposed", "superseded") for s in kept)   # ranking picks <= 3
    some = next(s["plan"] for g in out["rounds"] for s in g["specs"] if s["plan"] and s["plan"]["actions"])
    a = next(x for x in some["actions"] if x["type"] != "add_session")
    assert a["driver"]["employee_code"] and "driver_id" not in a
    assert out["progress"]["stage"] == "done"
    with Session(engine) as s:
        assert s.get(Alert, world["alert"].id).status == "plans_ready"
    runs = client.get("/api/planner/runs", params={"alert_id": world["alert"].id}).json()
    assert runs[0]["id"] == run_id
    assert len(strategist_calls(fake)) == 2


def test_conflicts_and_missing(client, engine, db, world):  # noqa: F811
    seed_clock(db)
    assert client.post("/api/planner/runs", json={"alert_id": 9999}).status_code == 404
    assert client.get("/api/planner/runs/9999").status_code == 404
    # a run that is still active blocks another run, sim advance and reset
    db.add(PlannerRun(alert_id=world["alert"].id, status="running"))
    db.commit()
    r = client.post("/api/planner/runs", json={"alert_id": world["alert"].id})
    assert r.status_code == 409 and r.json()["code"] == "planner_running"
    adv = client.post("/api/sim/advance", json={"days": 1})
    assert adv.status_code == 409 and adv.json()["code"] == "planner_running"
    assert client.post("/api/sim/reset", json={"seed": 1}).status_code == 409


def test_resolved_alert_cannot_be_planned(client, engine, db, world):  # noqa: F811
    seed_clock(db)
    world["alert"].status = "resolved"
    db.commit()
    r = client.post("/api/planner/runs", json={"alert_id": world["alert"].id})
    assert r.status_code == 409 and r.json()["code"] == "alert_not_plannable"


def test_stale_runs_are_failed_at_startup(db, world):  # noqa: F811
    seed_clock(db)
    world["alert"].status = "planning"
    run = PlannerRun(alert_id=world["alert"].id, status="running")
    db.add(run)
    db.commit()
    assert fail_stale_runs(db) == 1
    db.refresh(run)
    assert run.status == "failed" and db.get(Alert, world["alert"].id).status == "open"
    assert db.scalars(select(AuditLog).where(AuditLog.action == "planner_run_failed")).first() is not None


def test_metrics(client, engine, db, world):  # noqa: F811
    seed_clock(db)
    bad = dict(FIVE[0], name="Bad", levers=["nope"])
    use_fake(client, engine, {"strategist": [{"strategies": [*FIVE[:4], bad]},
                                             refine(["Gap first", "Sure bets"], r2_replacements())]})
    client.post("/api/planner/runs", json={"alert_id": world["alert"].id})
    m = client.get("/api/planner/metrics").json()
    assert m["runs"] == 1
    assert m["valid_spec_rate"] == round(6 / 7, 4)          # 4 of 5 in round 1, 2 of 2 in round 2
    assert m["duplicate_rate"] == 0
    assert m["refine_replacement_rate"] == 0.5               # 2 of the 4 solved round 1 specs
    assert m["valid_plan_rate"] == 1.0 and m["solver_checker_disagreements"] == 0
    assert m["avg_tokens_per_run"] > 0 and m["avg_llm_calls_per_run"] == 2 and m["fallback_rate"] == 0
