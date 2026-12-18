/**
 * Typed mirror of the NEXUS API contracts.
 *
 * Source of truth: backend/app/models/schemas.py. Keep this file in sync with
 * backend schema changes. Dates are ISO calendar dates (YYYY-MM-DD); timestamps
 * are ISO-8601 strings.
 */

export type Severity = 'error' | 'warning';
export type RecordStatus = 'valid' | 'warning' | 'error';
export type DatasetSource = 'demo' | 'validation_sample' | 'imported';
export type Granularity = 'day' | 'week' | 'month';
export type GranularityParam = 'auto' | Granularity;
export type InsightTone = 'positive' | 'negative' | 'warning' | 'neutral';
export type SortOrder = 'asc' | 'desc';
export type ProductSortField =
  | 'rank'
  | 'revenue'
  | 'units'
  | 'name'
  | 'category'
  | 'avg_price'
  | 'growth'
  | 'discount';
export type TransactionSortField =
  | 'row'
  | 'order_id'
  | 'order_date'
  | 'customer_id'
  | 'product_name'
  | 'category'
  | 'quantity'
  | 'unit_price'
  | 'discount_pct'
  | 'revenue';
export type TransactionStatusFilter = 'all' | 'valid' | 'warning' | 'error';

// ---------------------------------------------------------------------------
// Errors & health
// ---------------------------------------------------------------------------

export interface ErrorDetail {
  code: string;
  message: string;
  details?: unknown;
}

export interface ErrorResponse {
  error: ErrorDetail;
}

export interface HealthResponse {
  status: string;
  dataset_source: string;
  row_count: number;
}

// ---------------------------------------------------------------------------
// Dataset metadata & filters
// ---------------------------------------------------------------------------

export interface ProductOption {
  product_id: string;
  product_name: string;
  category: string;
}

export interface DatasetMeta {
  source: DatasetSource;
  label: string;
  filename: string;
  row_count: number;
  valid_records: number;
  warning_records: number;
  error_records: number;
  issue_count: number;
  quality_score: number;
  imported_at: string | null;
  date_min: string | null;
  date_max: string | null;
  categories: string[];
  products: ProductOption[];
  segments: string[];
  regions: string[];
  channels: string[];
}

export interface PeriodRange {
  start: string;
  end: string;
  days: number;
}

export interface FilterParams {
  start?: string;
  end?: string;
  category?: string;
  product?: string;
  segment?: string;
  region?: string;
  channel?: string;
}

// ---------------------------------------------------------------------------
// KPIs & series
// ---------------------------------------------------------------------------

export interface KpiValue {
  value: number;
  previous: number;
  delta: number | null;
  delta_pct: number | null;
}

export interface KpiSet {
  revenue: KpiValue;
  orders: KpiValue;
  aov: KpiValue;
  units: KpiValue;
}

export interface SeriesPoint {
  period_start: string;
  label: string;
  revenue: number;
  orders: number;
  units: number;
  aov: number;
  previous_revenue: number | null;
  previous_orders: number | null;
  previous_units: number | null;
  previous_aov: number | null;
}

export interface SeriesResponse {
  granularity: Granularity;
  points: SeriesPoint[];
}

// ---------------------------------------------------------------------------
// Categories, products & indicators
// ---------------------------------------------------------------------------

export interface CategoryMetric {
  category: string;
  revenue: number;
  units_sold: number;
  orders: number;
  share_pct: number;
  previous_revenue: number;
  growth_pct: number | null;
}

export interface ProductMetric {
  rank: number;
  product_id: string;
  product_name: string;
  category: string;
  revenue: number;
  gross_revenue: number;
  units_sold: number;
  orders: number;
  avg_selling_price: number;
  avg_discount_pct: number;
  revenue_share: number;
  previous_revenue: number;
  growth_pct: number | null;
}

export interface Indicator {
  key: string;
  label: string;
  value: number | string;
  display: string;
  hint: string | null;
}

export interface DistributionBucket {
  key: string;
  label: string;
  min_value: number;
  max_value: number | null;
  orders: number;
  revenue: number;
  share_pct: number;
}

