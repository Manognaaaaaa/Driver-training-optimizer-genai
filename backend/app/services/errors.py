"""Domain errors raised by services. main.py turns them into {"detail": str, "code": str}."""

from __future__ import annotations


from typing import Any


class DomainError(Exception):
    """`extra` adds fields next to detail and code, for example the violations of a refused plan."""

    def __init__(self, status: int, code: str, detail: str, extra: dict[str, Any] | None = None) -> None:
        super().__init__(detail)
        self.status = status
        self.code = code
        self.detail = detail
        self.extra = extra or {}


def not_found(what: str) -> DomainError:
    return DomainError(404, "not_found", f"{what} not found.")


def conflict(code: str, detail: str, **extra: Any) -> DomainError:
    return DomainError(409, code, detail, extra)
