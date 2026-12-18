"""Structured API errors.

Every error response returned by the API has the same envelope::

    {"error": {"code": "missing_columns", "message": "...", "details": {...}}}

which keeps frontend error handling predictable.
"""

from __future__ import annotations

from typing import Any


class ApiError(Exception):
    """Domain error that maps directly onto an HTTP response."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Any | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details

    def to_payload(self) -> dict[str, Any]:
        error: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details is not None:
            error["details"] = self.details
        return {"error": error}
