"""Target vs actual, the year-end forecast and risk per course."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.tracking import CourseDetail, CourseRow, Summary
from app.services import alerts as alert_svc
from app.services import tracking_views as views

router = APIRouter(prefix="/tracking", tags=["tracking"])


@router.get("/summary", response_model=Summary)
def tracking_summary(db: Session = Depends(get_db)):
    return views.summary(db)


@router.get("/courses", response_model=list[CourseRow])
def tracking_courses(db: Session = Depends(get_db)):
    return views.course_rows(db)


@router.get("/courses/{course_id}", response_model=CourseDetail)
def tracking_course(course_id: int, db: Session = Depends(get_db)):
    return views.course_detail(db, course_id)


@router.post("/recompute", response_model=list[CourseRow])
def tracking_recompute(db: Session = Depends(get_db)):
    """Recompute every forecast now and refresh the alerts (no snapshot is written)."""
    return views.rows_from(db, alert_svc.recompute_all(db))
