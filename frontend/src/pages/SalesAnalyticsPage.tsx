import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import {
  AovLineChart,
  CategoryBarChart,
  DistributionBarChart,
  OrdersBarChart,
  ProductBarChart,
  RevenueTrendChart,
  TREND_METRICS,
  WeekdayBarChart,
  type TrendMetric,
} from '../components/charts/Charts';
import { CategoryLedger } from '../components/data/CategoryLedger';
import { FilterBar } from '../components/FilterBar';
import { KpiStrip } from '../components/KpiStrip';
import { Button } from '../components/ui/Button';
import { Delta } from '../components/ui/Delta';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/StateBlock';
import { TableShell, TABLE_CELL_CLASS, Th } from '../components/ui/Table';
import { ToggleButton } from '../components/ui/ToggleButton';
import { useFilters } from '../context/FiltersContext';
import { cn } from '../lib/cn';
import {
  formatDateRange,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  formatPercent,
  pluralize,
} from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { GranularityParam } from '../types/api';

const METRIC_OPTIONS: Array<{ value: TrendMetric; label: string; title: string }> = [
  { value: 'revenue', label: 'Revenue', title: 'Plot net revenue' },
  { value: 'orders', label: 'Orders', title: 'Plot distinct orders' },
  { value: 'aov', label: 'AOV', title: 'Plot average order value' },
];

const GRANULARITY_OPTIONS: Array<{ value: GranularityParam; label: string; title: string }> = [
  { value: 'auto', label: 'Auto', title: 'Let the API pick day, week or month from the range length' },
  { value: 'day', label: 'Day', title: 'Bucket by calendar day' },
  { value: 'week', label: 'Week', title: 'Bucket by week starting Monday' },
  { value: 'month', label: 'Month', title: 'Bucket by calendar month' },
];

const GRANULARITY_TITLE: Record<string, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly' };

