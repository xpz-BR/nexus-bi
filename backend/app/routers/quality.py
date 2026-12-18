"""Data quality and insights endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.dependencies import get_store, parse_filters
from app.models.schemas import InsightsResponse, QualityReport
from app.services.analytics import Filters
from app.services.dataset import DatasetStore
from app.services.insights import generate_insights

router = APIRouter(prefix="/api", tags=["quality & insights"])


@router.get("/quality", response_model=QualityReport)
def quality(store: DatasetStore = Depends(get_store)) -> QualityReport:
    """Dataset-level integrity report for the active dataset (not date-filtered)."""
    return store.current().quality


@router.get("/insights", response_model=InsightsResponse)
def insights(
    filters: Filters = Depends(parse_filters),
    store: DatasetStore = Depends(get_store),
) -> InsightsResponse:
    return generate_insights(store.current(), filters)
