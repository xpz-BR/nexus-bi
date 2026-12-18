"""Deterministic, rule-based business insights.

There is no machine learning here: every insight is a documented rule applied
to the validated data. Each insight states its rule and exposes the numbers it
was derived from, so a reader can verify the conclusion.
"""

from __future__ import annotations

from datetime import date

from app.models.schemas import (
    DatasetMeta,
    Insight,
    InsightCounts,
    InsightMetric,
    InsightsResponse,
    InsightTone,
    PeriodRange,
)
from app.services.analytics import (
    Filters,
    category_metrics,
    compute_kpis,
    filter_df,
    period_range,
    previous_period,
    product_metrics,
    resolve_period,
    weekday_metrics,
)
from app.services.dataset import DatasetBundle
from app.utils import formatting as fmt

STEADY_BAND_PCT = 2.0
CATEGORY_CONCENTRATION_PCT = 40.0
PRODUCT_GROWTH_THRESHOLD_PCT = 15.0
PRODUCT_MIN_PREVIOUS_REVENUE = 500.0
DISCOUNT_FLAG_PCT = 12.0
DISCOUNT_WARNING_PCT = 20.0
WEEKDAY_MIN_LIFT_PCT = 3.0
PEAK_MONTH_MIN_DAYS = 60


def _metric(label: str, value: str) -> InsightMetric:
    return InsightMetric(label=label, value=value)


def _insight(
    *,
    id: str,
    category: str,
    tone: InsightTone,
    title: str,
    body: str,
    rule: str,
    metrics: list[InsightMetric] | None = None,
) -> Insight:
    return Insight(id=id, category=category, tone=tone, title=title, body=body, rule=rule, metrics=metrics or [])


def _quality_insight(bundle: DatasetBundle) -> Insight:
    quality = bundle.quality
    if quality.error_records > 0:
        excluded_pct = quality.error_records / quality.total_records * 100.0 if quality.total_records else 0.0
        eligible = quality.valid_records + quality.warning_records
        return _insight(
            id="data-quality",
            category="quality",
            tone="warning",
            title=f"{quality.error_records:,} records with errors are excluded from analytics",
            body=(
                f"{quality.error_records:,} of {quality.total_records:,} records ({excluded_pct:.1f}%) failed validation "
                f"and do not contribute to any metric. Revenue and every other figure are computed from the remaining "
                f"{eligible:,} eligible records. Review the Data Quality section for row-level detail."
            ),
            rule="Any record with at least one error-severity issue is excluded from all analytical calculations.",
            metrics=[
                _metric("Excluded records", f"{quality.error_records:,}"),
                _metric("Quality score", f"{quality.quality_score:.1f} / 100"),
            ],
        )
    if quality.warning_records > 0:
        return _insight(
            id="data-quality",
            category="quality",
            tone="warning",
            title=f"{quality.warning_records:,} records carry warnings and remain in analytics",
            body=(
                f"No records have blocking errors, but {quality.warning_records:,} of {quality.total_records:,} carry "
                f"warnings such as conflicting category labels. Flagged categories are mapped to the product's majority "
                f"category; warnings count at half weight in the quality score of {quality.quality_score:.1f} / 100."
            ),
            rule="Records with warnings only remain in analytics; each contributes 0.5 instead of 1.0 to the quality score.",
            metrics=[
                _metric("Warning records", f"{quality.warning_records:,}"),
                _metric("Quality score", f"{quality.quality_score:.1f} / 100"),
            ],
        )
    return _insight(
        id="data-quality",
        category="quality",
        tone="positive",
        title=f"All {quality.total_records:,} records passed validation",
        body=(
            "No missing values, duplicate lines, invalid dates, invalid numbers, negative quantities, invalid prices, "
            f"invalid discounts or category conflicts were detected in the active dataset. Quality score: "
            f"{quality.quality_score:.1f} / 100."
        ),
        rule="Dataset-level validation across every supported check; see Data Quality for the full breakdown.",
        metrics=[
            _metric("Records checked", f"{quality.total_records:,}"),
            _metric("Quality score", f"{quality.quality_score:.1f} / 100"),
        ],
    )


