"""Trainers and the courses they are qualified for."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import delete, exists, select
from sqlalchemy.orm import Session

from app.models import Course, Room, Trainer, TrainerCourse, TrainingSession
from app.schemas.master import SessionBrief, TrainerDetail, TrainerIn, TrainerOut, TrainerPatch
from app.services import audit
from app.services.common import get_or_404, sim_now
from app.services.errors import DomainError, conflict
from app.services.pagination import PageParams, paginate

SORTABLE = {"name": Trainer.name, "max_sessions_per_week": Trainer.max_sessions_per_week,
            "is_active": Trainer.is_active}


def _course_ids(db: Session, trainer_ids: list[int]) -> dict[int, list[int]]:
    out: dict[int, list[int]] = defaultdict(list)
    for tc in db.scalars(select(TrainerCourse).where(TrainerCourse.trainer_id.in_(trainer_ids))
                         .order_by(TrainerCourse.course_id)):
        out[tc.trainer_id].append(tc.course_id)
    return out


def _out(t: Trainer, course_ids: list[int]) -> TrainerOut:
    return TrainerOut(id=t.id, name=t.name, max_sessions_per_week=t.max_sessions_per_week,
                      is_active=t.is_active, course_ids=course_ids)


def list_trainers(db: Session, params: PageParams, search: str | None = None, course_id: int | None = None,
                  active: bool | None = None) -> tuple[list[TrainerOut], int]:
    stmt = select(Trainer)
    if search:
        stmt = stmt.where(Trainer.name.ilike(f"%{search.strip()}%"))
    if course_id is not None:
        stmt = stmt.where(exists().where(TrainerCourse.trainer_id == Trainer.id, TrainerCourse.course_id == course_id))
    if active is not None:
        stmt = stmt.where(Trainer.is_active.is_(active))
    rows, total = paginate(db, stmt, params, SORTABLE, [Trainer.name, Trainer.id])
    trainers = [r[0] for r in rows]
    courses = _course_ids(db, [t.id for t in trainers])
    return [_out(t, courses[t.id]) for t in trainers], total


def get_trainer(db: Session, trainer_id: int) -> TrainerOut:
    t = get_or_404(db, Trainer, trainer_id, "Trainer")
    return _out(t, _course_ids(db, [t.id])[t.id])


def trainer_detail(db: Session, trainer_id: int) -> TrainerDetail:
    base = get_trainer(db, trainer_id)
    rows = db.execute(
        select(TrainingSession, Course.name, Room.name)
        .join(Course, Course.id == TrainingSession.course_id).join(Room, Room.id == TrainingSession.room_id)
        .where(TrainingSession.trainer_id == trainer_id, TrainingSession.status == "scheduled",
               TrainingSession.start >= sim_now(db))
        .order_by(TrainingSession.start).limit(20)
    ).all()
    upcoming = [SessionBrief(id=s.id, course_name=c, room_name=r, start=s.start, status=s.status) for s, c, r in rows]
    return TrainerDetail(**base.model_dump(), upcoming=upcoming)


def _set_courses(db: Session, trainer_id: int, course_ids: list[int]) -> None:
    ids = sorted(set(course_ids))
    found = set(db.scalars(select(Course.id).where(Course.id.in_(ids))))
    if missing := [i for i in ids if i not in found]:
        raise DomainError(404, "not_found", f"Course not found: {missing[0]}.")
    db.execute(delete(TrainerCourse).where(TrainerCourse.trainer_id == trainer_id))
    db.add_all(TrainerCourse(trainer_id=trainer_id, course_id=c) for c in ids)


def create_trainer(db: Session, data: TrainerIn) -> TrainerOut:
    t = Trainer(name=data.name, max_sessions_per_week=data.max_sessions_per_week, is_active=data.is_active)
    db.add(t)
    db.flush()
    _set_courses(db, t.id, data.course_ids)
    audit.record(db, "trainer_created", "trainer", t.id, name=t.name, course_ids=sorted(set(data.course_ids)))
    db.commit()
    return get_trainer(db, t.id)


def update_trainer(db: Session, trainer_id: int, data: TrainerPatch) -> TrainerOut:
    t = get_or_404(db, Trainer, trainer_id, "Trainer")
    fields = data.model_dump(exclude_unset=True)
    course_ids = fields.pop("course_ids", None)
    changed = audit.changes(t, fields)
    if course_ids is not None:
        before = _course_ids(db, [t.id])[t.id]
        if sorted(set(course_ids)) != before:
            _set_courses(db, t.id, course_ids)
            changed["course_ids"] = [before, sorted(set(course_ids))]
    if changed:
        audit.record(db, "trainer_updated", "trainer", t.id, changes=changed)
        db.commit()
    return get_trainer(db, t.id)


def delete_trainer(db: Session, trainer_id: int) -> None:
    t = get_or_404(db, Trainer, trainer_id, "Trainer")
    future = db.scalar(select(exists().where(TrainingSession.trainer_id == t.id, TrainingSession.status == "scheduled",
                                             TrainingSession.start >= sim_now(db))))
    if future:
        raise conflict("has_future_bookings",
                       f"{t.name} has upcoming sessions. Move or cancel them, or deactivate the trainer instead.")
    if db.scalar(select(exists().where(TrainingSession.trainer_id == t.id))):
        raise conflict("has_history", f"{t.name} has run sessions before. Deactivate the trainer instead.")
    audit.record(db, "trainer_deleted", "trainer", t.id, name=t.name)
    db.execute(delete(TrainerCourse).where(TrainerCourse.trainer_id == t.id))
    db.flush()
    db.delete(t)
    db.commit()
