"""Data Explorer queries: search, filtering, sorting and pagination."""

from __future__ import annotations

import math

import pandas as pd

from app.models.schemas import (
    SortOrder,
    Transaction,
    TransactionSortField,
    TransactionStatusFilter,
    TransactionsResponse,
)
from app.services.analytics import Filters, filter_df, period_range, resolve_period
from app.services.dataset import DatasetBundle

SEARCH_COLUMNS = [
    "order_id",
    "customer_id",
    "customer_segment",
    "region",
    "channel",
    "product_id",
    "product_name",
    "category",
]

DEFAULT_ORDER_FOR_SORT: dict[str, SortOrder] = {
    "row": "asc",
    "order_id": "asc",
    "order_date": "desc",
    "customer_id": "asc",
    "product_name": "asc",
    "category": "asc",
    "quantity": "desc",
    "unit_price": "desc",
    "discount_pct": "desc",
    "revenue": "desc",
}


def _value_or_none(value):
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return value


def _row_to_transaction(row) -> Transaction:
    order_date = _value_or_none(row.order_date)
    quantity = _value_or_none(row.quantity)
    unit_price = _value_or_none(row.unit_price)
    discount_pct = _value_or_none(row.discount_pct)
    gross_amount = _value_or_none(row.gross_amount)
    revenue = _value_or_none(row.revenue)
    return Transaction(
        row=int(row.row),
        status=row.status,
        issue_count=int(row.issue_count),
        issues=list(row.issues),
        order_id=_value_or_none(row.order_id),
        order_date=order_date.date() if order_date is not None else None,
        customer_id=_value_or_none(row.customer_id),
        customer_segment=_value_or_none(row.customer_segment),
        region=_value_or_none(row.region),
        channel=_value_or_none(row.channel),
        product_id=_value_or_none(row.product_id),
        product_name=_value_or_none(row.product_name),
        category=_value_or_none(row.category),
        quantity=int(quantity) if quantity is not None else None,
        unit_price=float(unit_price) if unit_price is not None else None,
        discount_pct=float(discount_pct) if discount_pct is not None else None,
        gross_amount=float(gross_amount) if gross_amount is not None else None,
        revenue=float(revenue) if revenue is not None else None,
    )


def build_transactions(
    bundle: DatasetBundle,
    filters: Filters,
    *,
    search: str = "",
    sort: TransactionSortField = "order_date",
    order: SortOrder | None = None,
    page: int = 1,
    page_size: int = 25,
    status: TransactionStatusFilter = "all",
) -> TransactionsResponse:
    start, end = resolve_period(bundle.meta, filters)
    scope_df = filter_df(bundle.explorer_df, filters, start, end)
    scope_total = int(len(scope_df))
    df = scope_df

    if status != "all" and not df.empty:
        df = df.loc[df["status"] == status]

    term = search.strip()
    if term and not df.empty:
        mask = pd.Series(False, index=df.index)
        for column in SEARCH_COLUMNS:
            mask |= df[column].astype("string").str.contains(term, case=False, regex=False, na=False)
        df = df.loc[mask]

    resolved_order: SortOrder = order or DEFAULT_ORDER_FOR_SORT[sort]
    ascending = resolved_order == "asc"
    if not df.empty:
        if sort == "row":
            df = df.sort_values(by="row", ascending=ascending, kind="mergesort")
        else:
            # Nulls always sort last; source row breaks ties deterministically.
            df = df.sort_values(
                by=[sort, "row"], ascending=[ascending, True], na_position="last", kind="mergesort"
            )

    total = int(len(df))
    total_pages = math.ceil(total / page_size) if total > 0 else 0
    if total_pages > 0:
        page = min(max(page, 1), total_pages)
    else:
        page = 1

    start_index = (page - 1) * page_size
    page_df = df.iloc[start_index : start_index + page_size] if total > 0 else df
    items = [_row_to_transaction(row) for row in page_df.itertuples(index=False)]

    return TransactionsResponse(
        items=items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
        sort=sort,
        order=resolved_order,
        period=period_range(start, end),
        scope_total=scope_total,
    )
