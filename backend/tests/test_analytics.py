"""Revenue maths, filtering, aggregation, series and product sorting."""

from __future__ import annotations

from datetime import date

import pytest

from app.errors import ApiError
from app.models.schemas import DatasetMeta
from app.services.analytics import (
    Filters,
    build_products,
    build_series,
    category_metrics,
    compare_value,
    compute_indicators,
    compute_kpis,
    filter_df,
    order_value_distribution,
    period_range,
    previous_period,
    product_metrics,
    resolve_granularity,
    resolve_period,
    sort_product_rows,
    weekday_metrics,
)
from tests.conftest import make_bundle, make_row


# ---------------------------------------------------------------------------
# Revenue & KPIs
# ---------------------------------------------------------------------------


def test_revenue_is_quantity_times_price_minus_discount():
    bundle = make_bundle([make_row(quantity="3", unit_price="49.99", discount_pct="15")])
    kpis = compute_kpis(bundle.analytics_df)
    # 3 * 49.99 * 0.85 = 127.4745 -> 127.47
    assert kpis["revenue"] == 127.47
    assert kpis["units"] == 3.0
    assert kpis["orders"] == 1.0
    assert kpis["aov"] == 127.47


def test_orders_and_aov_count_distinct_order_ids():
    rows = [
        make_row(order_id="ORD-1", quantity="1", unit_price="100.00", discount_pct="0"),
        make_row(order_id="ORD-1", product_id="AUD-02", quantity="2", unit_price="50.00", discount_pct="0"),
        make_row(order_id="ORD-2", quantity="1", unit_price="200.00", discount_pct="0"),
    ]
    bundle = make_bundle(rows)
    kpis = compute_kpis(bundle.analytics_df)
    assert kpis["revenue"] == 400.0
    assert kpis["orders"] == 2.0  # two distinct orders, not three line items
    assert kpis["units"] == 4.0
    assert kpis["aov"] == 200.0


def test_invalid_rows_are_excluded_from_analytics():
    rows = [
        make_row(order_id="ORD-1"),
        make_row(order_id="ORD-2", unit_price="-10"),
    ]
    bundle = make_bundle(rows)
    assert len(bundle.analytics_df) == 1
    assert len(bundle.explorer_df) == 2
    assert compute_kpis(bundle.analytics_df)["revenue"] == 180.0
    assert bundle.meta.error_records == 1


def test_empty_kpis_are_zero():
    assert compute_kpis(make_bundle([]).analytics_df) == {"revenue": 0.0, "orders": 0.0, "aov": 0.0, "units": 0.0}


def test_compare_value_computes_delta_and_percentage():
    value = compare_value(150.0, 100.0)
    assert value.delta == 50.0
    assert value.delta_pct == 50.0
    decline = compare_value(80.0, 100.0)
    assert decline.delta == -20.0
    assert decline.delta_pct == -20.0


def test_compare_value_returns_no_percentage_without_previous_baseline():
    value = compare_value(150.0, 0.0)
    assert value.delta == 150.0
    assert value.delta_pct is None


# ---------------------------------------------------------------------------
# Periods & filtering
# ---------------------------------------------------------------------------


def test_previous_period_is_immediately_before_and_equal_length():
    start, end = date(2025, 10, 3), date(2025, 12, 31)
    assert period_range(start, end).days == 90
    prev_start, prev_end = previous_period(start, end)
    assert (prev_start, prev_end) == (date(2025, 7, 5), date(2025, 10, 2))
    assert (prev_end - prev_start).days + 1 == 90
    assert prev_end < start


def test_previous_period_single_day():
    assert previous_period(date(2025, 1, 1), date(2025, 1, 1)) == (date(2024, 12, 31), date(2024, 12, 31))


