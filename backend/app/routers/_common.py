"""Shared query parameters for list endpoints."""

from typing import Literal

from fastapi import Query

from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT, PageParams


def page_params(
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(0, ge=0),
    sort: str | None = Query(None, description="Column to sort by"),
    order: Literal["asc", "desc"] = Query("asc"),
) -> PageParams:
    return PageParams(limit=limit, offset=offset, sort=sort, order=order)