def _no_data_insight(period: PeriodRange, scope_note: str) -> Insight:
    return _insight(
        id="no-data",
        category="coverage",
        tone="neutral",
        title="No sales recorded in this scope",
        body=(
            f"No valid transactions match {fmt.short_date(period.start)} – {fmt.short_date(period.end)}"
            f"{scope_note}. Widen the date range or clear a filter to generate insights."
        ),
        rule="Requires at least one valid transaction inside the selected period and filters.",
    )


def _scope_note(filters: Filters) -> str:
    parts: list[str] = []
    if filters.category:
        parts.append(f"category “{filters.category}”")
    if filters.product:
        parts.append(f"product “{filters.product}”")
    if filters.segment:
        parts.append(f"segment “{filters.segment}”")
    if filters.region:
        parts.append(f"region “{filters.region}”")
    if filters.channel:
        parts.append(f"channel “{filters.channel}”")
    return " with " + ", ".join(parts) if parts else ""


def _revenue_trend(cur_k: dict, prev_k: dict, period: PeriodRange) -> Insight:
    cur, prev = cur_k["revenue"], prev_k["revenue"]
    label = f"{fmt.short_date(period.start)} – {fmt.short_date(period.end)}"
    if prev <= 0:
        return _insight(
            id="revenue-trend",
            category="growth",
            tone="neutral",
            title="No prior-period baseline for revenue",
            body=(
                f"The selected period generated {fmt.money(cur)} in net revenue across {period.days} days, but the "
                f"preceding {period.days}-day window contains no sales for this scope, so no growth rate is reported."
            ),
            rule="A percentage change is reported only when the previous period has positive revenue.",
            metrics=[_metric("Net revenue", fmt.money(cur)), _metric("Previous period", fmt.money(0))],
        )
    change = (cur - prev) / prev * 100.0
    delta = cur - prev
    if change >= STEADY_BAND_PCT:
        tone: InsightTone = "positive"
        title = f"Revenue increased {change:.1f}% versus the previous period"
    elif change <= -STEADY_BAND_PCT:
        tone = "negative"
        title = f"Revenue declined {abs(change):.1f}% versus the previous period"
    else:
        tone = "neutral"
        title = f"Revenue held steady ({fmt.percent(change, signed=True)}) versus the previous period"
    return _insight(
        id="revenue-trend",
        category="growth",
        tone=tone,
        title=title,
        body=(
            f"Net revenue reached {fmt.money(cur)} for {label} ({period.days} days), compared with {fmt.money(prev)} "
            f"in the preceding {period.days}-day period — a change of {fmt.signed_money(delta)} ({fmt.percent(change, signed=True)})."
        ),
        rule=(
            "Compares net revenue in the selected period with the immediately preceding window of equal length. "
            f"A change within ±{STEADY_BAND_PCT:.0f}% is reported as steady."
        ),
        metrics=[
            _metric("Net revenue", fmt.money(cur)),
            _metric("Previous period", fmt.money(prev)),
            _metric("Change", f"{fmt.signed_money(delta)} · {fmt.percent(change, signed=True)}"),
        ],
    )


