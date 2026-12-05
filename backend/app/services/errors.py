"""Domain errors raised by services. main.py turns them into {"detail": str, "code": str}."""

from __future__ import annotations


class DomainError(Exception):
    def __init__(self, status: int, code: str, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.code = code
        self.detail = detail


def not_found(what: str) -> DomainError:
    return DomainError(404, "not_found", f"{what} not found.")


def conflict(code: str, detail: str) -> DomainError:
    return DomainError(409, code, detail)
