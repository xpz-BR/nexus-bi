"""Deterministic insight rules."""

from __future__ import annotations

from datetime import date

from app.services.analytics import Filters
from app.services.insights import (
    _category_insight,
    _customer_insight,
    _discount_insight,
    _growth_driver,
    _peak_month_insight,
    _product_momentum_insights,
    _revenue_trend,
    _weekday_insight,
    generate_insights,
    period_range,
)
from app.services.analytics import compute_kpis, filter_df
from tests.conftest import make_bundle, make_row


def _by_id(response):
    return {insight.id: insight for insight in response.insights}


def _kpis(bundle, start: date, end: date, filters: Filters | None = None):
    filters = filters or Filters()
    return compute_kpis(filter_df(bundle.analytics_df, filters, start, end))


# ---------------------------------------------------------------------------
# Data-quality insight
# ---------------------------------------------------------------------------


def test_clean_dataset_reports_positive_quality_insight_first():
    response = generate_insights(make_bundle([make_row()]), Filters(start=date(2025, 3, 1), end=date(2025, 3, 31)))
    first = response.insights[0]
    assert first.id == "data-quality"
    assert first.tone == "positive"
    assert first.title == "All 1 records passed validation"
    assert first.metrics[1].value == "100.0 / 100"


def test_error_records_produce_warning_insight_and_are_excluded():
    rows = [make_row(order_id="ORD-1"), make_row(order_id="ORD-2", unit_price="-5")]
    bundle = make_bundle(rows)
    response = generate_insights(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31)))
    quality = response.insights[0]
    assert quality.tone == "warning"
    assert "1 records with errors are excluded from analytics" in quality.title
    assert quality.metrics[0].value == "1"
    # Score: 1 valid of 2 records, the error record scores 0 -> 50.0
    assert quality.metrics[1].value == "50.0 / 100"
    assert bundle.quality.quality_score == 50.0


def test_warning_only_records_are_reported_as_warnings():
    rows = [
        make_row(order_id="ORD-1", product_id="ACC-02", category="Accessories"),
        make_row(order_id="ORD-2", product_id="ACC-02", category="Accessories"),
        make_row(order_id="ORD-3", product_id="ACC-02", category="Peripherals"),
    ]
    response = generate_insights(make_bundle(rows), Filters(start=date(2025, 3, 1), end=date(2025, 3, 31)))
    quality = response.insights[0]
    assert quality.tone == "warning"
    assert quality.title == "1 records carry warnings and remain in analytics"
    assert quality.metrics[0].value == "1"
    assert quality.metrics[1].value == "83.3 / 100"


def test_no_data_scope_yields_single_no_data_insight_after_quality():
    bundle = make_bundle([make_row(order_date="2025-03-10")])
    response = generate_insights(bundle, Filters(start=date(2025, 6, 1), end=date(2025, 6, 30)))
    assert [insight.id for insight in response.insights] == ["data-quality", "no-data"]
    no_data = response.insights[1]
    assert no_data.tone == "neutral"
    assert no_data.title == "No sales recorded in this scope"
    assert "Jun 1, 2025 – Jun 30, 2025" in no_data.body
    assert response.record_count == 0


# ---------------------------------------------------------------------------
# Revenue trend & growth driver
# ---------------------------------------------------------------------------


def test_revenue_trend_positive_negative_and_steady_bands():
    period = period_range(date(2025, 3, 1), date(2025, 3, 31))
    up = _revenue_trend({"revenue": 200.0, "orders": 2, "aov": 100.0, "units": 2}, {"revenue": 100.0, "orders": 1, "aov": 100.0, "units": 1}, period)
    assert up.tone == "positive"
    assert up.title == "Revenue increased 100.0% versus the previous period"
    assert up.metrics[2].value == "+$100 · +100.0%"

    down = _revenue_trend({"revenue": 80.0, "orders": 1, "aov": 80.0, "units": 1}, {"revenue": 100.0, "orders": 1, "aov": 100.0, "units": 1}, period)
    assert down.tone == "negative"
    assert down.title == "Revenue declined 20.0% versus the previous period"

    steady = _revenue_trend({"revenue": 101.0, "orders": 1, "aov": 101.0, "units": 1}, {"revenue": 100.0, "orders": 1, "aov": 100.0, "units": 1}, period)
    assert steady.tone == "neutral"
    assert "held steady (+1.0%)" in steady.title


