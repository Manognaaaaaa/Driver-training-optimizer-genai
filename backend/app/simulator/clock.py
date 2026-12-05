"""The simulated clock. "Now" in the app is always get_sim_now(db) (CLAUDE.md rule 6)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from app.models import SimState


class SimNotSeededError(RuntimeError):
    """Raised when the simulator has not been seeded yet."""

    def __init__(self) -> None:
        super().__init__("The simulation has not been set up yet. Run: python -m app.simulator.seed --seed 42 --reset")


def get_sim_state(db: Session) -> SimState:
    state = db.get(SimState, 1)
    if state is None:
        raise SimNotSeededError()
    return state


def get_sim_now(db: Session) -> datetime:
    return get_sim_state(db).now


def set_sim_now(db: Session, now: datetime) -> None:
    get_sim_state(db).now = now