def _growth_driver(cur_k: dict, prev_k: dict) -> Insight | None:
    if prev_k["revenue"] <= 0 or cur_k["revenue"] <= 0:
        return None
    revenue_change = (cur_k["revenue"] - prev_k["revenue"]) / prev_k["revenue"] * 100.0
    if abs(revenue_change) < STEADY_BAND_PCT:
        return None
    orders_change = (cur_k["orders"] - prev_k["orders"]) / prev_k["orders"] * 100.0 if prev_k["orders"] > 0 else 0.0
    aov_change = (cur_k["aov"] - prev_k["aov"]) / prev_k["aov"] * 100.0 if prev_k["aov"] > 0 else 0.0

    direction = "growth" if revenue_change > 0 else "decline"
    same_direction_orders = (orders_change > 0) == (revenue_change > 0)
    same_direction_aov = (aov_change > 0) == (revenue_change > 0)

    if same_direction_orders and not same_direction_aov:
        driver = "Order volume"
        title = f"{driver} drove the revenue {direction}"
    elif same_direction_aov and not same_direction_orders:
        driver = "Average order value"
        title = f"{driver} drove the revenue {direction}"
    elif same_direction_orders and same_direction_aov:
        driver = "Order volume" if abs(orders_change) >= abs(aov_change) else "Average order value"
        title = f"{driver} led the revenue {direction}"
    else:
        driver = "Revenue"
        title = f"Revenue {direction} was not explained by order volume or average order value"

    return _insight(
        id="growth-driver",
        category="growth",
        tone="neutral",
        title=title,
        body=(
            f"Versus the previous period, orders changed {fmt.percent(orders_change, signed=True)} and average order "
            f"value changed {fmt.percent(aov_change, signed=True)}. Order volume moved from {prev_k['orders']:,.0f} to "
            f"{cur_k['orders']:,.0f} orders; average order value moved from {fmt.money_exact(prev_k['aov'])} to "
            f"{fmt.money_exact(cur_k['aov'])}."
        ),
        rule=(
            "Decomposes the revenue change into its two drivers — order count and average order value (revenue ÷ orders) "
            "— and identifies which moved with revenue."
        ),
        metrics=[
            _metric("Orders change", fmt.percent(orders_change, signed=True)),
            _metric("AOV change", fmt.percent(aov_change, signed=True)),
        ],
    )


def _category_insight(bundle: DatasetBundle, cur_df, prev_df) -> Insight | None:
    categories = category_metrics(cur_df, prev_df)
    if not categories:
        return None
    top = categories[0]
    total = sum(item.revenue for item in categories)
    growth = fmt.percent(top.growth_pct, signed=True) if top.growth_pct is not None else "no prior baseline"
    metrics = [
        _metric("Category revenue", fmt.money(top.revenue)),
        _metric("Share of revenue", f"{top.share_pct:.1f}%"),
        _metric("Growth vs previous", growth),
    ]
    if top.share_pct >= CATEGORY_CONCENTRATION_PCT:
        return _insight(
            id="category-concentration",
            category="mix",
            tone="warning",
            title=f"{top.category} accounts for {top.share_pct:.1f}% of revenue",
            body=(
                f"{top.category} generated {fmt.money(top.revenue)} of {fmt.money(total)} net revenue across "
                f"{top.orders:,} orders. A single category above {CATEGORY_CONCENTRATION_PCT:.0f}% of revenue is a "
                f"concentration worth monitoring: demand shifts in it move the whole business."
            ),
            rule=(
                "Top category by net revenue inside the selected scope. Shares of "
                f"{CATEGORY_CONCENTRATION_PCT:.0f}% or more are flagged as concentrated."
            ),
            metrics=metrics,
        )
    return _insight(
        id="category-leader",
        category="mix",
        tone="neutral",
        title=f"{top.category} is the largest category with {top.share_pct:.1f}% of revenue",
        body=(
            f"{top.category} generated {fmt.money(top.revenue)} of {fmt.money(total)} net revenue across "
            f"{top.orders:,} orders, ahead of {categories[1].category if len(categories) > 1 else 'all other categories'}. "
            f"No single category exceeds the {CATEGORY_CONCENTRATION_PCT:.0f}% concentration threshold."
        ),
        rule=(
            "Top category by net revenue inside the selected scope. Shares of "
            f"{CATEGORY_CONCENTRATION_PCT:.0f}% or more are flagged as concentrated."
        ),
        metrics=metrics,
    )


