"""ensure_columns adds model columns that an older database file is missing."""

from sqlalchemy import create_engine, inspect, text

from app.database import Base, ensure_columns


def test_ensure_columns_adds_missing_columns_once(tmp_path):
    eng = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    Base.metadata.create_all(eng)
    with eng.begin() as conn:     # make it look like a Phase 6 file: no planner_runs.details
        conn.execute(text('ALTER TABLE planner_runs DROP COLUMN details'))
        conn.execute(text('ALTER TABLE strategy_specs DROP COLUMN note'))
    assert "details" not in {c["name"] for c in inspect(eng).get_columns("planner_runs")}
    added = ensure_columns(eng)
    assert set(added) == {"planner_runs.details", "strategy_specs.note"}
    assert "details" in {c["name"] for c in inspect(eng).get_columns("planner_runs")}
    assert ensure_columns(eng) == []
    eng.dispose()