def test_revenue_trend_without_previous_baseline():
    period = period_range(date(2025, 3, 1), date(2025, 3, 31))
    insight = _revenue_trend({"revenue": 500.0, "orders": 2, "aov": 250.0, "units": 2}, {"revenue": 0.0, "orders": 0, "aov": 0.0, "units": 0}, period)
    assert insight.tone == "neutral"
    assert insight.title == "No prior-period baseline for revenue"
    assert "$500" in insight.body


def test_growth_driver_identifies_orders_aov_or_mixed():
    prev = {"revenue": 100.0, "orders": 20.0, "aov": 5.0, "units": 20.0}

    orders_driven = _growth_driver({"revenue": 150.0, "orders": 30.0, "aov": 5.0, "units": 30.0}, prev)
    assert orders_driven is not None
    assert orders_driven.title == "Order volume drove the revenue growth"

    aov_driven = _growth_driver({"revenue": 150.0, "orders": 20.0, "aov": 7.5, "units": 20.0}, prev)
    assert aov_driven is not None
    assert aov_driven.title == "Average order value drove the revenue growth"

    # Orders rose 50% while AOV fell 13%: volume alone drove the +30% revenue change.
    opposite = _growth_driver({"revenue": 130.0, "orders": 30.0, "aov": 4.333}, prev)
    assert opposite is not None
    assert opposite.title == "Order volume drove the revenue growth"
    assert "average order value changed −13.3%" in opposite.body

    mixed = _growth_driver({"revenue": 200.0, "orders": 30.0, "aov": 6.667}, prev)
    assert mixed is not None
    assert mixed.title == "Order volume led the revenue growth"  # +50% orders vs +33% AOV

    assert _growth_driver({"revenue": 101.0, "orders": 20.0, "aov": 5.05}, prev) is None  # within steady band
    assert _growth_driver({"revenue": 0.0, "orders": 0.0, "aov": 0.0, "units": 0.0}, prev) is None  # empty current period


# ---------------------------------------------------------------------------
# Category, product & discount rules
# ---------------------------------------------------------------------------


