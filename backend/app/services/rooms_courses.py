"""Rooms, courses (with this year's target) and depots."""

from __future__ import annotations

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import Course, Depot, Room, TrainerCourse, TrainingSession, TrainingTarget
from app.schemas.master import CourseIn, CourseOut, CoursePatch, DepotOut, RoomIn, RoomOut, RoomPatch
from app.services import audit
from app.services.common import ensure_unique, get_or_404, require_depot, sim_now
from app.services.errors import conflict
from app.services.pagination import PageParams, paginate


def list_depots(db: Session) -> list[DepotOut]:
    return [DepotOut(id=d.id, name=d.name) for d in db.scalars(select(Depot).order_by(Depot.name))]


# ---- rooms ------------------------------------------------------------------------------------

ROOM_SORT = {"name": Room.name, "depot": Depot.name, "capacity": Room.capacity}


def _room(r: Room, depot: str) -> RoomOut:
    return RoomOut(id=r.id, name=r.name, depot_id=r.depot_id, depot_name=depot, capacity=r.capacity)


def list_rooms(db: Session, params: PageParams, search: str | None = None,
               depot_id: int | None = None) -> tuple[list[RoomOut], int]:
    stmt = select(Room, Depot.name).join(Depot, Depot.id == Room.depot_id)
    if search:
        stmt = stmt.where(Room.name.ilike(f"%{search.strip()}%"))
    if depot_id is not None:
        stmt = stmt.where(Room.depot_id == depot_id)
    rows, total = paginate(db, stmt, params, ROOM_SORT, [Room.name])
    return [_room(r, d) for r, d in rows], total


def get_room(db: Session, room_id: int) -> RoomOut:
    r = get_or_404(db, Room, room_id, "Room")
    return _room(r, db.get(Depot, r.depot_id).name)


def create_room(db: Session, data: RoomIn) -> RoomOut:
    require_depot(db, data.depot_id)
    ensure_unique(db, Room.name, data.name, None, "duplicate_name", "Room name")
    r = Room(**data.model_dump())
    db.add(r)
    db.flush()
    audit.record(db, "room_created", "room", r.id, name=r.name, capacity=r.capacity)
    db.commit()
    return get_room(db, r.id)


def update_room(db: Session, room_id: int, data: RoomPatch) -> RoomOut:
    r = get_or_404(db, Room, room_id, "Room")
    fields = data.model_dump(exclude_unset=True)
    if "depot_id" in fields:
        require_depot(db, fields["depot_id"])
    if "name" in fields:
        ensure_unique(db, Room.name, fields["name"], r.id, "duplicate_name", "Room name")
    if "capacity" in fields and fields["capacity"] < r.capacity:
        too_big = db.scalar(select(exists().where(
            TrainingSession.room_id == r.id, TrainingSession.status == "scheduled",
            TrainingSession.start >= sim_now(db), TrainingSession.capacity > fields["capacity"])))
        if too_big:
            raise conflict("room_too_small",
                           f"Upcoming sessions in {r.name} have more seats than {fields['capacity']}.")
    changed = audit.changes(r, fields)
    if changed:
        audit.record(db, "room_updated", "room", r.id, changes=changed)
        db.commit()
    return get_room(db, r.id)


def delete_room(db: Session, room_id: int) -> None:
    r = get_or_404(db, Room, room_id, "Room")
    if db.scalar(select(exists().where(TrainingSession.room_id == r.id))):
        raise conflict("in_use", f"{r.name} has sessions. It cannot be deleted.")
    audit.record(db, "room_deleted", "room", r.id, name=r.name)
    db.delete(r)
    db.commit()


# ---- courses ----------------------------------------------------------------------------------

COURSE_SORT = {"code": Course.code, "name": Course.name, "duration_hours": Course.duration_hours,
               "default_capacity": Course.default_capacity, "target": TrainingTarget.target_completions}


def _year(db: Session) -> int:
    return sim_now(db).year


def _course(c: Course, target: int | None) -> CourseOut:
    return CourseOut(id=c.id, code=c.code, name=c.name, duration_hours=c.duration_hours,
                     default_capacity=c.default_capacity, is_mandatory=c.is_mandatory, target=target or 0)


def _course_stmt(db: Session):
    return select(Course, TrainingTarget.target_completions).outerjoin(
        TrainingTarget, (TrainingTarget.course_id == Course.id) & (TrainingTarget.year == _year(db)))


def list_courses(db: Session, params: PageParams, search: str | None = None) -> tuple[list[CourseOut], int]:
    stmt = _course_stmt(db)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(Course.name.ilike(like) | Course.code.ilike(like))
    rows, total = paginate(db, stmt, params, COURSE_SORT, [Course.name])
    return [_course(c, t) for c, t in rows], total


def get_course(db: Session, course_id: int) -> CourseOut:
    get_or_404(db, Course, course_id, "Course")
    c, t = db.execute(_course_stmt(db).where(Course.id == course_id)).one()
    return _course(c, t)


def _set_target(db: Session, course_id: int, target: int) -> None:
    year = _year(db)
    row = db.scalar(select(TrainingTarget).where(TrainingTarget.course_id == course_id, TrainingTarget.year == year))
    if row is None:
        db.add(TrainingTarget(course_id=course_id, year=year, target_completions=target))
    else:
        row.target_completions = target


def create_course(db: Session, data: CourseIn) -> CourseOut:
    ensure_unique(db, Course.code, data.code, None, "duplicate_code", "Course code")
    fields = data.model_dump()
    target = fields.pop("target")
    c = Course(**fields)
    db.add(c)
    db.flush()
    _set_target(db, c.id, target)
    audit.record(db, "course_created", "course", c.id, code=c.code, target=target)
    db.commit()
    return get_course(db, c.id)


def update_course(db: Session, course_id: int, data: CoursePatch) -> CourseOut:
    c = get_or_404(db, Course, course_id, "Course")
    fields = data.model_dump(exclude_unset=True)
    if "code" in fields:
        ensure_unique(db, Course.code, fields["code"], c.id, "duplicate_code", "Course code")
    target = fields.pop("target", None)
    changed = audit.changes(c, fields)
    if target is not None:
        before = get_course(db, c.id).target
        if target != before:
            _set_target(db, c.id, target)
            changed["target"] = [before, target]
    if changed:
        audit.record(db, "course_updated", "course", c.id, changes=changed)
        db.commit()
    return get_course(db, c.id)


def delete_course(db: Session, course_id: int) -> None:
    c = get_or_404(db, Course, course_id, "Course")
    if db.scalar(select(exists().where(TrainingSession.course_id == c.id))):
        raise conflict("in_use", f"{c.name} has sessions. It cannot be deleted.")
    audit.record(db, "course_deleted", "course", c.id, code=c.code)
    for model in (TrainingTarget, TrainerCourse):
        for row in db.scalars(select(model).where(model.course_id == c.id)):
            db.delete(row)
    db.flush()  # children first: these models have no relationships for the ORM to order deletes
    db.delete(c)
    db.commit()