def test_resolve_period_defaults_to_dataset_bounds_and_validates_order():
    meta = make_bundle([]).meta
    meta = meta.model_copy(update={"date_min": date(2025, 1, 1), "date_max": date(2025, 12, 31)})
    assert resolve_period(meta, Filters()) == (date(2025, 1, 1), date(2025, 12, 31))
    assert resolve_period(meta, Filters(start=date(2025, 3, 1))) == (date(2025, 3, 1), date(2025, 12, 31))
    assert resolve_period(meta, Filters(end=date(2025, 3, 1))) == (date(2025, 1, 1), date(2025, 3, 1))
    with pytest.raises(ApiError) as excinfo:
        resolve_period(meta, Filters(start=date(2025, 5, 2), end=date(2025, 5, 1)))
    assert excinfo.value.status_code == 422
    assert excinfo.value.code == "invalid_period"


def test_resolve_period_requires_dated_records():
    empty_meta = DatasetMeta(
        source="demo", label="x", filename="x.csv", row_count=0, valid_records=0, warning_records=0,
        error_records=0, issue_count=0, quality_score=0.0, categories=[], products=[], segments=[],
        regions=[], channels=[],
    )
    with pytest.raises(ApiError) as excinfo:
        resolve_period(empty_meta, Filters())
    assert excinfo.value.code == "no_dated_records"


def test_date_filter_is_inclusive_on_both_ends():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-09"),
        make_row(order_id="ORD-2", order_date="2025-03-10"),
        make_row(order_id="ORD-3", order_date="2025-03-11"),
    ]
    df = make_bundle(rows).analytics_df
    filtered = filter_df(df, Filters(), date(2025, 3, 10), date(2025, 3, 10))
    assert filtered["order_id"].tolist() == ["ORD-2"]
    assert filter_df(df, Filters(), date(2025, 3, 10), date(2025, 3, 11))["order_id"].nunique() == 2
    assert filter_df(df, Filters(), date(2025, 4, 1), date(2025, 4, 30)).empty


def test_dimension_filters_combine_with_and_semantics():
    rows = [
        make_row(order_id="ORD-1", category="Audio", product_id="AUD-01", channel="Online Store", region="Europe"),
        make_row(order_id="ORD-2", category="Audio", product_id="AUD-02", channel="Marketplace", region="Europe",
                 product_name="Compact Bluetooth Speaker"),
        make_row(order_id="ORD-3", category="Displays", product_id="DSP-01", channel="Online Store", region="Europe",
                 product_name="Meridian 27 Monitor"),
        make_row(order_id="ORD-4", category="Audio", product_id="AUD-01", channel="Online Store", region="Asia-Pacific"),
    ]
    df = make_bundle(rows).analytics_df
    assert filter_df(df, Filters(category="Audio"))["order_id"].nunique() == 3
    assert filter_df(df, Filters(category="Audio", channel="Online Store"))["order_id"].nunique() == 2
    assert filter_df(df, Filters(category="Audio", channel="Online Store", region="Europe"))["order_id"].nunique() == 1
    assert filter_df(df, Filters(product="DSP-01"))["order_id"].nunique() == 1
    assert filter_df(df, Filters(category="Nonexistent")).empty


# ---------------------------------------------------------------------------
# Category & product aggregation
# ---------------------------------------------------------------------------


