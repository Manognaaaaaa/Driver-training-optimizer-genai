"""Audit helper for changes made through the API (CLAUDE.md rule 9)."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog, SimState


def record(db: Session, action: str, entity_type: str, entity_id: int | None,
           actor: str = "trainer", **details: Any) -> None:
    """Add one audit row. sim_time is the simulated clock when it exists."""
    state = db.get(SimState, 1)
    db.add(AuditLog(actor=actor, action=action, entity_type=entity_type, entity_id=entity_id,
                    details=_plain(details), sim_time=state.now if state else None))


def _plain(value: Any) -> Any:
    """JSON-safe copy (dates become ISO strings)."""
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple | set):
        return [_plain(v) for v in value]
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def changes(obj: Any, data: dict[str, Any]) -> dict[str, list[Any]]:
    """Apply `data` to `obj` and return {field: [old, new]} for fields that changed."""
    out = {}
    for key, new in data.items():
        old = getattr(obj, key)
        if old != new:
            setattr(obj, key, new)
            out[key] = [old, new]
    return out
