import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { CategoryLedger } from '../components/data/CategoryLedger';
import { FilterBar } from '../components/FilterBar';
import { KpiStrip } from '../components/KpiStrip';
import { RevenueTrendChart, TREND_METRICS, type TrendMetric } from '../components/charts/Charts';
import { Delta } from '../components/ui/Delta';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/StateBlock';
import { StatusBadge } from '../components/ui/Badge';
import { TableShell, TABLE_CELL_CLASS, Th } from '../components/ui/Table';
import { ToggleButton } from '../components/ui/ToggleButton';
import { useFilters } from '../context/FiltersContext';
import { cn } from '../lib/cn';
import { formatDate, formatDateRange, formatMoney, formatNumber, pluralize } from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { Granularity } from '../types/api';

const METRIC_OPTIONS: Array<{ value: TrendMetric; label: string; title: string }> = [
  { value: 'revenue', label: 'Revenue', title: 'Plot net revenue' },
  { value: 'orders', label: 'Orders', title: 'Plot distinct orders' },
  { value: 'aov', label: 'AOV', title: 'Plot average order value' },
];

function granularityLabel(granularity: Granularity): string {
  if (granularity === 'day') return 'Daily';
  if (granularity === 'week') return 'Weekly';
  return 'Monthly';
}

export function OverviewPage() {
  const { filters, queryKey, category, setCategory, setProduct, resetFilters } = useFilters();
  const navigate = useNavigate();
  const [metric, setMetric] = useState<TrendMetric>('revenue');
  const [showCompare, setShowCompare] = useState(true);

  const query = useQuery((signal) => api.getOverview(filters, signal), [queryKey]);
  const data = query.data;
  const dimmed = query.isFetching && data !== null;

  const openProduct = (productId: string) => {
    setProduct(productId);
    navigate('/products');
  };

  return (
    <>
      <PageHeader
        title="Overview"
        description="Executive read of revenue, mix and momentum for the selected period. Every figure is aggregated by the API from validated line items."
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
        <PageSkeleton label="Loading overview" />
      ) : query.error ? (
          <ErrorState
            title="Overview unavailable"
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
                )} with the current filters. Widen the period or clear the category and product filters.`}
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
                  title="Revenue over time"
                  className="lg:col-span-8"
                  actions={
                    <>
                      <SegmentedControl<TrendMetric>
                        label="Trend metric"
                        options={METRIC_OPTIONS}
                        value={metric}
                        onChange={setMetric}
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
                      {granularityLabel(data.series.granularity)} buckets ·{' '}
                      {data.series.points.length} {pluralize(data.series.points.length, 'point')} · prior{' '}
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
                    height={276}
                    ariaLabel={`${TREND_METRICS[metric].label} over time from ${formatDateRange(
                      data.period.start,
                      data.period.end,
                    )}`}
                  />
                </Panel>

                <Panel
                  index="02"
                  title="Performance indicators"
                  className="lg:col-span-4"
                  footer="Scope-level operating indicators for the selected period and filters."
                >
                  <dl className="flex flex-col">
                    {data.indicators.map((indicator, index) => (
                      <div
                        key={indicator.key}
                        className={cn('flex flex-col gap-1 py-2.5', index > 0 && 'border-t border-line')}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-[12.5px] text-ink-2">{indicator.label}</dt>
                          <dd className="data-num text-[13px] text-ink">{indicator.display}</dd>
                        </div>
                        {indicator.hint ? (
                          <p className="text-[11px] leading-relaxed text-ink-3">{indicator.hint}</p>
                        ) : null}
                      </div>
                    ))}
                  </dl>
                </Panel>

                <Panel
                  index="03"
                  title="Revenue by category"
                  className="lg:col-span-7"
                  footer="Select a category to cross-filter every filtered view. Select it again to clear."
                >
                  <CategoryLedger
                    categories={data.revenue_by_category}
                    selected={category}
                    onSelect={(value) => setCategory(value === category ? '' : value)}
                  />
                </Panel>

                <Panel
                  index="04"
                  title="Top products"
                  className="lg:col-span-5"
                  footer="Ranked by net revenue. Select a product to open it in the Products view."
                >
                  {data.top_products.length === 0 ? (
                    <p className="font-mono text-[11px] text-ink-3">No product revenue in this scope.</p>
                  ) : (
                    <div>
                      <div className="hidden grid-cols-[18px_minmax(0,1fr)_auto_104px] gap-3 border-b border-line pb-2 sm:grid">
                        <span className="ui-label text-ink-3">#</span>
                        <span className="ui-label text-ink-3">Product</span>
                        <span className="ui-label text-right text-ink-3">Revenue</span>
                        <span className="ui-label text-right text-ink-3">Growth</span>
                      </div>
                      <ul>
                        {data.top_products.map((product) => (
                          <li key={product.product_id} className="border-b border-line last:border-b-0">
                            <button
                              type="button"
                              onClick={() => openProduct(product.product_id)}
                              title={`Open ${product.product_name} in Products`}
                              className="grid w-full grid-cols-[18px_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 rounded-xl py-2.5 text-left transition-colors hover:bg-surface/50 sm:grid-cols-[18px_minmax(0,1fr)_auto_104px]"
                            >
                              <span className="text-[11px] text-ink-3 tabular-nums">
                                {String(product.rank).padStart(2, '0')}
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-[12.5px] text-ink">
                                  {product.product_name}
                                </span>
                                <span className="block text-[11px] text-ink-3">
                                  {product.category} · {formatNumber(product.units_sold)} units
                                </span>
                              </span>
                              <span className="data-num text-right text-[12.5px] text-ink">
                                {formatMoney(product.revenue)}
                              </span>
                              <span className="col-start-2 text-left sm:col-start-auto sm:text-right">
                                <Delta pct={product.growth_pct} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Panel>

                <Panel
                  index="05"
                  title="Recent transactions"
                  className="lg:col-span-12"
                  bodyClassName="p-0"
                  actions={
                    <Link
                      to="/explorer"
                      className="text-[12px] font-medium text-accent hover:underline"
                    >
                      Open in Data Explorer →
                    </Link>
                  }
                  footer="Latest eight validated line items in the selected scope, newest first."
                >
                  <TableShell minWidthClass="min-w-[620px]" caption="Recent transactions">
                    <thead>
                      <tr>
                        <Th>Date</Th>
                        <Th>Order</Th>
                        <Th>Product</Th>
                        <Th align="right">Revenue</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_transactions.map((transaction) => (
                        <tr key={`${transaction.row}-${transaction.order_id}`} className="hover:bg-surface/40">
                          <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11.5px] whitespace-nowrap text-ink-2')}>
                            {formatDate(transaction.order_date, 'medium')}
                          </td>
                          <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11.5px] text-ink-2')}>
                            {transaction.order_id ?? '—'}
                          </td>
                          <td className={TABLE_CELL_CLASS}>
                            <span className="block text-[12.5px] text-ink">{transaction.product_name ?? '—'}</span>
                            <span className="block text-[11px] text-ink-3">
                              {transaction.category ?? '—'}
                            </span>
                          </td>
                          <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-ink')}>
                            {formatMoney(transaction.revenue, 2)}
                          </td>
                          <td className={TABLE_CELL_CLASS}>
                            <StatusBadge status={transaction.status} />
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
