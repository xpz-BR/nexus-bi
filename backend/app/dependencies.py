"""Shared FastAPI dependencies."""

from __future__ import annotations

from datetime import date

from fastapi import Query, Request

from app.config import Settings
from app.services.analytics import Filters
from app.services.dataset import DatasetStore


def get_store(request: Request) -> DatasetStore:
    return request.app.state.store


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def parse_filters(
    start: date | None = Query(None, description="Inclusive start date (YYYY-MM-DD)."),
    end: date | None = Query(None, description="Inclusive end date (YYYY-MM-DD)."),
    category: str | None = Query(None, max_length=120),
    product: str | None = Query(None, max_length=80, description="Product identifier (product_id)."),
    segment: str | None = Query(None, max_length=120, description="Customer segment."),
    region: str | None = Query(None, max_length=120),
    channel: str | None = Query(None, max_length=120),
) -> Filters:
    """Build the shared filter object from query parameters."""
    return Filters(
        start=start,
        end=end,
        category=_clean(category),
        product=_clean(product),
        segment=_clean(segment),
        region=_clean(region),
        channel=_clean(channel),
    )