export interface WeekdayMetric {
  weekday: number;
  label: string;
  occurrences: number;
  revenue: number;
  daily_average: number;
  share_pct: number;
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export interface TransactionIssue {
  code: string;
  severity: Severity;
  field: string;
  message: string;
}

export interface Transaction {
  row: number;
  status: RecordStatus;
  issue_count: number;
  issues: TransactionIssue[];
  order_id: string | null;
  order_date: string | null;
  customer_id: string | null;
  customer_segment: string | null;
  region: string | null;
  channel: string | null;
  product_id: string | null;
  product_name: string | null;
  category: string | null;
  quantity: number | null;
  unit_price: number | null;
  discount_pct: number | null;
  gross_amount: number | null;
  revenue: number | null;
}

// ---------------------------------------------------------------------------
// Endpoint payloads
// ---------------------------------------------------------------------------

export interface OverviewResponse {
  period: PeriodRange;
  previous_period: PeriodRange;
  kpis: KpiSet;
  series: SeriesResponse;
  revenue_by_category: CategoryMetric[];
  top_products: ProductMetric[];
  recent_transactions: Transaction[];
  indicators: Indicator[];
  record_count: number;
}

export interface SalesResponse {
  period: PeriodRange;
  previous_period: PeriodRange;
  kpis: KpiSet;
  series: SeriesResponse;
  categories: CategoryMetric[];
  products: ProductMetric[];
  distribution: DistributionBucket[];
  weekday: WeekdayMetric[];
  record_count: number;
}

export interface ProductsTotals {
  revenue: number;
  units_sold: number;
  orders: number;
  product_count: number;
  average_selling_price: number;
}

export interface ProductsResponse {
  period: PeriodRange;
  previous_period: PeriodRange;
  rows: ProductMetric[];
  totals: ProductsTotals;
  sort: ProductSortField;
  order: SortOrder;
  record_count: number;
}

export interface TransactionsResponse {
  items: Transaction[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  sort: TransactionSortField;
  order: SortOrder;
  period: PeriodRange;
  scope_total: number;
}

// ---------------------------------------------------------------------------
// Data quality
// ---------------------------------------------------------------------------

export interface QualityIssue {
  row: number;
  order_id: string | null;
  field: string;
  code: string;
  severity: Severity;
  message: string;
}

export interface QualityCheck {
  code: string;
  label: string;
  description: string;
  severity: Severity;
  issues_found: number;
  records_affected: number;
}

export interface QualityReport {
  total_records: number;
  valid_records: number;
  warning_records: number;
  error_records: number;
  records_with_issues: number;
  issue_count: number;
  error_issue_count: number;
  warning_issue_count: number;
  quality_score: number;
  grade: string;
  score_formula: string;
  checks: QualityCheck[];
  issues: QualityIssue[];
  issues_truncated: boolean;
  total_issues: number;
  excluded_from_analytics: number;
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------

export interface InsightMetric {
  label: string;
  value: string;
}

export interface Insight {
  id: string;
  category: string;
  tone: InsightTone;
  title: string;
  body: string;
  metrics: InsightMetric[];
  rule: string;
}

export interface InsightCounts {
  positive: number;
  negative: number;
  warning: number;
  neutral: number;
}

export interface InsightsResponse {
  period: PeriodRange;
  previous_period: PeriodRange;
  insights: Insight[];
  counts: InsightCounts;
  record_count: number;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface ColumnSpec {
  name: string;
  type: string;
  required: boolean;
  description: string;
  example: string;
}

export interface SchemaInfo {
  columns: ColumnSpec[];
  max_upload_mb: number;
}

export interface ImportPreview {
  filename: string;
  size_bytes: number;
  schema_valid: boolean;
  missing_columns: string[];
  extra_columns: string[];
  detected_columns: string[];
  row_count: number;
  valid_records: number;
  warning_records: number;
  error_records: number;
  issue_count: number;
  quality_score: number;
  can_import: boolean;
  blocking_errors: string[];
  preview_rows: Transaction[];
  preview_issues: QualityIssue[];
  expected_columns: ColumnSpec[];
}

export interface ImportCommitResponse {
  message: string;
  dataset: DatasetMeta;
  imported_rows: number;
  excluded_rows: number;
  warning_rows: number;
}

export interface DatasetActionResponse {
  message: string;
  dataset: DatasetMeta;
}