export function SalesAnalyticsPage() {
  const { filters, queryKey, category, product, setCategory, setProduct, resetFilters } = useFilters();
  const navigate = useNavigate();
  const [granularity, setGranularity] = useState<GranularityParam>('auto');
  const [metric, setMetric] = useState<TrendMetric>('revenue');
  const [showCompare, setShowCompare] = useState(true);

  const query = useQuery(
    (signal) => api.getSales({ ...filters, granularity }, signal),
    [queryKey, granularity],
  );
  const data = query.data;
  const dimmed = query.isFetching && data !== null;

  const topDistribution = useMemo(() => {
    if (!data || data.distribution.length === 0) return null;
    return data.distribution.reduce((best, bucket) => (bucket.orders > best.orders ? bucket : best));
  }, [data]);

  const peakWeekday = useMemo(() => {
    if (!data || data.weekday.length === 0) return null;
    return data.weekday.reduce((best, item) => (item.daily_average > best.daily_average ? item : best));
  }, [data]);

  const openProductInTable = (productId: string) => {
    setProduct(productId);
    navigate('/products');
  };

  return (
    <>
      <PageHeader
        title="Sales Analytics"
        description="Time-series, category, product and order-value analysis for the selected period, with each bucket compared against the immediately preceding window of equal length."
        meta={
          data ? (
            <span className="text-[11.5px] tracking-[0.02em] text-ink-3">
              {formatDateRange(data.period.start, data.period.end)} · {formatNumber(data.record_count)}{' '}
              {pluralize(data.record_count, 'line item')}
            </span>
          ) : undefined
        }
      />

      <FilterBar />

      {query.isLoading ? (
        <PageSkeleton label="Loading sales analytics" />
      ) : query.error ? (
        <ErrorState
          title="Sales analytics unavailable"
          message={describeError(query.error)}
          onRetry={query.reload}
        />
      ) : data ? (
        <div
          className={cn('flex flex-col gap-3 transition-opacity duration-150', dimmed && 'opacity-60')}
          aria-busy={dimmed}
        >
          <KpiStrip kpis={data.kpis} previousDays={data.previous_period.days} />

          {data.record_count === 0 ? (
            <EmptyState
              title="No sales in this scope"
              message={`No validated transactions match ${formatDateRange(
                data.period.start,
                data.period.end,
              )} with the current filters. Widen the period or clear filters to see analytics.`}
              marker="Empty scope"
              action={
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <Panel
                index="01"
                title="Revenue trend"
                className="lg:col-span-12"
                actions={
                  <>
                    <SegmentedControl<TrendMetric>
                      label="Trend metric"
                      options={METRIC_OPTIONS}
                      value={metric}
                      onChange={setMetric}
                    />
                    <SegmentedControl<GranularityParam>
                      label="Time granularity"
                      options={GRANULARITY_OPTIONS}
                      value={granularity}
                      onChange={setGranularity}
                    />
                    <ToggleButton
                      pressed={showCompare}
                      onChange={setShowCompare}
                      title="Overlay the immediately preceding period of equal length"
                    >
                      vs prior
                    </ToggleButton>
                  </>
                }
                footer={
                  <>
                    {GRANULARITY_TITLE[data.series.granularity]} buckets · {data.series.points.length}{' '}
                    {pluralize(data.series.points.length, 'bucket')} · prior{' '}
                    {formatDateRange(data.previous_period.start, data.previous_period.end)}
                    {showCompare && !data.series.points.some((point) => point.previous_revenue !== null)
                      ? ' · no prior-period data to compare'
                      : ''}
                  </>
                }
              >
                <RevenueTrendChart
                  points={data.series.points}
                  granularity={data.series.granularity}
                  metric={metric}
                  showCompare={showCompare}
                  height={280}
                  ariaLabel={`${TREND_METRICS[metric].label} over time, ${formatDateRange(
                    data.period.start,
                    data.period.end,
                  )}`}
                />
              </Panel>

              <Panel
                index="02"
                title="Order volume"
                className="lg:col-span-6"
                footer={`Distinct orders per ${data.series.granularity} bucket.`}
              >
                <OrdersBarChart
                  points={data.series.points}
                  granularity={data.series.granularity}
                  height={204}
                />
              </Panel>

              <Panel
                index="03"
                title="Average order value"
                className="lg:col-span-6"
                footer="Net revenue divided by distinct orders in each bucket."
              >
                <AovLineChart
                  points={data.series.points}
                  granularity={data.series.granularity}
                  height={204}
                />
              </Panel>

              <Panel
                index="04"
                title="Category performance"
                className="lg:col-span-7"
                footer="Revenue by category. Select a bar or ledger row to cross-filter; select again to clear."
              >
                <CategoryBarChart
                  categories={data.categories}
                  selected={category}
                  onSelect={(value) => setCategory(value === category ? '' : value)}
                />
                <div className="mt-3 border-t border-line pt-1">
                  <CategoryLedger
                    categories={data.categories}
                    selected={category}
                    onSelect={(value) => setCategory(value === category ? '' : value)}
                  />
                </div>
              </Panel>

              <Panel
                index="05"
                title="Order value distribution"
                className="lg:col-span-5"
                footer={
                  topDistribution && topDistribution.orders > 0
                    ? `${topDistribution.label} is the most common order band: ${formatNumber(
                        topDistribution.orders,
                      )} ${pluralize(topDistribution.orders, 'order')} (${topDistribution.share_pct.toFixed(1)}% of orders, ${formatMoney(topDistribution.revenue)}).`
                    : 'Orders grouped by total net value.'
                }
              >
                <DistributionBarChart buckets={data.distribution} height={224} />
              </Panel>

              <Panel
                index="06"
                title="Sales by product"
                className="lg:col-span-7"
                footer="Top 8 products by net revenue. Select a bar to filter this view by product; select again to clear."
              >
                <ProductBarChart
                  products={data.products.slice(0, 8)}
                  selected={product}
                  onSelect={(value) => setProduct(value === product ? '' : value)}
                />
              </Panel>

              <Panel
                index="07"
                title="Weekday pattern"
                className="lg:col-span-5"
                footer={
                  peakWeekday && peakWeekday.occurrences > 0
                    ? `${peakWeekday.label} leads with ${formatMoneyExact(
                        peakWeekday.daily_average,
                      )} average revenue across ${peakWeekday.occurrences} ${pluralize(
                        peakWeekday.occurrences,
                        'occurrence',
                      )} in the period.`
                    : 'Average net revenue per calendar weekday.'
                }
              >
                <WeekdayBarChart weekdays={data.weekday} height={224} />
              </Panel>

              <Panel
                index="08"
                title="Product ranking"
                className="lg:col-span-12"
                bodyClassName="p-0"
                actions={
                  <Link
                    to="/products"
                    className="text-[12px] font-medium text-accent hover:underline"
                  >
                    Full product table →
                  </Link>
                }
                footer={`Top 10 of ${data.products.length} products sold in scope. Select a product to open it in the sortable Products table.`}
              >
                <TableShell minWidthClass="min-w-[720px]" caption="Top products by net revenue">
                  <thead>
                    <tr>
                      <Th align="right">#</Th>
                      <Th>Product</Th>
                      <Th>Category</Th>
                      <Th align="right">Revenue</Th>
                      <Th align="right">Units</Th>
                      <Th align="right">Avg price</Th>
                      <Th align="right">Growth</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.slice(0, 10).map((item) => (
                      <tr key={item.product_id} className="hover:bg-surface/40">
                        <td className={cn(TABLE_CELL_CLASS, 'text-right font-mono text-[11px] text-ink-3')}>
                          {String(item.rank).padStart(2, '0')}
                        </td>
                        <td className={TABLE_CELL_CLASS}>
                          <button
                            type="button"
                            onClick={() => openProductInTable(item.product_id)}
                            className="text-left text-[12.5px] text-ink underline-offset-2 hover:text-accent hover:underline"
                            title={`Open ${item.product_name} in Products`}
                          >
                            {item.product_name}
                          </button>
                          <span className="block font-mono text-[11px] text-ink-3">{item.product_id}</span>
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-[12px] text-ink-2')}>{item.category}</td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-ink')}>
                          {formatMoney(item.revenue)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-ink-2')}>
                          {formatNumber(item.units_sold)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-ink-2')}>
                          {formatMoneyExact(item.avg_selling_price)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-right')}>
                          <Delta pct={item.growth_pct} />
                          {item.growth_pct === null ? null : (
                            <span className="sr-only">{formatPercent(item.growth_pct, { signed: true })}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              </Panel>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
