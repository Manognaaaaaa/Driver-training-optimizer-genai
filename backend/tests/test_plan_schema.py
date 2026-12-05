"""The Plan schema and parse_plan: valid plans parse, bad ones become schema violations."""

from app.schemas.plan import (ALL_CODES, CATEGORIES, CODE_CATEGORY, AddSession, EnrollDriver, MoveDriver, Plan,
                              parse_plan)

ADD = {"type": "add_session", "temp_ref": "new:1", "course_id": 1, "trainer_id": 2, "room_id": 3,
       "start": "2026-03-08T09:00:00", "end": "2026-03-08T13:00:00", "capacity": 10}


def test_parses_every_action_type():
    plan = parse_plan({"course_id": 1, "alert_id": 7, "actions": [
        ADD,
        {"type": "enroll_driver", "driver_id": 5, "session_ref": "new:1"},
        {"type": "enroll_driver", "driver_id": 6, "session_ref": 40},
        {"type": "move_driver", "driver_id": 8, "from_session_id": 40, "to_session_ref": 41},
    ]})
    assert isinstance(plan, Plan)
    assert [type(a) for a in plan.actions] == [AddSession, EnrollDriver, EnrollDriver, MoveDriver]
    assert plan.actions[1].session_ref == "new:1" and plan.actions[2].session_ref == 40


def test_too_many_actions():
    actions = [{"type": "enroll_driver", "driver_id": i, "session_ref": 1} for i in range(61)]
    out = parse_plan({"course_id": 1, "actions": actions})
    assert [v.code for v in out] == ["TOO_MANY_ACTIONS"]


def test_schema_errors_point_at_the_action():
    out = parse_plan({"course_id": 1, "actions": [
        {"type": "enroll_driver", "driver_id": 1, "session_ref": 2},
        {"type": "teleport_driver", "driver_id": 1},
        {"type": "add_session", "temp_ref": "new:1"},
    ]})
    assert {v.code for v in out} == {"SCHEMA_ERROR"}
    assert {v.action_index for v in out} == {1, 2}
    assert all(v.category == "schema" for v in out)


def test_missing_course_and_not_a_dict():
    assert [v.code for v in parse_plan({"actions": []})] == ["SCHEMA_ERROR"]
    assert parse_plan("nonsense")[0].code == "SCHEMA_ERROR"


def test_every_code_has_a_known_category():
    assert set(CODE_CATEGORY.values()) <= set(CATEGORIES)
    assert len(ALL_CODES) == len(set(ALL_CODES))