def test_category_insight_flags_concentration_above_threshold():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-06-02", category="Audio", product_id="AUD-01", quantity="1", unit_price="600", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-06-03", category="Displays", product_id="DSP-01", product_name="Monitor", quantity="1", unit_price="400", discount_pct="0"),
    ]
    bundle = make_bundle(rows)
    cur = filter_df(bundle.analytics_df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    prev = filter_df(bundle.analytics_df, Filters(), date(2025, 5, 1), date(2025, 5, 31))
    insight = _category_insight(bundle, cur, prev)
    assert insight is not None
    assert insight.tone == "warning"
    assert insight.title == "Audio accounts for 60.0% of revenue"

    # Now make the split 30/70 in favour of two smaller categories: top share 35% -> no flag
    rows = [
        make_row(order_id="ORD-1", order_date="2025-06-02", category="Audio", product_id="AUD-01", quantity="1", unit_price="350", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-06-03", category="Displays", product_id="DSP-01", product_name="Monitor", quantity="1", unit_price="330", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-06-04", category="Software", product_id="SW-01", product_name="Focus Suite", quantity="1", unit_price="320", discount_pct="0"),
    ]
    bundle = make_bundle(rows)
    cur = filter_df(bundle.analytics_df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    leader = _category_insight(bundle, cur, cur.iloc[0:0])
    assert leader is not None
    assert leader.tone == "neutral"
    assert leader.title == "Audio is the largest category with 35.0% of revenue"


def _momentum_bundle():
    rows = [
        # previous period (May)
        make_row(order_id="P1", order_date="2025-05-05", product_id="AUD-01", product_name="Headphones", category="Audio", quantity="10", unit_price="100", discount_pct="0"),
        make_row(order_id="P2", order_date="2025-05-06", product_id="DSP-04", product_name="Portable Monitor", category="Displays", quantity="20", unit_price="100", discount_pct="0"),
        make_row(order_id="P3", order_date="2025-05-07", product_id="ACC-05", product_name="Tiny Charger", category="Accessories", quantity="2", unit_price="100", discount_pct="0"),
        # current period (June)
        make_row(order_id="C1", order_date="2025-06-05", product_id="AUD-01", product_name="Headphones", category="Audio", quantity="16", unit_price="100", discount_pct="0"),
        make_row(order_id="C2", order_date="2025-06-06", product_id="DSP-04", product_name="Portable Monitor", category="Displays", quantity="8", unit_price="100", discount_pct="0"),
        make_row(order_id="C3", order_date="2025-06-07", product_id="ACC-05", product_name="Tiny Charger", category="Accessories", quantity="10", unit_price="100", discount_pct="0"),
    ]
    return make_bundle(rows)


def test_product_momentum_reports_growth_and_decline_above_thresholds():
    bundle = _momentum_bundle()
    cur = filter_df(bundle.analytics_df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    prev = filter_df(bundle.analytics_df, Filters(), date(2025, 5, 1), date(2025, 5, 31))
    insights = {insight.id: insight for insight in _product_momentum_insights(cur, prev, float(cur["revenue"].sum()))}
    growth = insights["product-growth"]
    assert growth.tone == "positive"
    assert growth.title == "Headphones revenue grew 60.0% versus the previous period"
    decline = insights["product-decline"]
    assert decline.tone == "negative"
    assert decline.title == "Portable Monitor revenue fell 60.0% versus the previous period"
    # Tiny Charger grew +400% but from only $200 previous revenue, below the threshold
    assert "Tiny Charger" not in growth.body


def test_product_momentum_ignores_small_baselines():
    rows = [
        make_row(order_id="P1", order_date="2025-05-05", product_id="ACC-05", product_name="Tiny Charger", category="Accessories", quantity="2", unit_price="100", discount_pct="0"),
        make_row(order_id="C1", order_date="2025-06-05", product_id="ACC-05", product_name="Tiny Charger", category="Accessories", quantity="10", unit_price="100", discount_pct="0"),
        make_row(order_id="P2", order_date="2025-05-06", product_id="AUD-04", product_name="Steady Mic", category="Audio", quantity="30", unit_price="100", discount_pct="0"),
        make_row(order_id="C2", order_date="2025-06-06", product_id="AUD-04", product_name="Steady Mic", category="Audio", quantity="30", unit_price="100", discount_pct="0"),
    ]
    bundle = make_bundle(rows)
    cur = filter_df(bundle.analytics_df, Filters(), date(2025, 6, 1), date(2025, 6, 30))
    prev = filter_df(bundle.analytics_df, Filters(), date(2025, 5, 1), date(2025, 5, 31))
    insights = {insight.id: insight for insight in _product_momentum_insights(cur, prev, float(cur["revenue"].sum()))}
    # Steady Mic did not grow (0%), Tiny Charger's previous revenue ($200) is below the $500 threshold.
    assert insights == {}


def test_discount_insight_reports_high_discount_and_changes():
    cur_df = make_bundle([make_row(quantity="1", unit_price="100", discount_pct="25")]).analytics_df
    prev_df = make_bundle([make_row(quantity="1", unit_price="100", discount_pct="10")]).analytics_df
    insight = _discount_insight(cur_df, prev_df)
    assert insight is not None
    assert insight.tone == "warning"
    assert insight.title == "Discounts reduced gross revenue by $25"
    assert "15.0 percentage points" in insight.body or "+15.0 percentage points" in insight.body
    values = {metric.label: metric.value for metric in insight.metrics}
    assert values["Average discount"] == "25.0%"
    assert values["vs previous period"] == "+15.0 pp"

    # 5% discount, unchanged between periods -> rule does not fire
    low = make_bundle([make_row(quantity="1", unit_price="100", discount_pct="5")]).analytics_df
    assert _discount_insight(low, low) is None
    # 5% -> 7% moves by 2 pp -> reported, neutral tone
    low_prev = make_bundle([make_row(quantity="1", unit_price="100", discount_pct="4")]).analytics_df
    shifted = _discount_insight(low, low_prev)
    assert shifted is not None
    assert shifted.tone == "neutral"


# ---------------------------------------------------------------------------
# Timing & customer rules
# ---------------------------------------------------------------------------


def test_weekday_insight_finds_peak_day_and_requires_a_week():
    rows = []
    # Two full weeks from Monday 2025-06-02 to Sunday 2025-06-15; only Tuesdays sell.
    for index, day in enumerate(["2025-06-03", "2025-06-10"]):
        rows.append(make_row(order_id=f"ORD-{index}", order_date=day, quantity="1", unit_price="300", discount_pct="0"))
    bundle = make_bundle(rows)
    df = filter_df(bundle.analytics_df, Filters(), date(2025, 6, 2), date(2025, 6, 15))
    period = period_range(date(2025, 6, 2), date(2025, 6, 15))
    insight = _weekday_insight(df, period.start, period.end, period)
    assert insight is not None
    assert insight.title == "Tuesdays generate the highest average revenue"
    assert insight.metrics[0].value == "$300"
    assert insight.metrics[1].value == "2"

    short_period = period_range(date(2025, 6, 2), date(2025, 6, 6))
    assert _weekday_insight(df, short_period.start, short_period.end, short_period) is None


def test_peak_month_insight_requires_a_sixty_day_period():
    rows = [
        make_row(order_id="ORD-1", order_date="2025-01-15", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-2", order_date="2025-02-15", quantity="1", unit_price="500", discount_pct="0"),
        make_row(order_id="ORD-3", order_date="2025-02-20", quantity="1", unit_price="100", discount_pct="0"),
        make_row(order_id="ORD-4", order_date="2025-03-15", quantity="1", unit_price="200", discount_pct="0"),
    ]
    bundle = make_bundle(rows)
    df = filter_df(bundle.analytics_df, Filters(), date(2025, 1, 1), date(2025, 3, 31))
    insight = _peak_month_insight(df, period_range(date(2025, 1, 1), date(2025, 3, 31)))
    assert insight is not None
    assert insight.title == "February 2025 was the strongest month with $600"
    metrics = {metric.label: metric.value for metric in insight.metrics}
    assert metrics["Share of period"] == "66.7%"
    assert metrics["Orders"] == "2"

    short = period_range(date(2025, 2, 1), date(2025, 3, 15))
    assert _peak_month_insight(df, short) is None


def test_customer_insight_repeat_rate_and_threshold():
    rows = []
    # 12 customers: 6 place two orders, 6 place one order -> 50% repeat rate
    order_index = 0
    for customer in range(1, 13):
        for repeat in range(2 if customer <= 6 else 1):
            order_index += 1
            rows.append(
                make_row(
                    order_id=f"ORD-{order_index}",
                    order_date="2025-06-05",
                    customer_id=f"CUST-{customer:04d}",
                )
            )
    df = make_bundle(rows).analytics_df
    empty = df.iloc[0:0]
    insight = _customer_insight(df, empty, 18.0)
    assert insight is not None
    assert insight.tone == "positive"
    assert insight.title == "50.0% of customers placed more than one order"
    assert insight.metrics[1].value == "6 of 12"

    tiny = df.loc[df["customer_id"].isin(["CUST-0001", "CUST-0002"])]
    assert _customer_insight(tiny, empty, 4.0) is None


# ---------------------------------------------------------------------------
# Full response assembly
# ---------------------------------------------------------------------------


def test_full_insight_set_counts_add_up():
    bundle = _momentum_bundle()
    response = generate_insights(bundle, Filters(start=date(2025, 6, 1), end=date(2025, 6, 30)))
    ids = [insight.id for insight in response.insights]
    assert ids[0] == "data-quality"
    assert ids[1] == "revenue-trend"
    assert "growth-driver" in ids
    assert "category-concentration" in ids
    assert "product-growth" in ids
    assert "product-decline" in ids
    assert "weekday-peak" in ids
    # Only one customer places orders in this fixture, so the repeat-customer rule (min. 10 customers) stays silent.
    assert "repeat-customers" not in ids
    counts = response.counts
    assert counts.positive + counts.negative + counts.warning + counts.neutral == len(response.insights)
    assert response.record_count == 3  # only June rows are in the current period
    assert response.period.start == date(2025, 6, 1)
    assert response.previous_period.end == date(2025, 5, 31)
    # every insight states its rule and carries at least one metric
    assert all(insight.rule for insight in response.insights)
    assert all(insight.metrics for insight in response.insights)