def _product_momentum_insights(cur_df, prev_df, cur_revenue: float) -> list[Insight]:
    products = product_metrics(cur_df, prev_df)
    threshold = max(PRODUCT_MIN_PREVIOUS_REVENUE, cur_revenue * 0.005)
    insights: list[Insight] = []

    growing = [
        product
        for product in products
        if product.previous_revenue >= threshold
        and product.growth_pct is not None
        and product.growth_pct >= PRODUCT_GROWTH_THRESHOLD_PCT
    ]
    if growing:
        best = max(growing, key=lambda product: (product.growth_pct or 0.0, product.revenue))
        insights.append(
            _insight(
                id="product-growth",
                category="products",
                tone="positive",
                title=f"{best.product_name} revenue grew {best.growth_pct:.1f}% versus the previous period",
                body=(
                    f"{best.product_name} ({best.category}) generated {fmt.money(best.revenue)} from "
                    f"{best.units_sold:,} units, up from {fmt.money(best.previous_revenue)} in the previous period. "
                    f"It now represents {best.revenue_share:.1f}% of scope revenue at an average selling price of "
                    f"{fmt.money_exact(best.avg_selling_price)}."
                ),
                rule=(
                    f"Fastest-growing product with at least {fmt.money(threshold)} in the previous period and revenue "
                    f"growth of {PRODUCT_GROWTH_THRESHOLD_PCT:.0f}% or more."
                ),
                metrics=[
                    _metric("Revenue", fmt.money(best.revenue)),
                    _metric("Previous period", fmt.money(best.previous_revenue)),
                    _metric("Growth", fmt.percent(best.growth_pct, signed=True)),
                ],
            )
        )

    declining = [
        product
        for product in products
        if product.previous_revenue >= threshold
        and product.growth_pct is not None
        and product.growth_pct <= -PRODUCT_GROWTH_THRESHOLD_PCT
    ]
    if declining:
        worst = min(declining, key=lambda product: (product.growth_pct or 0.0, -product.previous_revenue))
        drop = abs(worst.growth_pct or 0.0)
        insights.append(
            _insight(
                id="product-decline",
                category="products",
                tone="negative",
                title=f"{worst.product_name} revenue fell {drop:.1f}% versus the previous period",
                body=(
                    f"{worst.product_name} ({worst.category}) dropped from {fmt.money(worst.previous_revenue)} to "
                    f"{fmt.money(worst.revenue)} — {fmt.signed_money(worst.revenue - worst.previous_revenue)} in lost "
                    f"revenue. It still contributes {worst.revenue_share:.1f}% of scope revenue, so the decline matters."
                ),
                rule=(
                    f"Steepest-declining product with at least {fmt.money(threshold)} in the previous period and a "
                    f"revenue drop of {PRODUCT_GROWTH_THRESHOLD_PCT:.0f}% or more."
                ),
                metrics=[
                    _metric("Revenue", fmt.money(worst.revenue)),
                    _metric("Previous period", fmt.money(worst.previous_revenue)),
                    _metric("Change", fmt.percent(worst.growth_pct, signed=True)),
                ],
            )
        )
    return insights


def _discount_insight(cur_df, prev_df) -> Insight | None:
    gross = float(cur_df["gross_amount"].sum())
    if gross <= 0:
        return None
    net = float(cur_df["revenue"].sum())
    discount_amount = gross - net
    average = discount_amount / gross * 100.0

    prev_gross = float(prev_df["gross_amount"].sum()) if not prev_df.empty else 0.0
    prev_net = float(prev_df["revenue"].sum()) if not prev_df.empty else 0.0
    prev_average: float | None = None
    if prev_gross > 0:
        prev_average = (prev_gross - prev_net) / prev_gross * 100.0
    delta_pp = average - prev_average if prev_average is not None else None

    should_report = average >= DISCOUNT_FLAG_PCT or (delta_pp is not None and abs(delta_pp) >= 1.0)
    if not should_report:
        return None

    body = (
        f"Discounting averaged {average:.1f}% across the scope, turning {fmt.money(gross)} of gross revenue into "
        f"{fmt.money(net)} of net revenue."
    )
    if delta_pp is not None and prev_average is not None:
        body += f" That is {delta_pp:+.1f} percentage points versus the previous period ({prev_average:.1f}%)."

    metrics = [
        _metric("Discount amount", fmt.money(discount_amount)),
        _metric("Average discount", f"{average:.1f}%"),
        _metric("Of gross revenue", f"{average:.1f}%"),
    ]
    if delta_pp is not None:
        metrics.append(_metric("vs previous period", f"{delta_pp:+.1f} pp"))

    return _insight(
        id="discount-impact",
        category="pricing",
        tone="warning" if average >= DISCOUNT_WARNING_PCT else "neutral",
        title=f"Discounts reduced gross revenue by {fmt.money(discount_amount)}",
        body=body,
        rule=(
            "Average discount = (gross revenue − net revenue) ÷ gross revenue on valid line items. Reported when the "
            f"average is at least {DISCOUNT_FLAG_PCT:.0f}% or moves by at least 1 percentage point versus the previous period."
        ),
        metrics=metrics,
    )


