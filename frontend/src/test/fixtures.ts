import type {
  DatasetActionResponse,
  DatasetMeta,
  ImportCommitResponse,
  ImportPreview,
  InsightsResponse,
  OverviewResponse,
  ProductMetric,
  ProductsResponse,
  QualityReport,
  SchemaInfo,
  Transaction,
  TransactionsResponse,
} from '../types/api';

export const demoMeta: DatasetMeta = {
  source: 'demo',
  label: 'FY 2025 demo sales',
  filename: 'sales.csv',
  row_count: 2366,
  valid_records: 2366,
  warning_records: 0,
  error_records: 0,
  issue_count: 0,
  quality_score: 100,
  imported_at: null,
  date_min: '2025-01-01',
  date_max: '2025-12-31',
  categories: ['Accessories', 'Audio', 'Computers', 'Displays', 'Home Office', 'Software'],
  products: [
    { product_id: 'P-1001', product_name: 'Slate 16 Creator', category: 'Computers' },
    { product_id: 'P-1002', product_name: 'Slate 14 Laptop', category: 'Computers' },
    { product_id: 'P-2001', product_name: 'Earbuds Pro', category: 'Audio' },
    { product_id: 'P-3001', product_name: 'Standing Desk Flex', category: 'Home Office' },
  ],
  segments: ['Consumer', 'Enterprise', 'Mid-Market', 'SMB'],
  regions: ['Asia-Pacific', 'Europe', 'Latin America', 'North America'],
  channels: ['Direct Sales', 'Marketplace', 'Online Store', 'Retail Partners'],
};

export const sampleMeta: DatasetMeta = {
  ...demoMeta,
  source: 'validation_sample',
  label: 'Validation sample (deliberate defects)',
  filename: 'sales_problematic.csv',
  row_count: 155,
  valid_records: 115,
  warning_records: 5,
  error_records: 35,
  issue_count: 40,
  quality_score: 75.8,
  date_min: '2025-01-01',
  date_max: '2025-01-29',
};

export const importedMeta: DatasetMeta = {
  ...demoMeta,
  source: 'imported',
  label: 'sales_problematic.csv',
  filename: 'sales_problematic.csv',
  row_count: 155,
  valid_records: 115,
  warning_records: 5,
  error_records: 35,
  issue_count: 40,
  quality_score: 75.8,
  imported_at: '2026-12-17T10:00:00+00:00',
  date_min: '2025-01-01',
  date_max: '2025-01-29',
};

export const period = { start: '2025-10-03', end: '2025-12-31', days: 90 };
export const previousPeriod = { start: '2025-07-05', end: '2025-10-02', days: 90 };

export const sampleTransaction: Transaction = {
  row: 12,
  status: 'valid',
  issue_count: 0,
  issues: [],
  order_id: 'ORD-1001',
  order_date: '2025-12-30',
  customer_id: 'CUST-001',
  customer_segment: 'Enterprise',
  region: 'Europe',
  channel: 'Direct Sales',
  product_id: 'P-1001',
  product_name: 'Slate 16 Creator',
  category: 'Computers',
  quantity: 2,
  unit_price: 1250,
  discount_pct: 5,
  gross_amount: 2500,
  revenue: 2375,
};

export const warningTransaction: Transaction = {
  ...sampleTransaction,
  row: 14,
  status: 'warning',
  issue_count: 1,
  issues: [
    {
      code: 'inconsistent_category',
      severity: 'warning',
      field: 'category',
      message: 'Category does not match the product catalogue entry.',
    },
  ],
  order_id: 'ORD-1002',
  product_id: 'P-2001',
  product_name: 'Earbuds Pro',
  category: 'Accessories',
  quantity: 3,
  unit_price: 149,
  discount_pct: 0,
  gross_amount: 447,
  revenue: 447,
};

export function makeProduct(overrides: Partial<ProductMetric> = {}): ProductMetric {
  return {
    rank: 1,
    product_id: 'P-1001',
    product_name: 'Slate 16 Creator',
    category: 'Computers',
    revenue: 100000,
    gross_revenue: 105000,
    units_sold: 80,
    orders: 80,
    avg_selling_price: 1250,
    avg_discount_pct: 4.8,
    revenue_share: 0.246,
    previous_revenue: 80000,
    growth_pct: 25,
    ...overrides,
  };
}

export const productRows: ProductMetric[] = [
  makeProduct(),
  makeProduct({
    rank: 2,
    product_id: 'P-2001',
    product_name: 'Earbuds Pro',
    category: 'Audio',
    revenue: 50000,
    gross_revenue: 50000,
    units_sold: 200,
    orders: 180,
    avg_selling_price: 149,
    avg_discount_pct: 0,
    revenue_share: 0.123,
    previous_revenue: 0,
    growth_pct: null,
  }),
  makeProduct({
    rank: 3,
    product_id: 'P-1002',
    product_name: 'Slate 14 Laptop',
    category: 'Computers',
    revenue: 40000,
    gross_revenue: 42000,
    units_sold: 50,
    orders: 48,
    avg_selling_price: 800,
    avg_discount_pct: 3.2,
    revenue_share: 0.098,
    previous_revenue: 50000,
    growth_pct: -20,
  }),
];

