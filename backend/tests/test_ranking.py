"""Phase 9 Pareto ranking: select_top on hand-made score sets, and rank_run on stored plans."""

from __future__ import annotations

from sqlalchemy import select

from app.models import AuditLog, PlannerRun
from app.models import Plan as PlanRow
from app.services.ranking import (TAG_ALTERNATIVE, TAG_FAIREST, TAG_FEWEST, TAG_P_HIT, Candidate, dominates,
                                  rank_run, select_top)
from tests.test_solver import world  # noqa: F401  (fixture)


def c(id, gain=5.0, p_hit=0.6, changes=10, hours=0.0, fairness=5, h=None, source="solver"):
    return Candidate(id=id, plan_hash=h or f"h{id}", gain=gain, p_hit=p_hit, changes=changes, hours=hours,
                     fairness=fairness, source=source)


def tags(sel):
    return {pk.candidate.id: (pk.rank, pk.tag, pk.extra_tags) for pk in sel.picks}


def test_dominance():
    assert dominates(c(1, p_hit=0.7), c(2, p_hit=0.6))
    assert not dominates(c(1), c(2))                               # equal scores: neither dominates
    assert not dominates(c(1, p_hit=0.7, changes=20), c(2, p_hit=0.6, changes=10))


def test_three_distinct_winners():
    sel = select_top([c(1, p_hit=0.9, changes=20, fairness=8),
                      c(2, p_hit=0.6, changes=4, fairness=6),
                      c(3, p_hit=0.55, changes=12, fairness=2),
                      c(4, p_hit=0.5, changes=25, fairness=9)])      # dominated by 1
    assert tags(sel) == {1: (1, TAG_P_HIT, []), 2: (2, TAG_FEWEST, []), 3: (3, TAG_FAIREST, [])}
    assert 4 not in {x.id for x in sel.non_dominated}


def test_one_plan_wins_two_tags_and_the_slot_is_filled_by_p_hit():
    # Plan 1 has the best p_hit and the lowest fairness gap.
    sel = select_top([c(1, p_hit=0.9, changes=20, fairness=1),
                      c(2, p_hit=0.6, changes=4, fairness=6),
                      c(3, p_hit=0.7, changes=15, fairness=7),
                      c(4, p_hit=0.65, changes=14, fairness=8)])
    assert tags(sel) == {1: (1, TAG_P_HIT, [TAG_FAIREST]), 2: (2, TAG_FEWEST, []), 3: (3, TAG_ALTERNATIVE, [])}


def test_fewest_changes_prefers_plans_with_p_hit_at_least_half():
    sel = select_top([c(1, p_hit=0.8, changes=20, fairness=1),
                      c(2, p_hit=0.4, changes=2, fairness=5),           # fewest overall, but below 0.5
                      c(3, p_hit=0.55, changes=6, fairness=4)])
    assert tags(sel)[3][1] == TAG_FEWEST
    assert tags(sel)[2][1] == TAG_ALTERNATIVE


def test_fewest_changes_falls_back_when_no_plan_reaches_half():
    sel = select_top([c(1, p_hit=0.3, changes=20, fairness=1), c(2, p_hit=0.2, changes=2, fairness=5)])
    assert tags(sel) == {1: (1, TAG_P_HIT, [TAG_FAIREST]), 2: (2, TAG_FEWEST, [])}


def test_ties_break_on_gain_changes_then_id():
    sel = select_top([c(5, p_hit=0.7, gain=4, changes=9, fairness=3),
                      c(6, p_hit=0.7, gain=6, changes=12, fairness=3),
                      c(7, p_hit=0.7, gain=6, changes=12, fairness=3, h="other")])   # same scores as 6
    first = next(pk for pk in sel.picks if pk.rank == 1)
    assert first.candidate.id == 6
    assert {x.id for x in sel.non_dominated} == {5, 6, 7}


def test_zero_gain_and_duplicates_are_dropped():
    sel = select_top([c(1, gain=0.0, p_hit=0.99), c(2, h="same"), c(3, h="same", p_hit=0.9)])
    assert sel.dropped_zero_gain == 1 and sel.dropped_duplicates == 1
    assert [x.id for x in sel.kept] == [2]
    assert [pk.candidate.id for pk in sel.picks] == [2]


def test_dominated_greedy_is_left_out_but_a_non_dominated_one_stays():
    greedy_bad = c(9, p_hit=0.5, changes=30, fairness=9, source="greedy")
    sel = select_top([c(1, p_hit=0.8, changes=10, fairness=3), greedy_bad])
    assert 9 not in {pk.candidate.id for pk in sel.picks}
    greedy_good = c(9, p_hit=0.95, changes=30, fairness=9, source="greedy")
    sel = select_top([c(1, p_hit=0.8, changes=10, fairness=3), greedy_good])
    assert tags(sel)[9][1] == TAG_P_HIT


def test_fewer_than_three_and_empty():
    assert len(select_top([c(1)]).picks) == 1
    assert select_top([]).picks == []
    assert select_top([c(1, gain=0)]).picks == []


def test_rank_run_stores_tags_and_supersedes_the_rest(db, world):  # noqa: F811
    alert = world["alert"]
    old = PlannerRun(alert_id=alert.id, status="done")
    run = PlannerRun(alert_id=alert.id, status="running", details={"rounds": []})
    db.add_all([old, run])
    db.flush()
    act = [{"type": "enroll_driver", "driver_id": 1, "session_ref": 1}]

    def plan(r, scores, h, valid=True, source="solver"):
        p = PlanRow(run_id=r.id, source=source, actions=act, plan_hash=h, is_valid=valid, scores=scores,
                    status="proposed")
        db.add(p)
        return p

    def sc(gain, p_hit, enrolls, fair):
        return {"expected_gain": gain, "p_hit_after": p_hit, "n_moves": 0, "n_enrolls": enrolls,
                "trainer_hours": 0.0, "fairness_gap": fair}

    stale = plan(old, sc(9, 0.99, 1, 1), "x0")
    a = plan(run, sc(6, 0.9, 10, 6), "a")
    b = plan(run, sc(3, 0.6, 3, 4), "b")
    d = plan(run, sc(2, 0.5, 9, 9), "d")                # dominated by a
    z = plan(run, sc(0, 0.4, 1, 1), "z")                # zero gain
    bad = plan(run, sc(8, 0.95, 1, 1), "bad", valid=False)
    db.commit()

    sel = rank_run(db, run)
    db.commit()
    assert (a.rank, a.tag, a.status, a.is_pareto) == (1, TAG_P_HIT, "proposed", True)
    assert (b.rank, b.tag, b.status) == (2, TAG_FEWEST, "proposed")
    assert b.is_pareto and not d.is_pareto
    for p in (d, z, bad, stale):
        assert p.status == "superseded" and p.rank is None
    assert [x["plan_id"] for x in run.details["ranking"]["picked"]] == [a.id, b.id]
    assert run.details["ranking"]["picked"][1]["extra_tags"] == [TAG_FAIREST]
    assert len(sel.picks) == 2
    assert db.scalars(select(AuditLog).where(AuditLog.action == "plans_ranked")).first() is not None