def _weekday_insight(cur_df, start: date, end: date, period: PeriodRange) -> Insight | None:
    if period.days < 7:
        return None
    metrics = weekday_metrics(cur_df, start, end)
    total = sum(item.revenue for item in metrics)
    if total <= 0:
        return None
    overall_average = total / period.days
    best = max(metrics, key=lambda item: (item.daily_average, item.revenue))
    if overall_average <= 0:
        return None
    lift = (best.daily_average - overall_average) / overall_average * 100.0
    if lift < WEEKDAY_MIN_LIFT_PCT:
        return None
    day_name = fmt.WEEKDAY_NAMES[best.weekday]
    return _insight(
        id="weekday-peak",
        category="timing",
        tone="neutral",
        title=f"{day_name}s generate the highest average revenue",
        body=(
            f"{day_name}s average {fmt.money(best.daily_average)} per day across {best.occurrences} occurrences in the "
            f"selected period, {lift:.1f}% above the overall daily average of {fmt.money(overall_average)}. They "
            f"contribute {best.share_pct:.1f}% of period revenue."
        ),
        rule=(
            "Average net revenue per calendar occurrence of each weekday inside the selected period, including days "
            f"without sales. Reported when the leading weekday is at least {WEEKDAY_MIN_LIFT_PCT:.0f}% above the overall daily average."
        ),
        metrics=[
            _metric(f"Avg per {best.label}", fmt.money(best.daily_average)),
            _metric("Occurrences", str(best.occurrences)),
            _metric("Share of revenue", f"{best.share_pct:.1f}%"),
        ],
    )


def _peak_month_insight(cur_df, period: PeriodRange) -> Insight | None:
    if period.days < PEAK_MONTH_MIN_DAYS or cur_df.empty:
        return None
    month_keys = cur_df["order_date"].dt.to_period("M").dt.start_time
    monthly = cur_df.groupby(month_keys).agg(revenue=("revenue", "sum"), orders=("order_id", "nunique"))
    if monthly.empty:
        return None
    best_key = monthly["revenue"].idxmax()
    best_row = monthly.loc[best_key]
    total = float(cur_df["revenue"].sum())
    share = float(best_row["revenue"]) / total * 100.0 if total > 0 else 0.0
    best_date = best_key.date() if hasattr(best_key, "date") else best_key
    month_count = int(monthly.shape[0])
    return _insight(
        id="peak-month",
        category="timing",
        tone="neutral",
        title=f"{fmt.month_label(best_date)} was the strongest month with {fmt.money(float(best_row['revenue']))}",
        body=(
            f"It produced {share:.1f}% of scope revenue across {int(best_row['orders']):,} orders. The selected period "
            f"covers {month_count} calendar months."
        ),
        rule=(
            "Calendar month with the highest net revenue inside the selected period. Reported for periods of "
            f"{PEAK_MONTH_MIN_DAYS} days or more."
        ),
        metrics=[
            _metric("Month revenue", fmt.money(float(best_row["revenue"]))),
            _metric("Share of period", f"{share:.1f}%"),
            _metric("Orders", f"{int(best_row['orders']):,}"),
        ],
    )