export const overviewFixture: OverviewResponse = {
  period,
  previous_period: previousPeriod,
  kpis: {
    revenue: { value: 406295.93, previous: 333977.13, delta: 72318.8, delta_pct: 21.7 },
    orders: { value: 471, previous: 368, delta: 103, delta_pct: 28 },
    aov: { value: 862.62, previous: 907.55, delta: -44.93, delta_pct: -5 },
    units: { value: 1380, previous: 1100, delta: 280, delta_pct: 25.5 },
  },
  series: {
    granularity: 'week',
    points: [
      {
        period_start: '2025-10-03',
        label: 'Oct 3',
        revenue: 20000,
        orders: 23,
        units: 70,
        aov: 869.57,
        previous_revenue: 15000,
        previous_orders: 18,
        previous_units: 60,
        previous_aov: 833.33,
      },
      {
        period_start: '2025-10-10',
        label: 'Oct 10',
        revenue: 25000,
        orders: 29,
        units: 82,
        aov: 862.07,
        previous_revenue: 18000,
        previous_orders: 20,
        previous_units: 66,
        previous_aov: 900,
      },
    ],
  },
  revenue_by_category: [
    {
      category: 'Computers',
      revenue: 174000,
      units_sold: 300,
      orders: 200,
      share_pct: 42.9,
      previous_revenue: 130000,
      growth_pct: 33.8,
    },
    {
      category: 'Audio',
      revenue: 80000,
      units_sold: 400,
      orders: 150,
      share_pct: 19.7,
      previous_revenue: 90000,
      growth_pct: -11.1,
    },
  ],
  top_products: [makeProduct()],
  recent_transactions: [sampleTransaction],
  indicators: [
    { key: 'avg_discount', label: 'Average discount', value: 5.2, display: '5.2%', hint: 'Weighted by gross revenue' },
  ],
  record_count: 1380,
};

export const salesFixture = {
  period,
  previous_period: previousPeriod,
  kpis: overviewFixture.kpis,
  series: overviewFixture.series,
  categories: overviewFixture.revenue_by_category,
  products: productRows,
  distribution: [
    { key: 'under_250', label: 'Under $250', min_value: 0, max_value: 250, orders: 120, revenue: 30000, share_pct: 25.5 },
    { key: '250_1000', label: '$250 – $1,000', min_value: 250, max_value: 1000, orders: 180, revenue: 90000, share_pct: 38.2 },
  ],
  weekday: [
    { weekday: 2, label: 'Tue', occurrences: 13, revenue: 80000, daily_average: 6153.85, share_pct: 19.7 },
    { weekday: 3, label: 'Wed', occurrences: 13, revenue: 60000, daily_average: 4615.38, share_pct: 14.8 },
  ],
  record_count: 1380,
};

export const productsFixture: ProductsResponse = {
  period,
  previous_period: previousPeriod,
  rows: productRows,
  totals: { revenue: 190000, units_sold: 330, orders: 308, product_count: 3, average_selling_price: 575.76 },
  sort: 'revenue',
  order: 'desc',
  record_count: 1380,
};

function makeTx(row: number): Transaction {
  return { ...sampleTransaction, row, order_id: `ORD-${1000 + row}` };
}

export const transactionsFixture: TransactionsResponse = {
  items: [sampleTransaction, warningTransaction, makeTx(15)],
  page: 1,
  page_size: 25,
  total: 60,
  total_pages: 3,
  sort: 'order_date',
  order: 'desc',
  period,
  scope_total: 78,
};

export const demoQualityFixture: QualityReport = {
  total_records: 2366,
  valid_records: 2366,
  warning_records: 0,
  error_records: 0,
  records_with_issues: 0,
  issue_count: 0,
  error_issue_count: 0,
  warning_issue_count: 0,
  quality_score: 100,
  grade: 'Excellent',
  score_formula: 'Score = 100 × (valid + 0.5 × warning) / total.',
  checks: [
    {
      code: 'missing_value',
      label: 'Missing required value',
      description: 'A required field is blank.',
      severity: 'error',
      issues_found: 0,
      records_affected: 0,
    },
    {
      code: 'duplicate_record',
      label: 'Duplicate record',
      description: 'The row repeats an existing order line.',
      severity: 'error',
      issues_found: 0,
      records_affected: 0,
    },
  ],
  issues: [],
  issues_truncated: false,
  total_issues: 0,
  excluded_from_analytics: 0,
};

