import pytest

from app.simulator.seed import seed_database


@pytest.fixture
def seeded_client(client, db):
    seed_database(db, 42)
    return client


def test_state_before_seed_returns_clear_error(client):
    r = client.get("/api/sim/state")
    assert r.status_code == 409
    assert r.json()["code"] == "sim_not_seeded"


def test_state_after_seed(seeded_client):
    r = seeded_client.get("/api/sim/state")
    assert r.status_code == 200
    assert r.json() == {"now": "2026-01-01T00:00:00", "seed": 42, "year": 2026, "day_of_year": 1}


@pytest.mark.parametrize("days", [0, 29, -1])
def test_advance_rejects_out_of_range(seeded_client, days):
    r = seeded_client.post("/api/sim/advance", json={"days": days})
    assert r.status_code == 422
    body = r.json()
    assert body["code"] == "validation_error" and "days" in body["detail"]


def test_advance_moves_the_clock(seeded_client):
    r = seeded_client.post("/api/sim/advance", json={"days": 7})
    assert r.status_code == 200
    body = r.json()
    assert body["state"]["now"] == "2026-01-08T00:00:00" and body["state"]["day_of_year"] == 8
    assert body["sessions_completed"] > 0
    assert seeded_client.get("/api/sim/state").json()["day_of_year"] == 8


def test_progress_rises_after_advance(seeded_client):
    before = {p["course_code"]: p for p in seeded_client.get("/api/sim/progress").json()}
    assert len(before) == 6
    assert all(p["attended"] == 0 and p["expected"] == 0 for p in before.values())
    assert sum(p["booked_upcoming"] for p in before.values()) > 0
    seeded_client.post("/api/sim/advance", json={"days": 28})
    after = seeded_client.get("/api/sim/progress").json()
    assert sum(p["attended"] for p in after) > 0
    for p in after:
        assert 0 < p["expected"] < 1
        assert p["completion"] == pytest.approx(p["attended"] / p["target"], abs=1e-4)


def test_reset_returns_to_first_of_january(seeded_client):
    seeded_client.post("/api/sim/advance", json={"days": 10})
    r = seeded_client.post("/api/sim/reset", json={"seed": 7})
    assert r.status_code == 200
    assert r.json()["now"] == "2026-01-01T00:00:00" and r.json()["seed"] == 7
    assert all(p["attended"] == 0 for p in seeded_client.get("/api/sim/progress").json())