def _customer_insight(cur_df, prev_df, cur_orders: float) -> Insight | None:
    orders_per_customer = cur_df.groupby("customer_id")["order_id"].nunique()
    customers = int(orders_per_customer.shape[0])
    if customers < 10:
        return None
    repeat = int((orders_per_customer >= 2).sum())
    rate = repeat / customers * 100.0
    per_customer = cur_orders / customers if customers else 0.0
    body = (
        f"{repeat:,} of {customers:,} customers in scope ordered at least twice, placing {cur_orders:,.0f} orders "
        f"({per_customer:.2f} orders per customer on average)."
    )
    metrics = [
        _metric("Repeat rate", f"{rate:.1f}%"),
        _metric("Repeat customers", f"{repeat:,} of {customers:,}"),
        _metric("Orders per customer", f"{per_customer:.2f}"),
    ]
    if not prev_df.empty:
        prev_orders_per_customer = prev_df.groupby("customer_id")["order_id"].nunique()
        prev_customers = int(prev_orders_per_customer.shape[0])
        if prev_customers >= 10:
            prev_rate = float((prev_orders_per_customer >= 2).sum()) / prev_customers * 100.0
            delta = rate - prev_rate
            body += f" The repeat rate was {prev_rate:.1f}% in the previous period ({delta:+.1f} percentage points)."
            metrics.append(_metric("vs previous period", f"{delta:+.1f} pp"))
    return _insight(
        id="repeat-customers",
        category="customers",
        tone="positive" if rate >= 30.0 else "neutral",
        title=f"{rate:.1f}% of customers placed more than one order",
        body=body,
        rule=(
            "Share of distinct customers with two or more distinct orders in the selected period; compared with the "
            "previous period when it contains at least 10 customers."
        ),
        metrics=metrics,
    )


def generate_insights(bundle: DatasetBundle, filters: Filters) -> InsightsResponse:
    meta: DatasetMeta = bundle.meta
    start, end = resolve_period(meta, filters)
    prev_start, prev_end = previous_period(start, end)
    cur_df = filter_df(bundle.analytics_df, filters, start, end)
    prev_df = filter_df(bundle.analytics_df, filters, prev_start, prev_end)

    period = period_range(start, end)
    prev_period = period_range(prev_start, prev_end)

    insights: list[Insight] = [_quality_insight(bundle)]

    if cur_df.empty:
        insights.append(_no_data_insight(period, _scope_note(filters)))
    else:
        cur_k = compute_kpis(cur_df)
        prev_k = compute_kpis(prev_df)

        insights.append(_revenue_trend(cur_k, prev_k, period))

        driver = _growth_driver(cur_k, prev_k)
        if driver is not None:
            insights.append(driver)

        category = _category_insight(bundle, cur_df, prev_df)
        if category is not None:
            insights.append(category)

        insights.extend(_product_momentum_insights(cur_df, prev_df, cur_k["revenue"]))

        discount = _discount_insight(cur_df, prev_df)
        if discount is not None:
            insights.append(discount)

        weekday = _weekday_insight(cur_df, start, end, period)
        if weekday is not None:
            insights.append(weekday)

        peak_month = _peak_month_insight(cur_df, period)
        if peak_month is not None:
            insights.append(peak_month)

        customer = _customer_insight(cur_df, prev_df, cur_k["orders"])
        if customer is not None:
            insights.append(customer)

    counts = InsightCounts(
        positive=sum(1 for insight in insights if insight.tone == "positive"),
        negative=sum(1 for insight in insights if insight.tone == "negative"),
        warning=sum(1 for insight in insights if insight.tone == "warning"),
        neutral=sum(1 for insight in insights if insight.tone == "neutral"),
    )

    return InsightsResponse(
        period=period,
        previous_period=prev_period,
        insights=insights,
        counts=counts,
        record_count=int(len(cur_df)),
    )