export const sampleQualityFixture: QualityReport = {
  total_records: 155,
  valid_records: 115,
  warning_records: 5,
  error_records: 35,
  records_with_issues: 40,
  issue_count: 40,
  error_issue_count: 35,
  warning_issue_count: 5,
  quality_score: 75.8,
  grade: 'Fair',
  score_formula: 'Score = 100 × (valid + 0.5 × warning) / total.',
  checks: [
    {
      code: 'missing_value',
      label: 'Missing required value',
      description: 'A required field is blank.',
      severity: 'error',
      issues_found: 12,
      records_affected: 12,
    },
    {
      code: 'inconsistent_category',
      label: 'Inconsistent category',
      description: 'Category does not match the product catalogue.',
      severity: 'warning',
      issues_found: 5,
      records_affected: 5,
    },
  ],
  issues: [
    {
      row: 3,
      order_id: 'ORD-1003',
      field: 'unit_price',
      code: 'missing_value',
      severity: 'error',
      message: 'Required value is missing.',
    },
    {
      row: 5,
      order_id: 'ORD-1005',
      field: 'category',
      code: 'inconsistent_category',
      severity: 'warning',
      message: 'Category does not match the product catalogue entry.',
    },
  ],
  issues_truncated: false,
  total_issues: 40,
  excluded_from_analytics: 35,
};

export const insightsFixture: InsightsResponse = {
  period,
  previous_period: previousPeriod,
  insights: [
    {
      id: 'revenue_trend',
      category: 'Revenue',
      tone: 'positive',
      title: 'Net revenue grew 21.7% versus the prior period',
      body: 'Net revenue reached $406,296, up from $333,977 in the preceding 90 days.',
      metrics: [
        { label: 'Net revenue', value: '$406,296' },
        { label: 'Prior period', value: '$333,977' },
      ],
      rule: 'Emit positive when revenue delta_pct ≥ +10% and current revenue > 0.',
    },
    {
      id: 'product_decline',
      category: 'Products',
      tone: 'negative',
      title: 'Soundbar Mini declined 53.3%',
      body: 'Revenue fell from $28,000 to $13,076 while the overall scope grew.',
      metrics: [{ label: 'Growth', value: '-53.3%' }],
      rule: 'Emit negative when a product with ≥ $5,000 prior revenue declines by more than 20%.',
    },
  ],
  counts: { positive: 1, negative: 1, warning: 0, neutral: 0 },
  record_count: 1380,
};

export const schemaFixture: SchemaInfo = {
  columns: [
    {
      name: 'order_id',
      type: 'string',
      required: true,
      description: 'Unique order identifier.',
      example: 'ORD-2025-0001',
    },
    {
      name: 'order_date',
      type: 'date',
      required: true,
      description: 'ISO date (YYYY-MM-DD).',
      example: '2025-01-15',
    },
    {
      name: 'discount_pct',
      type: 'float',
      required: false,
      description: 'Discount percentage, 0–100.',
      example: '5.0',
    },
  ],
  max_upload_mb: 5,
};

export const previewFixture: ImportPreview = {
  filename: 'sales_problematic.csv',
  size_bytes: 17458,
  schema_valid: true,
  missing_columns: [],
  extra_columns: [],
  detected_columns: ['order_id', 'order_date', 'discount_pct'],
  row_count: 155,
  valid_records: 115,
  warning_records: 5,
  error_records: 35,
  issue_count: 40,
  quality_score: 75.8,
  can_import: true,
  blocking_errors: [],
  preview_rows: [
    { ...sampleTransaction, row: 1 },
    {
      ...sampleTransaction,
      row: 2,
      status: 'error',
      issue_count: 1,
      issues: [
        {
          code: 'missing_value',
          severity: 'error',
          field: 'unit_price',
          message: 'Required value is missing.',
        },
      ],
      unit_price: null,
      revenue: null,
      gross_amount: null,
    },
  ],
  preview_issues: [
    {
      row: 2,
      order_id: 'ORD-1001',
      field: 'unit_price',
      code: 'missing_value',
      severity: 'error',
      message: 'Required value is missing.',
    },
  ],
  expected_columns: schemaFixture.columns,
};

export const blockedPreviewFixture: ImportPreview = {
  ...previewFixture,
  filename: 'missing_columns.csv',
  schema_valid: false,
  can_import: false,
  missing_columns: ['order_date', 'unit_price'],
  row_count: 10,
  valid_records: 0,
  warning_records: 0,
  error_records: 10,
  issue_count: 0,
  quality_score: 0,
  blocking_errors: ['Missing required columns: order_date, unit_price.'],
  preview_rows: [],
  preview_issues: [],
};

export const commitFixture: ImportCommitResponse = {
  message: 'Imported 120 eligible records from sales_problematic.csv; 35 error rows were excluded.',
  dataset: importedMeta,
  imported_rows: 120,
  excluded_rows: 35,
  warning_rows: 5,
};

export const sampleActionFixture: DatasetActionResponse = {
  message: 'Validation sample loaded: 155 rows, 35 errors excluded.',
  dataset: sampleMeta,
};

export const demoActionFixture: DatasetActionResponse = {
  message: 'Demo dataset restored.',
  dataset: demoMeta,
};