def test_category_metrics_aggregate_revenue_share_units_and_growth():
    rows = [
        # current period
        make_row(order_id="ORD-1", order_date="2025-06-10", category="Audio", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-1", order_date="2025-06-10", category="Displays", product_id="DSP-01",
                 product_name="Monitor", quantity="2", unit_price="50", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-06-11", category="Audio", quantity="1", unit_price="100", discount_pct="0"),
        # previous period
        make_row(order_id="ORD-3", order_date="2025-05-10", category="Audio", quantity="1", unit_price="100", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    cur = filter_df(df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    prev = filter_df(df, Filters(), date(2025, 5, 1), date(2025, 5, 31))
    metrics = {item.category: item for item in category_metrics(cur, prev)}
    audio = metrics["Audio"]
    assert audio.revenue == 200.0
    assert audio.units_sold == 2
    assert audio.orders == 2
    assert audio.share_pct == 66.7
    assert audio.previous_revenue == 100.0
    assert audio.growth_pct == 100.0
    displays = metrics["Displays"]
    assert displays.revenue == 100.0
    assert displays.share_pct == 33.3
    assert displays.previous_revenue == 0.0
    assert displays.growth_pct is None
    # sorted by revenue, descending
    assert [item.category for item in category_metrics(cur, prev)] == ["Audio", "Displays"]


def test_product_metrics_rank_avg_price_and_share():
    rows = [
        make_row(order_id="ORD-1", product_id="AUD-01", quantity="2", unit_price="100", discount_pct="10"),
        make_row(order_id="ORD-2", product_id="AUD-01", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-3", product_id="DSP-01", product_name="Monitor", category="Displays",
                 quantity="1", unit_price="100", discount_pct="0"),
    ]
    metrics = product_metrics(make_bundle(rows).analytics_df, make_bundle([]).analytics_df)
    assert [item.product_id for item in metrics] == ["AUD-01", "DSP-01"]
    first = metrics[0]
    assert first.rank == 1
    assert first.revenue == 280.0  # 180 + 100
    assert first.gross_revenue == 300.0
    assert first.units_sold == 3
    assert first.orders == 2
    assert first.avg_selling_price == 93.33
    assert first.avg_discount_pct == 6.7
    assert first.revenue_share == 73.7
    assert metrics[1].rank == 2
    assert metrics[1].growth_pct is None


def test_product_metrics_growth_against_previous_period():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-06-10", product_id="AUD-01", quantity="2", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-05-10", product_id="AUD-01", quantity="1", unit_price="100", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    cur = filter_df(df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    prev = filter_df(df, Filters(), date(2025, 5, 1), date(2025, 5, 31))
    metric = product_metrics(cur, prev)[0]
    assert metric.revenue == 200.0
    assert metric.previous_revenue == 100.0
    assert metric.growth_pct == 100.0


# ---------------------------------------------------------------------------
# Series, granularity & distributions
# ---------------------------------------------------------------------------


def test_granularity_auto_selection():
    assert resolve_granularity("auto", date(2025, 1, 1), date(2025, 1, 31)) == "day"
    assert resolve_granularity("auto", date(2025, 1, 1), date(2025, 2, 1)) == "week"
    assert resolve_granularity("auto", date(2025, 1, 1), date(2025, 6, 30)) == "month"
    assert resolve_granularity("day", date(2025, 1, 1), date(2025, 12, 31)) == "day"


def test_daily_series_zero_fills_missing_days():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-01", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-03-03", quantity="1", unit_price="50", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    series = build_series(df, date(2025, 3, 1), date(2025, 3, 4), "day")
    assert [point.period_start.isoformat() for point in series.points] == [
        "2025-03-01", "2025-03-02", "2025-03-03", "2025-03-04",
    ]
    assert [point.revenue for point in series.points] == [100.0, 0.0, 50.0, 0.0]
    assert [point.orders for point in series.points] == [1, 0, 1, 0]
    assert series.points[0].aov == 100.0
    assert series.points[1].aov == 0.0
    assert all(point.previous_revenue is None for point in series.points)


def test_weekly_series_buckets_start_on_monday():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-05", quantity="1", unit_price="100", discount_pct="0"),  # Wed
        make_row(order_id="ORD-2", order_date="2025-03-10", quantity="1", unit_price="200", discount_pct="0"),  # Mon
    ]
    df = make_bundle(rows).analytics_df
    series = build_series(df, date(2025, 3, 3), date(2025, 3, 16), "week")
    assert [point.period_start.isoformat() for point in series.points] == ["2025-03-03", "2025-03-10"]
    assert [point.revenue for point in series.points] == [100.0, 200.0]


def test_monthly_series_aggregates_by_calendar_month():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-01-15", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-01-28", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-03-02", quantity="1", unit_price="100", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    series = build_series(df, date(2025, 1, 1), date(2025, 3, 31), "month")
    assert [point.label for point in series.points] == ["Jan 2025", "Feb 2025", "Mar 2025"]
    assert [point.revenue for point in series.points] == [200.0, 0.0, 100.0]


def test_previous_series_is_aligned_by_position():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-01", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-03-02", quantity="1", unit_price="150", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-02-27", quantity="1", unit_price="80", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    cur = filter_df(df, Filters(), date(2025, 3, 1), date(2025, 3, 2))
    prev = filter_df(df, Filters(), date(2025, 2, 27), date(2025, 2, 28))
    series = build_series(cur, date(2025, 3, 1), date(2025, 3, 2), "day",
                          prev_df=prev, prev_start=date(2025, 2, 27), prev_end=date(2025, 2, 28))
    assert series.points[0].previous_revenue == 80.0
    assert series.points[0].previous_orders == 1
    assert series.points[1].previous_revenue == 0.0
    assert series.points[1].previous_orders == 0


def test_series_is_empty_when_no_data_in_scope():
    empty_df = make_bundle([]).analytics_df
    series = build_series(empty_df, date(2025, 1, 1), date(2025, 1, 31), "day")
    assert series.points == []


def test_order_value_distribution_buckets_orders_not_line_items():
    rows = [
        # Order A: 60 + 60 = 120 -> bucket 100–249
        make_row(order_id="ORD-A", quantity="1", unit_price="60", discount_pct="0"),
        make_row(order_id="ORD-A", product_id="AUD-02", quantity="1", unit_price="60", discount_pct="0"),
        # Order B: 40 -> bucket < 100
        make_row(order_id="ORD-B", quantity="1", unit_price="40", discount_pct="0"),
        # Order C: 3000 -> bucket 2500+
        make_row(order_id="ORD-C", quantity="1", unit_price="3000", discount_pct="0"),
    ]
    buckets = {bucket.key: bucket for bucket in order_value_distribution(make_bundle(rows).analytics_df)}
    assert buckets["under_100"].orders == 1
    assert buckets["100_249"].orders == 1
    assert buckets["100_249"].revenue == 120.0
    assert buckets["2500_plus"].orders == 1
    assert buckets["500_999"].orders == 0
    assert buckets["under_100"].share_pct == 33.3
    assert sum(bucket.orders for bucket in buckets.values()) == 3


def test_weekday_metrics_average_over_calendar_occurrences():
    # 2025-03-03 is a Monday, 2025-03-04 Tuesday, 2025-03-10 Monday.
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-03", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-03-10", quantity="1", unit_price="200", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-03-04", quantity="1", unit_price="60", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    metrics = weekday_metrics(df, date(2025, 3, 3), date(2025, 3, 16))
    monday = metrics[0]
    tuesday = metrics[1]
    assert monday.label == "Mon"
    assert monday.occurrences == 2
    assert monday.revenue == 300.0
    assert monday.daily_average == 150.0
    assert monday.share_pct == 83.3
    assert tuesday.occurrences == 2
    assert tuesday.daily_average == 30.0  # one Tuesday with sales, one without
    assert metrics[6].occurrences == 2
    assert metrics[6].revenue == 0.0


def test_indicators_include_discount_and_repeat_customer_metrics():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-03-03", customer_id="CUST-1", quantity="2", unit_price="100", discount_pct="10"),
        make_row(order_id="ORD-2", order_date="2025-03-04", customer_id="CUST-1", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-03-05", customer_id="CUST-2", quantity="1", unit_price="100", discount_pct="0"),
    ]
    df = make_bundle(rows).analytics_df
    indicators = {item.key: item for item in compute_indicators(df, make_bundle([]).analytics_df, date(2025, 3, 1), date(2025, 3, 7))}
    assert indicators["gross_revenue"].display == "$400"
    assert indicators["discount_impact"].value == 20.0
    assert indicators["avg_discount"].display == "5.0%"
    assert indicators["active_products"].value == 1
    assert indicators["repeat_customer_rate"].display == "50.0%"
    assert indicators["peak_weekday"].display == "Monday"  # 2025-03-03 has $180, the highest day
    assert "No prior-period baseline" in (indicators["gross_revenue"].hint or "")


# ---------------------------------------------------------------------------
# Product sorting
# ---------------------------------------------------------------------------


def _bundle_for_sorting():
    rows = [
        make_row(order_id="A1", order_date="2025-06-02", product_id="AUD-01", product_name="Zeta Speaker", category="Audio", quantity="1", unit_price="300", discount_pct="0"),
        make_row(order_id="A2", order_date="2025-06-03", product_id="DSP-01", product_name="Alpha Monitor", category="Displays", quantity="5", unit_price="40", discount_pct="0"),
        make_row(order_id="A3", order_date="2025-06-04", product_id="HOF-01", product_name="Mid Desk", category="Home Office", quantity="2", unit_price="100", discount_pct="20"),
        # previous period sales for growth comparisons
        make_row(order_id="B1", order_date="2025-05-02", product_id="AUD-01", product_name="Zeta Speaker", category="Audio", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="B2", order_date="2025-05-03", product_id="DSP-01", product_name="Alpha Monitor", category="Displays", quantity="1", unit_price="100", discount_pct="0"),
    ]
    return make_bundle(rows)


def test_products_endpoint_builder_sorts_and_totals():
    bundle = _bundle_for_sorting()
    filters = Filters(start=date(2025, 6, 1), end=date(2025, 6, 30))
    response = build_products(bundle, filters, "revenue", "desc")
    assert [row.product_id for row in response.rows] == ["AUD-01", "DSP-01", "HOF-01"]
    assert response.rows[0].growth_pct == 200.0
    assert response.order == "desc"
    assert response.totals.revenue == 660.0
    assert response.totals.units_sold == 8
    assert response.totals.orders == 3
    assert response.totals.product_count == 3
    assert response.totals.average_selling_price == 82.5


def test_product_sorting_by_name_units_category_price_growth():
    bundle = _bundle_for_sorting()
    filters = Filters(start=date(2025, 6, 1), end=date(2025, 6, 30))
    by_name = build_products(bundle, filters, "name", "asc")
    assert [row.product_name for row in by_name.rows] == ["Alpha Monitor", "Mid Desk", "Zeta Speaker"]
    by_units = build_products(bundle, filters, "units", "desc")
    assert [row.product_id for row in by_units.rows] == ["DSP-01", "HOF-01", "AUD-01"]
    by_price = build_products(bundle, filters, "avg_price", "desc")
    assert [row.product_id for row in by_price.rows] == ["AUD-01", "HOF-01", "DSP-01"]
    # growth: none for HOF-01 (no previous revenue) -> must be last even in desc order
    by_growth = build_products(bundle, filters, "growth", "desc")
    assert [row.product_id for row in by_growth.rows] == ["AUD-01", "DSP-01", "HOF-01"]
    # default order for name is ascending
    default_name = build_products(bundle, filters, "name")
    assert default_name.order == "asc"
    assert [row.product_name for row in default_name.rows][0] == "Alpha Monitor"


def test_sort_product_rows_category_groups_and_keeps_rank_tiebreak():
    bundle = _bundle_for_sorting()
    filters = Filters(start=date(2025, 6, 1), end=date(2025, 6, 30))
    metrics = build_products(bundle, filters, "revenue", "desc").rows
    sorted_rows = sort_product_rows(metrics, "category", "asc")
    assert [row.category for row in sorted_rows] == ["Audio", "Displays", "Home Office"]


def test_products_response_for_empty_scope():
    bundle = _bundle_for_sorting()
    response = build_products(bundle, Filters(start=date(2025, 1, 1), end=date(2025, 1, 31)))
    assert response.rows == []
    assert response.totals.revenue == 0.0
    assert response.totals.product_count == 0
    assert response.totals.average_selling_price == 0.0
