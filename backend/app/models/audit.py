"""Audit log: every system, agent, trainer and simulator action."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models._common import one_of, wall_clock_now

AUDIT_ACTORS = ("system", "agent", "trainer", "simulator")


class AuditLog(Base):
    __tablename__ = "audit_log"
    __table_args__ = (one_of("actor", AUDIT_ACTORS, "ck_audit_log_actor"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    actor: Mapped[str] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(50))
    entity_type: Mapped[str | None] = mapped_column(String(50), default=None)
    entity_id: Mapped[int | None] = mapped_column(Integer, default=None)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    sim_time: Mapped[datetime | None] = mapped_column(DateTime, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)
