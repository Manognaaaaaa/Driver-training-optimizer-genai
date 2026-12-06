"""Disruptions: read a typed message, use the manual form, confirm or reject, and the history."""

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.database import get_db
from app.llm.strategist import LLMCallFn
from app.services import disruptions as svc

router = APIRouter(prefix="/disruptions", tags=["disruptions"])


def get_llm_call() -> LLMCallFn:
    """The LLM entry point for the parser (rule 8). Tests override it with a FakeLLMClient router."""
    from app.llm.router import call
    return call


class ParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=svc.MAX_TEXT)


class Choice(BaseModel):
    index: int = Field(ge=0)
    key: int | None = None
    session_keys: list[int] | None = None
    skip: bool = False


class ConfirmIn(BaseModel):
    choices: list[Choice] = Field(default_factory=list)


class ManualIn(BaseModel):
    event_type: Literal["trainer_absent", "room_closed", "session_cancelled", "driver_absent"]
    trainer_id: int | None = None
    room_id: int | None = None
    driver_id: int | None = None
    session_id: int | None = None
    start_date: date | None = None
    end_date: date | None = None
    time_of_day: Literal["morning", "afternoon", "evening"] | None = None
    note: str | None = Field(default=None, max_length=200)


@router.post("/parse", status_code=201)
def parse(body: ParseIn, db=Depends(get_db), call: LLMCallFn = Depends(get_llm_call)) -> dict[str, Any]:
    return svc.parse_and_store(db, body.text, call)


@router.post("/manual", status_code=201)
def manual(body: ManualIn, db=Depends(get_db)) -> dict[str, Any]:
    return svc.create_manual(db, body.model_dump())


@router.post("/{event_id}/confirm")
def confirm(event_id: int, body: ConfirmIn, db=Depends(get_db)) -> dict[str, Any]:
    return svc.confirm(db, event_id, [c.model_dump() for c in body.choices])


@router.post("/{event_id}/reject")
def reject(event_id: int, db=Depends(get_db)) -> dict[str, Any]:
    return svc.reject(db, event_id)


@router.get("")
def list_disruptions(status: str | None = None, source: Literal["simulator", "typed"] | None = None,
                     event_type: str | None = None, limit: int = Query(50, ge=1, le=200),
                     offset: int = Query(0, ge=0), db=Depends(get_db)) -> dict[str, Any]:
    return svc.list_disruptions(db, limit, offset, status, source, event_type)


@router.get("/{event_id}")
def get_disruption(event_id: int, db=Depends(get_db)) -> dict[str, Any]:
    return svc.get_disruption(db, event_id)
