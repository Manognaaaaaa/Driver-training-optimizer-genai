"""Phase 9 approve and reject: one transaction, the stale re-check, and the status guards."""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.models import AuditLog, CalendarOutbox, Driver, Enrollment, TrainingSession
from app.models import Plan as PlanRow
from app.services import decisions
from app.services.errors import DomainError
from tests.test_solver import world  # noqa: F401  (fixture)
from tests.test_strategist import planner  # noqa: F401  (fixture)


@pytest.fixture
def ready(db, planner):  # noqa: F811
    """An alert with ranked plans (built-in strategies, template message)."""
    _, run, alert = planner["start"]({}, available=False)
    assert alert.status == "plans_ready"
    plans = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id, PlanRow.rank.is_not(None))
                       .order_by(PlanRow.rank)).all()
    return {"alert": alert, "run": run, "plans": plans}


def count(db, model, *where):
    return db.scalar(select(func.count()).select_from(model).where(*where))


def drivers_in(plan):
    return [a["driver_id"] for a in plan.actions if a["type"] != "add_session"]


def test_approve_applies_every_action(db, ready):
    alert, plan = ready["alert"], ready["plans"][0]
    adds = [a for a in plan.actions if a["type"] == "add_session"]
    enrolls = [a for a in plan.actions if a["type"] == "enroll_driver"]
    moves = [a for a in plan.actions if a["type"] == "move_driver"]
    before = dict(alert.details)

    out = decisions.approve(db, alert.id, plan.id)

    assert out["alert_status"] == "approved" and plan.status == "approved"
    assert out["sessions_created"] == len(adds) and out["bookings"] == len(enrolls) and out["moves"] == len(moves)
    assert count(db, TrainingSession, TrainingSession.source == "plan") == len(adds)
    for d in drivers_in(plan):
        assert count(db, Enrollment, Enrollment.driver_id == d, Enrollment.status == "booked") >= 1
    for m in moves:
        old = db.scalar(select(Enrollment).where(Enrollment.driver_id == m["driver_id"],
                                                 Enrollment.session_id == m["from_session_id"]))
        assert old.status == "cancelled"
    outbox = db.scalars(select(CalendarOutbox)).all()
    assert sum(o.action == "create" for o in outbox) == len(adds)
    assert outbox and all(o.status == "pending" for o in outbox)
    assert all(p.status == "superseded" for p in ready["plans"][1:])
    assert alert.status == "approved" and alert.details["approved"]["plan_id"] == plan.id
    assert alert.details["message"] == before["message"] and not alert.details.get("stale")
    assert out["projected_after"] > out["projected_before"]
    # the result banner links the calendar to exactly the sessions this plan touched
    new_ids = set(db.scalars(select(TrainingSession.id).where(TrainingSession.source == "plan")))
    assert set(out["new_session_ids"]) == new_ids
    moved_from = {m["from_session_id"] for m in moves}
    existing_to = {a["session_ref"] for a in enrolls if isinstance(a["session_ref"], int)}
    assert set(out["changed_session_ids"]) == (moved_from | existing_to | {m["to_session_ref"] for m in moves
                                                                           if isinstance(m["to_session_ref"], int)})
    assert alert.details["approved"]["changed_session_ids"] == out["changed_session_ids"]
    actions = {a.action: a.actor for a in db.scalars(select(AuditLog).where(AuditLog.actor == "trainer"))}
    assert {"plan_approved", "alert_status_changed"} <= set(actions)
    assert ("enrollment_created" in actions) == bool(enrolls) and ("session_created" in actions) == bool(adds)


def test_approve_is_one_transaction(db, ready, monkeypatch):
    alert, plan = ready["alert"], ready["plans"][0]
    assert len(drivers_in(plan)) >= 2
    booked = count(db, Enrollment, Enrollment.status == "booked")
    real, calls = decisions._book, []

    def flaky(*args):
        calls.append(args)
        if len(calls) == 2:
            raise RuntimeError("disk full")
        return real(*args)

    monkeypatch.setattr(decisions, "_book", flaky)
    with pytest.raises(RuntimeError):
        decisions.approve(db, alert.id, plan.id)
    db.expire_all()
    assert count(db, TrainingSession, TrainingSession.source == "plan") == 0
    assert count(db, Enrollment, Enrollment.status == "booked") == booked
    assert count(db, CalendarOutbox) == 0
    assert db.get(PlanRow, plan.id).status == "proposed" and alert.status == "plans_ready"
    assert count(db, AuditLog, AuditLog.action == "plan_approved") == 0


def test_stale_plan_is_refused_with_409_and_superseded(db, ready):
    alert, plan = ready["alert"], ready["plans"][0]
    db.get(Driver, drivers_in(plan)[0]).is_active = False          # a later change: the driver left
    db.commit()
    with pytest.raises(DomainError) as err:
        decisions.approve(db, alert.id, plan.id)
    assert err.value.status == 409 and err.value.code == "plan_stale"
    assert any(v["code"] == "INACTIVE_DRIVER" for v in err.value.extra["violations"])
    assert plan.status == "superseded" and alert.status == "plans_ready"
    assert count(db, TrainingSession, TrainingSession.source == "plan") == 0
    assert count(db, AuditLog, AuditLog.action == "plan_refused_stale") == 1


def test_stale_409_over_the_api(client, db, ready):
    alert, plan = ready["alert"], ready["plans"][0]
    db.get(Driver, drivers_in(plan)[0]).is_active = False
    db.commit()
    r = client.post(f"/api/alerts/{alert.id}/plans/{plan.id}/approve")
    assert r.status_code == 409 and r.json()["code"] == "plan_stale" and r.json()["violations"]
    assert client.post(f"/api/alerts/{alert.id}/plans/{plan.id}/approve").json()["code"] == "plan_not_open"


def test_reject_one_then_the_rest(client, db, ready):
    alert, plans = ready["alert"], ready["plans"]
    assert client.post(f"/api/alerts/{alert.id}/plans/{plans[0].id}/reject", json={"reason": ""}).status_code == 422
    r = client.post(f"/api/alerts/{alert.id}/plans/{plans[0].id}/reject", json={"reason": "Too many moves"})
    assert r.status_code == 200 and r.json()["plans_left"] == len(plans) - 1
    db.expire_all()
    assert db.get(PlanRow, plans[0].id).status == "rejected"
    for p in plans[1:]:
        client.post(f"/api/alerts/{alert.id}/plans/{p.id}/reject", json={"reason": "No"})
    db.expire_all()
    assert alert.status == "rejected"
    log = db.scalars(select(AuditLog).where(AuditLog.action == "plan_rejected")).first()
    assert log.actor == "trainer" and log.details["reason"] == "Too many moves"


def test_reject_all(db, ready):
    alert = ready["alert"]
    out = decisions.reject_all(db, alert.id, "Not now")
    assert out["alert_status"] == "rejected" and out["rejected"] == len(ready["plans"])
    assert all(p.status == "rejected" for p in ready["plans"])
    with pytest.raises(DomainError) as err:
        decisions.approve(db, alert.id, ready["plans"][0].id)
    assert err.value.code == "alert_not_ready"


def test_unknown_or_foreign_plan_is_404(client, ready):
    alert = ready["alert"]
    assert client.post(f"/api/alerts/{alert.id}/plans/99999/approve").status_code == 404
    assert client.post(f"/api/alerts/99999/plans/{ready['plans'][0].id}/approve").status_code == 404
