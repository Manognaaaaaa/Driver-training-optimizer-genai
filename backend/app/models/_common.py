"""Small helpers shared by the model modules."""

from datetime import datetime

from sqlalchemy import CheckConstraint


def wall_clock_now() -> datetime:
    """Real wall-clock time for created_at / updated_at log stamps (CLAUDE.md rule 6)."""
    return datetime.now()


def one_of(column: str, values: tuple[str, ...], name: str) -> CheckConstraint:
    """CHECK constraint that limits a string column to a fixed set of values."""
    quoted = ", ".join(f"'{v}'" for v in values)
    return CheckConstraint(f'"{column}" IN ({quoted})', name=name)
