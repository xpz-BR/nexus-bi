"""Analytics endpoints: Overview, Sales Analytics, Products and Data Explorer."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.dependencies import get_store, parse_filters
from app.models.schemas import (
    GranularityParam,
    OverviewResponse,
    ProductSortField,
    ProductsResponse,
    SalesResponse,
    SortOrder,
    TransactionSortField,
    TransactionStatusFilter,
    TransactionsResponse,
)
from app.services.analytics import Filters, build_overview, build_products, build_sales
from app.services.dataset import DatasetStore
from app.services.transactions import build_transactions

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/overview", response_model=OverviewResponse)
def overview(
    filters: Filters = Depends(parse_filters),
    store: DatasetStore = Depends(get_store),
) -> OverviewResponse:
    return build_overview(store.current(), filters)


@router.get("/sales", response_model=SalesResponse)
def sales(
    granularity: GranularityParam = Query("auto", description="Time bucket. 'auto' picks day/week/month from the range length."),
    filters: Filters = Depends(parse_filters),
    store: DatasetStore = Depends(get_store),
) -> SalesResponse:
    return build_sales(store.current(), filters, granularity)


@router.get("/products", response_model=ProductsResponse)
def products(
    sort: ProductSortField = Query("revenue"),
    order: SortOrder | None = Query(None),
    filters: Filters = Depends(parse_filters),
    store: DatasetStore = Depends(get_store),
) -> ProductsResponse:
    return build_products(store.current(), filters, sort, order)


@router.get("/transactions", response_model=TransactionsResponse)
def transactions(
    search: str = Query("", max_length=200),
    status: TransactionStatusFilter = Query("all"),
    sort: TransactionSortField = Query("order_date"),
    order: SortOrder | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=5, le=100),
    filters: Filters = Depends(parse_filters),
    store: DatasetStore = Depends(get_store),
) -> TransactionsResponse:
    return build_transactions(
        store.current(),
        filters,
        search=search,
        sort=sort,
        order=order,
        page=page,
        page_size=page_size,
        status=status,
    )
