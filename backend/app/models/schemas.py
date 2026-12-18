"""Typed API contracts shared by every router.

The frontend mirrors these structures in ``src/types/api.ts``. Any change here
must be reflected there.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Severity = Literal["error", "warning"]
RecordStatus = Literal["valid", "warning", "error"]
DatasetSource = Literal["demo", "validation_sample", "imported"]
Granularity = Literal["day", "week", "month"]
GranularityParam = Literal["auto", "day", "week", "month"]
InsightTone = Literal["positive", "negative", "warning", "neutral"]
SortOrder = Literal["asc", "desc"]
ProductSortField = Literal["rank", "revenue", "units", "name", "category", "avg_price", "growth", "discount"]
TransactionSortField = Literal[
    "row", "order_id", "order_date", "customer_id", "product_name", "category",
    "quantity", "unit_price", "discount_pct", "revenue",
]
TransactionStatusFilter = Literal["all", "valid", "warning", "error"]

# ---------------------------------------------------------------------------
# Errors & health
# ---------------------------------------------------------------------------


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


class HealthResponse(BaseModel):
    status: str
    dataset_source: str
    row_count: int


# ---------------------------------------------------------------------------
# Dataset metadata & filters
# ---------------------------------------------------------------------------


class ProductOption(BaseModel):
    product_id: str
    product_name: str
    category: str


class DatasetMeta(BaseModel):
    source: DatasetSource
    label: str
    filename: str
    row_count: int
    valid_records: int
    warning_records: int
    error_records: int
    issue_count: int
    quality_score: float
    imported_at: datetime | None = None
    date_min: date | None = None
    date_max: date | None = None
    categories: list[str]
    products: list[ProductOption]
    segments: list[str]
    regions: list[str]
    channels: list[str]


class PeriodRange(BaseModel):
    start: date
    end: date
    days: int


# ---------------------------------------------------------------------------
# KPIs & series
# ---------------------------------------------------------------------------


class KpiValue(BaseModel):
    value: float
    previous: float
    delta: float | None = None
    delta_pct: float | None = None


class KpiSet(BaseModel):
    revenue: KpiValue
    orders: KpiValue
    aov: KpiValue
    units: KpiValue


class SeriesPoint(BaseModel):
    period_start: date
    label: str
    revenue: float
    orders: int
    units: int
    aov: float
    previous_revenue: float | None = None
    previous_orders: int | None = None
    previous_units: int | None = None
    previous_aov: float | None = None


class SeriesResponse(BaseModel):
    granularity: Granularity
    points: list[SeriesPoint]


# ---------------------------------------------------------------------------
# Categories, products & indicators
# ---------------------------------------------------------------------------


class CategoryMetric(BaseModel):
    category: str
    revenue: float
    units_sold: int
    orders: int
    share_pct: float
    previous_revenue: float
    growth_pct: float | None = None


class ProductMetric(BaseModel):
    rank: int
    product_id: str
    product_name: str
    category: str
    revenue: float
    gross_revenue: float
    units_sold: int
    orders: int
    avg_selling_price: float
    avg_discount_pct: float
    revenue_share: float
    previous_revenue: float
    growth_pct: float | None = None


class Indicator(BaseModel):
    key: str
    label: str
    value: float | str
    display: str
    hint: str | None = None


class DistributionBucket(BaseModel):
    key: str
    label: str
    min_value: float
    max_value: float | None
    orders: int
    revenue: float
    share_pct: float


class WeekdayMetric(BaseModel):
    weekday: int
    label: str
    occurrences: int
    revenue: float
    daily_average: float
    share_pct: float


# ---------------------------------------------------------------------------
# Transactions
# ---------------------------------------------------------------------------


class TransactionIssue(BaseModel):
    code: str
    severity: Severity
    field: str
    message: str


class Transaction(BaseModel):
    row: int
    status: RecordStatus
    issue_count: int
    issues: list[TransactionIssue] = Field(default_factory=list)
    order_id: str | None
    order_date: date | None
    customer_id: str | None
    customer_segment: str | None
    region: str | None
    channel: str | None
    product_id: str | None
    product_name: str | None
    category: str | None
    quantity: int | None
    unit_price: float | None
    discount_pct: float | None
    gross_amount: float | None
    revenue: float | None


# ---------------------------------------------------------------------------
# Endpoint payloads
# ---------------------------------------------------------------------------


class OverviewResponse(BaseModel):
    period: PeriodRange
    previous_period: PeriodRange
    kpis: KpiSet
    series: SeriesResponse
    revenue_by_category: list[CategoryMetric]
    top_products: list[ProductMetric]
    recent_transactions: list[Transaction]
    indicators: list[Indicator]
    record_count: int


class SalesResponse(BaseModel):
    period: PeriodRange
    previous_period: PeriodRange
    kpis: KpiSet
    series: SeriesResponse
    categories: list[CategoryMetric]
    products: list[ProductMetric]
    distribution: list[DistributionBucket]
    weekday: list[WeekdayMetric]
    record_count: int


class ProductsTotals(BaseModel):
    revenue: float
    units_sold: int
    orders: int
    product_count: int
    average_selling_price: float


class ProductsResponse(BaseModel):
    period: PeriodRange
    previous_period: PeriodRange
    rows: list[ProductMetric]
    totals: ProductsTotals
    sort: ProductSortField
    order: SortOrder
    record_count: int


class TransactionsResponse(BaseModel):
    items: list[Transaction]
    page: int
    page_size: int
    total: int
    total_pages: int
    sort: TransactionSortField
    order: SortOrder
    period: PeriodRange
    scope_total: int


# ---------------------------------------------------------------------------
# Data quality
# ---------------------------------------------------------------------------


class QualityIssue(BaseModel):
    row: int
    order_id: str | None
    field: str
    code: str
    severity: Severity
    message: str


class QualityCheck(BaseModel):
    code: str
    label: str
    description: str
    severity: Severity
    issues_found: int
    records_affected: int


class QualityReport(BaseModel):
    total_records: int
    valid_records: int
    warning_records: int
    error_records: int
    records_with_issues: int
    issue_count: int
    error_issue_count: int
    warning_issue_count: int
    quality_score: float
    grade: str
    score_formula: str
    checks: list[QualityCheck]
    issues: list[QualityIssue]
    issues_truncated: bool
    total_issues: int
    excluded_from_analytics: int


# ---------------------------------------------------------------------------
# Insights
# ---------------------------------------------------------------------------


class InsightMetric(BaseModel):
    label: str
    value: str


class Insight(BaseModel):
    id: str
    category: str
    tone: InsightTone
    title: str
    body: str
    metrics: list[InsightMetric] = Field(default_factory=list)
    rule: str


class InsightCounts(BaseModel):
    positive: int
    negative: int
    warning: int
    neutral: int


class InsightsResponse(BaseModel):
    period: PeriodRange
    previous_period: PeriodRange
    insights: list[Insight]
    counts: InsightCounts
    record_count: int


# ---------------------------------------------------------------------------
# Import
# ---------------------------------------------------------------------------


class ColumnSpec(BaseModel):
    name: str
    type: str
    required: bool
    description: str
    example: str


class SchemaInfo(BaseModel):
    columns: list[ColumnSpec]
    max_upload_mb: int


class ImportPreview(BaseModel):
    filename: str
    size_bytes: int
    schema_valid: bool
    missing_columns: list[str]
    extra_columns: list[str]
    detected_columns: list[str]
    row_count: int
    valid_records: int
    warning_records: int
    error_records: int
    issue_count: int
    quality_score: float
    can_import: bool
    blocking_errors: list[str]
    preview_rows: list[Transaction]
    preview_issues: list[QualityIssue]
    expected_columns: list[ColumnSpec]


class ImportCommitResponse(BaseModel):
    message: str
    dataset: DatasetMeta
    imported_rows: int
    excluded_rows: int
    warning_rows: int


class DatasetActionResponse(BaseModel):
    message: str
    dataset: DatasetMeta
