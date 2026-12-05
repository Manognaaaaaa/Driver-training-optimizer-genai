from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.master import CourseIn, CourseOut, CoursePatch
from app.services import rooms_courses as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/courses", tags=["courses"])


@router.get("", response_model=Page[CourseOut])
def list_courses(params: PageParams = Depends(page_params), search: str | None = None,
                 db: Session = Depends(get_db)):
    items, total = svc.list_courses(db, params, search)
    return Page[CourseOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=CourseOut, status_code=201)
def create_course(body: CourseIn, db: Session = Depends(get_db)):
    return svc.create_course(db, body)


@router.get("/{course_id}", response_model=CourseOut)
def get_course(course_id: int, db: Session = Depends(get_db)):
    return svc.get_course(db, course_id)


@router.patch("/{course_id}", response_model=CourseOut)
def update_course(course_id: int, body: CoursePatch, db: Session = Depends(get_db)):
    return svc.update_course(db, course_id, body)


@router.delete("/{course_id}", status_code=204)
def delete_course(course_id: int, db: Session = Depends(get_db)):
    svc.delete_course(db, course_id)
    return Response(status_code=204)
