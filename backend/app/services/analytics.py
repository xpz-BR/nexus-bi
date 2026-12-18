"""Analytical computations for Overview, Sales Analytics and Products.

Every number the frontend renders is produced here from the validated
DataFrame. Functions accept explicit DataFrames and filter objects instead of
reading global state, so each rule can be tested in isolation.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import pandas as pd

from app.errors import ApiError
from app.models.schemas import (
    CategoryMetric,
    DatasetMeta,
    DistributionBucket,
    Granularity,
    GranularityParam,
    Indicator,
    KpiSet,
    KpiValue,
    OverviewResponse,
    PeriodRange,
    ProductMetric,
    ProductSortField,
    ProductsResponse,
    ProductsTotals,
    SalesResponse,
    SeriesPoint,
    SeriesResponse,
    SortOrder,
    Transaction,
    WeekdayMetric,
)
from app.services.dataset import DatasetBundle
from app.utils import formatting as fmt

WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

DIMENSION_FILTERS: list[tuple[str, str]] = [
    ("category", "category"),
    ("product", "product_id"),
    ("segment", "customer_segment"),
    ("region", "region"),
    ("channel", "channel"),
]


@dataclass(frozen=True)
class Filters:
    start: date | None = None
    end: date | None = None
    category: str | None = None
    product: str | None = None
    segment: str | None = None
    region: str | None = None
    channel: str | None = None


# ---------------------------------------------------------------------------
# Period helpers
# ---------------------------------------------------------------------------


def period_range(start: date, end: date) -> PeriodRange:
    return PeriodRange(start=start, end=end, days=(end - start).days + 1)


def previous_period(start: date, end: date) -> tuple[date, date]:
    """Return the immediately preceding window of equal length."""
    days = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=days - 1)
    return prev_start, prev_end


def resolve_period(meta: DatasetMeta, filters: Filters) -> tuple[date, date]:
    if meta.date_min is None or meta.date_max is None:
        raise ApiError(422, "no_dated_records", "The active dataset has no dated, analytics-eligible records.")
    start = filters.start or meta.date_min
    end = filters.end or meta.date_max
    if start > end:
        raise ApiError(422, "invalid_period", "'start' must be on or before 'end'.")
    return start, end


def resolve_granularity(requested: GranularityParam, start: date, end: date) -> Granularity:
    if requested != "auto":
        return requested
    days = (end - start).days + 1
    if days <= 31:
        return "day"
    if days <= 120:
        return "week"
    return "month"


# ---------------------------------------------------------------------------
# Filtering
# ---------------------------------------------------------------------------


def filter_df(
    df: pd.DataFrame,
    filters: Filters,
    start: date | None = None,
    end: date | None = None,
) -> pd.DataFrame:
    """Apply date-range (inclusive) and dimension filters. Never mutates ``df``."""
    if df.empty:
        return df
    mask = pd.Series(True, index=df.index)
    if start is not None and end is not None:
        mask &= df["order_date"].between(pd.Timestamp(start), pd.Timestamp(end))
    for filter_attr, column in DIMENSION_FILTERS:
        value = getattr(filters, filter_attr)
        if value:
            mask &= df[column] == value
    return df.loc[mask]


# ---------------------------------------------------------------------------
# KPIs & comparisons
# ---------------------------------------------------------------------------


def compute_kpis(df: pd.DataFrame) -> dict[str, float]:
    if df.empty:
        return {"revenue": 0.0, "orders": 0.0, "aov": 0.0, "units": 0.0}
    revenue = round(float(df["revenue"].sum()), 2)
    orders = int(df["order_id"].nunique())
    units = int(df["quantity"].sum())
    aov = round(revenue / orders, 2) if orders else 0.0
    return {"revenue": revenue, "orders": float(orders), "aov": aov, "units": float(units)}


def compare_value(value: float, previous: float, *, decimals: int = 2) -> KpiValue:
    delta = round(value - previous, decimals)
    delta_pct = round((value - previous) / previous * 100.0, 1) if previous > 0 else None
    return KpiValue(value=round(value, decimals), previous=round(previous, decimals), delta=delta, delta_pct=delta_pct)


def build_kpi_set(cur_df: pd.DataFrame, prev_df: pd.DataFrame) -> KpiSet:
    cur = compute_kpis(cur_df)
    prev = compute_kpis(prev_df)
    return KpiSet(
        revenue=compare_value(cur["revenue"], prev["revenue"]),
        orders=compare_value(cur["orders"], prev["orders"], decimals=0),
        aov=compare_value(cur["aov"], prev["aov"]),
        units=compare_value(cur["units"], prev["units"], decimals=0),
    )


# ---------------------------------------------------------------------------
# Time series
# ---------------------------------------------------------------------------


def _bucket_start(day: date, granularity: Granularity) -> date:
    if granularity == "day":
        return day
    if granularity == "week":
        return day - timedelta(days=day.weekday())
    return day.replace(day=1)


def _next_bucket(day: date, granularity: Granularity) -> date:
    if granularity == "day":
        return day + timedelta(days=1)
    if granularity == "week":
        return day + timedelta(days=7)
    if day.month == 12:
        return date(day.year + 1, 1, 1)
    return date(day.year, day.month + 1, 1)


def _bucket_label(day: date, granularity: Granularity) -> str:
    if granularity == "month":
        return fmt.month_short(day)
    return fmt.short_date_no_year(day)


def _aggregate_buckets(
    df: pd.DataFrame, start: date, end: date, granularity: Granularity
) -> list[tuple[date, float, int, int]]:
    """Return zero-filled (bucket_start, revenue, orders, units) tuples."""
    if df.empty:
        return []
    dates = df["order_date"].dt.normalize()
    if granularity == "day":
        keys = dates
    elif granularity == "week":
        keys = dates - pd.to_timedelta(df["order_date"].dt.weekday, unit="D")
    else:
        keys = dates.dt.to_period("M").dt.start_time

    grouped = (
        df.assign(_bucket=keys)
        .groupby("_bucket")
        .agg(revenue=("revenue", "sum"), orders=("order_id", "nunique"), units=("quantity", "sum"))
    )
    lookup: dict[date, tuple[float, int, int]] = {}
    for key, row in grouped.iterrows():
        lookup[key.date()] = (round(float(row["revenue"]), 2), int(row["orders"]), int(row["units"]))

    buckets: list[tuple[date, float, int, int]] = []
    cursor = _bucket_start(start, granularity)
    last = _bucket_start(end, granularity)
    while cursor <= last:
        revenue, orders, units = lookup.get(cursor, (0.0, 0, 0))
        buckets.append((cursor, revenue, orders, units))
        cursor = _next_bucket(cursor, granularity)
    return buckets


def build_series(
    cur_df: pd.DataFrame,
    start: date,
    end: date,
    granularity: Granularity,
    *,
    prev_df: pd.DataFrame | None = None,
    prev_start: date | None = None,
    prev_end: date | None = None,
) -> SeriesResponse:
    current = _aggregate_buckets(cur_df, start, end, granularity)
    if not current:
        return SeriesResponse(granularity=granularity, points=[])
    previous: list[tuple[date, float, int, int]] = []
    if prev_df is not None and prev_start is not None and prev_end is not None:
        previous = _aggregate_buckets(prev_df, prev_start, prev_end, granularity)

    points: list[SeriesPoint] = []
    for index, (bucket, revenue, orders, units) in enumerate(current):
        point = SeriesPoint(
            period_start=bucket,
            label=_bucket_label(bucket, granularity),
            revenue=revenue,
            orders=orders,
            units=units,
            aov=round(revenue / orders, 2) if orders else 0.0,
        )
        if index < len(previous):
            _, p_revenue, p_orders, p_units = previous[index]
            point.previous_revenue = p_revenue
            point.previous_orders = p_orders
            point.previous_units = p_units
            point.previous_aov = round(p_revenue / p_orders, 2) if p_orders else 0.0
        points.append(point)
    return SeriesResponse(granularity=granularity, points=points)


# ---------------------------------------------------------------------------
# Category & product aggregations
# ---------------------------------------------------------------------------


def category_metrics(cur_df: pd.DataFrame, prev_df: pd.DataFrame) -> list[CategoryMetric]:
    if cur_df.empty:
        return []
    total_revenue = float(cur_df["revenue"].sum())
    prev_by_category = (
        prev_df.groupby("category")["revenue"].sum().to_dict() if not prev_df.empty else {}
    )
    grouped = cur_df.groupby("category").agg(
        revenue=("revenue", "sum"),
        units_sold=("quantity", "sum"),
        orders=("order_id", "nunique"),
    )
    metrics: list[CategoryMetric] = []
    for category, row in grouped.iterrows():
        revenue = round(float(row["revenue"]), 2)
        previous = round(float(prev_by_category.get(category, 0.0)), 2)
        growth = round((revenue - previous) / previous * 100.0, 1) if previous > 0 else None
        metrics.append(
            CategoryMetric(
                category=str(category),
                revenue=revenue,
                units_sold=int(row["units_sold"]),
                orders=int(row["orders"]),
                share_pct=round(revenue / total_revenue * 100.0, 1) if total_revenue else 0.0,
                previous_revenue=previous,
                growth_pct=growth,
            )
        )
    metrics.sort(key=lambda metric: (-metric.revenue, metric.category))
    return metrics


def product_metrics(cur_df: pd.DataFrame, prev_df: pd.DataFrame) -> list[ProductMetric]:
    if cur_df.empty:
        return []
    total_revenue = float(cur_df["revenue"].sum())
    prev_by_product = (
        prev_df.groupby("product_id")["revenue"].sum().to_dict() if not prev_df.empty else {}
    )
    grouped = cur_df.groupby("product_id").agg(
        product_name=("product_name", "first"),
        category=("category", "first"),
        revenue=("revenue", "sum"),
        gross_revenue=("gross_amount", "sum"),
        units_sold=("quantity", "sum"),
        orders=("order_id", "nunique"),
    )
    ordered = grouped.reset_index().sort_values(
        by=["revenue", "units_sold", "product_name"],
        ascending=[False, False, True],
        kind="mergesort",
    )
    metrics: list[ProductMetric] = []
    for position, row in enumerate(ordered.itertuples(index=False), start=1):
        revenue = round(float(row.revenue), 2)
        gross = round(float(row.gross_revenue), 2)
        units = int(row.units_sold)
        previous = round(float(prev_by_product.get(row.product_id, 0.0)), 2)
        metrics.append(
            ProductMetric(
                rank=position,
                product_id=str(row.product_id),
                product_name=str(row.product_name),
                category=str(row.category),
                revenue=revenue,
                gross_revenue=gross,
                units_sold=units,
                orders=int(row.orders),
                avg_selling_price=round(revenue / units, 2) if units else 0.0,
                avg_discount_pct=round((gross - revenue) / gross * 100.0, 1) if gross > 0 else 0.0,
                revenue_share=round(revenue / total_revenue * 100.0, 1) if total_revenue else 0.0,
                previous_revenue=previous,
                growth_pct=round((revenue - previous) / previous * 100.0, 1) if previous > 0 else None,
            )
        )
    return metrics


# ---------------------------------------------------------------------------
# Distribution & weekday patterns
# ---------------------------------------------------------------------------

DISTRIBUTION_BINS: list[tuple[str, str, float, float | None]] = [
    ("under_100", "< $100", 0.0, 100.0),
    ("100_249", "$100 – $249", 100.0, 250.0),
    ("250_499", "$250 – $499", 250.0, 500.0),
    ("500_999", "$500 – $999", 500.0, 1_000.0),
    ("1000_2499", "$1,000 – $2,499", 1_000.0, 2_500.0),
    ("2500_plus", "$2,500+", 2_500.0, None),
]


def order_value_distribution(df: pd.DataFrame) -> list[DistributionBucket]:
    order_totals = df.groupby("order_id")["revenue"].sum() if not df.empty else pd.Series(dtype=float)
    total_orders = int(order_totals.shape[0])
    buckets: list[DistributionBucket] = []
    for key, label, low, high in DISTRIBUTION_BINS:
        if high is None:
            selected = order_totals[order_totals >= low]
        else:
            selected = order_totals[(order_totals >= low) & (order_totals < high)]
        count = int(selected.shape[0])
        buckets.append(
            DistributionBucket(
                key=key,
                label=label,
                min_value=low,
                max_value=high,
                orders=count,
                revenue=round(float(selected.sum()), 2) if count else 0.0,
                share_pct=round(count / total_orders * 100.0, 1) if total_orders else 0.0,
            )
        )
    return buckets


def weekday_metrics(df: pd.DataFrame, start: date, end: date) -> list[WeekdayMetric]:
    occurrences = [0, 0, 0, 0, 0, 0, 0]
    cursor = start
    while cursor <= end:
        occurrences[cursor.weekday()] += 1
        cursor += timedelta(days=1)

    revenue_by_weekday = [0.0] * 7
    if not df.empty:
        daily = df.groupby(df["order_date"].dt.weekday)["revenue"].sum()
        for weekday, value in daily.items():
            revenue_by_weekday[int(weekday)] = float(value)
    total_revenue = sum(revenue_by_weekday)
    metrics: list[WeekdayMetric] = []
    for weekday in range(7):
        count = occurrences[weekday]
        revenue = round(revenue_by_weekday[weekday], 2)
        metrics.append(
            WeekdayMetric(
                weekday=weekday,
                label=WEEKDAY_LABELS[weekday],
                occurrences=count,
                revenue=revenue,
                daily_average=round(revenue / count, 2) if count else 0.0,
                share_pct=round(revenue / total_revenue * 100.0, 1) if total_revenue else 0.0,
            )
        )
    return metrics


# ---------------------------------------------------------------------------
# Performance indicators
# ---------------------------------------------------------------------------


def compute_indicators(cur_df: pd.DataFrame, prev_df: pd.DataFrame, start: date, end: date) -> list[Indicator]:
    cur = compute_kpis(cur_df)
    prev = compute_kpis(prev_df)

    if cur_df.empty:
        gross = discount_amount = 0.0
        avg_discount = 0.0
        active_products = 0
        units_per_order = 0.0
        repeat_rate = 0.0
        repeat_customers = customers = 0
        peak_day = "—"
        peak_hint = "No sales in the selected scope"
        gross_hint = "Before discounts"
    else:
        gross = round(float(cur_df["gross_amount"].sum()), 2)
        discount_amount = round(gross - cur["revenue"], 2)
        avg_discount = round(discount_amount / gross * 100.0, 1) if gross > 0 else 0.0
        active_products = int(cur_df["product_id"].nunique())
        units_per_order = round(cur["units"] / cur["orders"], 2) if cur["orders"] else 0.0
        orders_per_customer = cur_df.groupby("customer_id")["order_id"].nunique()
        customers = int(orders_per_customer.shape[0])
        repeat_customers = int((orders_per_customer >= 2).sum())
        repeat_rate = round(repeat_customers / customers * 100.0, 1) if customers else 0.0
        gross_prev = float(prev_df["gross_amount"].sum()) if not prev_df.empty else 0.0
        if gross_prev > 0:
            gross_change = (gross - gross_prev) / gross_prev * 100.0
            gross_hint = f"{fmt.percent(gross_change, signed=True)} vs previous period"
        else:
            gross_hint = "No prior-period baseline"
        weekdays = weekday_metrics(cur_df, start, end)
        best = max(weekdays, key=lambda item: (item.daily_average, item.revenue))
        peak_day = fmt.WEEKDAY_NAMES[best.weekday]
        peak_hint = f"{fmt.money(best.daily_average)} average revenue per {peak_day}"

    if not prev_df.empty and prev["aov"] > 0 and not cur_df.empty:
        prev_gross = float(prev_df["gross_amount"].sum())
        prev_discount = round(prev_gross - prev["revenue"], 2)
        prev_avg_discount = round(prev_discount / prev_gross * 100.0, 1) if prev_gross > 0 else 0.0
        discount_hint = f"{avg_discount - prev_avg_discount:+.1f} pp vs previous period"
    else:
        discount_hint = "Share of gross revenue given away"

    return [
        Indicator(key="gross_revenue", label="Gross revenue", value=gross, display=fmt.money(gross), hint=gross_hint),
        Indicator(key="avg_discount", label="Average discount", value=avg_discount, display=f"{avg_discount:.1f}%", hint=discount_hint),
        Indicator(key="discount_impact", label="Discount impact", value=discount_amount, display=fmt.money(discount_amount), hint=f"{avg_discount:.1f}% of gross revenue"),
        Indicator(key="active_products", label="Active products", value=active_products, display=str(active_products), hint="Products with at least one sale in scope"),
        Indicator(key="units_per_order", label="Units per order", value=units_per_order, display=f"{units_per_order:.2f}", hint="Average line quantity × lines per order"),
        Indicator(key="repeat_customer_rate", label="Repeat customer rate", value=repeat_rate, display=f"{repeat_rate:.1f}%", hint=f"{repeat_customers} of {customers} customers placed 2+ orders"),
        Indicator(key="peak_weekday", label="Peak weekday", value=peak_day, display=peak_day, hint=peak_hint),
    ]


# ---------------------------------------------------------------------------
# Transactions from an analytics frame
# ---------------------------------------------------------------------------


def rows_to_transactions(df: pd.DataFrame, limit: int | None = None) -> list[Transaction]:
    if df.empty:
        return []
    ordered = df.sort_values(by=["order_date", "row"], ascending=[False, False], kind="mergesort")
    if limit is not None:
        ordered = ordered.head(limit)
    transactions: list[Transaction] = []
    for row in ordered.itertuples(index=False):
        transactions.append(
            Transaction(
                row=int(row.row),
                status=row.status,
                issue_count=int(row.issue_count),
                issues=list(row.issues),
                order_id=row.order_id,
                order_date=row.order_date.date() if pd.notna(row.order_date) else None,
                customer_id=row.customer_id,
                customer_segment=row.customer_segment,
                region=row.region,
                channel=row.channel,
                product_id=row.product_id,
                product_name=row.product_name,
                category=row.category,
                quantity=int(row.quantity),
                unit_price=float(row.unit_price),
                discount_pct=float(row.discount_pct),
                gross_amount=float(row.gross_amount),
                revenue=float(row.revenue),
            )
        )
    return transactions


def recent_transactions(cur_df: pd.DataFrame, limit: int = 8) -> list[Transaction]:
    return rows_to_transactions(cur_df, limit=limit)


# ---------------------------------------------------------------------------
# Endpoint builders
# ---------------------------------------------------------------------------


def _scope(bundle: DatasetBundle, filters: Filters) -> tuple[date, date, date, date, pd.DataFrame, pd.DataFrame]:
    start, end = resolve_period(bundle.meta, filters)
    prev_start, prev_end = previous_period(start, end)
    cur_df = filter_df(bundle.analytics_df, filters, start, end)
    prev_df = filter_df(bundle.analytics_df, filters, prev_start, prev_end)
    return start, end, prev_start, prev_end, cur_df, prev_df


def build_overview(bundle: DatasetBundle, filters: Filters) -> OverviewResponse:
    start, end, prev_start, prev_end, cur_df, prev_df = _scope(bundle, filters)
    granularity = resolve_granularity("auto", start, end)
    series = build_series(cur_df, start, end, granularity, prev_df=prev_df, prev_start=prev_start, prev_end=prev_end)
    products = product_metrics(cur_df, prev_df)
    return OverviewResponse(
        period=period_range(start, end),
        previous_period=period_range(prev_start, prev_end),
        kpis=build_kpi_set(cur_df, prev_df),
        series=series,
        revenue_by_category=category_metrics(cur_df, prev_df),
        top_products=products[:5],
        recent_transactions=recent_transactions(cur_df, limit=8),
        indicators=compute_indicators(cur_df, prev_df, start, end),
        record_count=int(len(cur_df)),
    )


def build_sales(bundle: DatasetBundle, filters: Filters, granularity: GranularityParam = "auto") -> SalesResponse:
    start, end, prev_start, prev_end, cur_df, prev_df = _scope(bundle, filters)
    resolved = resolve_granularity(granularity, start, end)
    series = build_series(cur_df, start, end, resolved, prev_df=prev_df, prev_start=prev_start, prev_end=prev_end)
    return SalesResponse(
        period=period_range(start, end),
        previous_period=period_range(prev_start, prev_end),
        kpis=build_kpi_set(cur_df, prev_df),
        series=series,
        categories=category_metrics(cur_df, prev_df),
        products=product_metrics(cur_df, prev_df),
        distribution=order_value_distribution(cur_df),
        weekday=weekday_metrics(cur_df, start, end),
        record_count=int(len(cur_df)),
    )


DEFAULT_ORDER_FOR_SORT: dict[str, SortOrder] = {
    "rank": "asc",
    "revenue": "desc",
    "units": "desc",
    "name": "asc",
    "category": "asc",
    "avg_price": "desc",
    "growth": "desc",
    "discount": "desc",
}


def sort_product_rows(
    rows: list[ProductMetric], sort: ProductSortField, order: SortOrder
) -> list[ProductMetric]:
    """Sort product rows; ties always fall back to revenue rank ascending."""
    reverse = order == "desc"
    by_rank = sorted(rows, key=lambda row: row.rank)
    if sort == "name":
        return sorted(rows, key=lambda row: (row.product_name.casefold(), row.rank), reverse=reverse)
    if sort == "category":
        return sorted(by_rank, key=lambda row: row.category.casefold(), reverse=reverse)
    if sort == "growth":
        with_growth = [row for row in rows if row.growth_pct is not None]
        without_growth = [row for row in rows if row.growth_pct is None]
        if reverse:
            with_growth.sort(key=lambda row: (-row.growth_pct, row.rank))  # type: ignore[operator]
        else:
            with_growth.sort(key=lambda row: (row.growth_pct, row.rank))  # type: ignore[operator]
        without_growth.sort(key=lambda row: row.rank)
        return with_growth + without_growth

    key_map = {
        "rank": lambda row: row.rank,
        "revenue": lambda row: row.revenue,
        "units": lambda row: row.units_sold,
        "avg_price": lambda row: row.avg_selling_price,
        "discount": lambda row: row.avg_discount_pct,
    }
    key = key_map[sort]
    return sorted(by_rank, key=key, reverse=reverse)


def build_products(
    bundle: DatasetBundle,
    filters: Filters,
    sort: ProductSortField = "revenue",
    order: SortOrder | None = None,
) -> ProductsResponse:
    start, end, prev_start, prev_end, cur_df, prev_df = _scope(bundle, filters)
    resolved_order: SortOrder = order or DEFAULT_ORDER_FOR_SORT[sort]
    metrics = product_metrics(cur_df, prev_df)
    rows = sort_product_rows(metrics, sort, resolved_order)
    totals = compute_kpis(cur_df)
    return ProductsResponse(
        period=period_range(start, end),
        previous_period=period_range(prev_start, prev_end),
        rows=rows,
        totals=ProductsTotals(
            revenue=totals["revenue"],
            units_sold=int(totals["units"]),
            orders=int(totals["orders"]),
            product_count=len(rows),
            average_selling_price=round(totals["revenue"] / totals["units"], 2) if totals["units"] else 0.0,
        ),
        sort=sort,
        order=resolved_order,
        record_count=int(len(cur_df)),
    )
