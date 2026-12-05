"""Limit/offset pagination with a total count and a whitelisted sort column."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Generic, TypeVar

from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.services.errors import DomainError

T = TypeVar("T")

DEFAULT_LIMIT = 25
MAX_LIMIT = 200


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


@dataclass
class PageParams:
    limit: int = DEFAULT_LIMIT
    offset: int = 0
    sort: str | None = None
    order: str = "asc"


def paginate(db: Session, stmt: Select, params: PageParams, sortable: dict[str, Any],
             default_sort: list[Any]) -> tuple[list[Any], int]:
    """Run `stmt` with sorting and limit/offset. Returns (rows, total).

    `sortable` maps API sort names to columns. Unknown names are rejected with 422."""
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    if params.sort:
        if params.sort not in sortable:
            raise DomainError(422, "bad_sort", f"Cannot sort by '{params.sort}'. Use one of: {', '.join(sortable)}.")
        col = sortable[params.sort]
        stmt = stmt.order_by(col.desc() if params.order == "desc" else col.asc(), *default_sort)
    else:
        stmt = stmt.order_by(*default_sort)
    limit = max(1, min(params.limit, MAX_LIMIT))
    offset = max(0, params.offset)
    rows = db.execute(stmt.limit(limit).offset(offset)).all()
    return rows, total
