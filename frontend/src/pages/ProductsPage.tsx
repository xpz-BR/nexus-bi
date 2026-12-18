import { useState } from 'react';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { FilterBar } from '../components/FilterBar';
import { Button } from '../components/ui/Button';
import { SelectField } from '../components/ui/Controls';
import { Delta } from '../components/ui/Delta';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/StateBlock';
import { nextSort, SortableTH, TABLE_CELL_CLASS, TableShell } from '../components/ui/Table';
import { useFilters } from '../context/FiltersContext';
import { cn } from '../lib/cn';
import {
  formatDateRange,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  pluralize,
} from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { ProductSortField, SortOrder } from '../types/api';

const PRODUCT_DEFAULTS: Record<ProductSortField, SortOrder> = {
  rank: 'asc',
  revenue: 'desc',
  units: 'desc',
  name: 'asc',
  category: 'asc',
  avg_price: 'desc',
  growth: 'desc',
  discount: 'desc',
};

const SORT_LABELS: Array<{ field: ProductSortField; label: string; title?: string }> = [
  { field: 'rank', label: 'Rank', title: 'Rank by net revenue' },
  { field: 'name', label: 'Product' },
  { field: 'category', label: 'Category' },
  { field: 'revenue', label: 'Revenue', title: 'Net revenue' },
  { field: 'units', label: 'Units', title: 'Units sold' },
  { field: 'avg_price', label: 'Avg price', title: 'Average net selling price per unit' },
  { field: 'discount', label: 'Discount', title: 'Average discount on gross revenue' },
  { field: 'growth', label: 'Growth', title: 'Net revenue growth versus previous period' },
];

export function ProductsPage() {
  const { filters, queryKey, product, setProduct, resetFilters } = useFilters();
  const [sort, setSort] = useState<ProductSortField>('revenue');
  const [order, setOrder] = useState<SortOrder>('desc');

  const query = useQuery(
    (signal) => api.getProducts({ ...filters, sort, order }, signal),
    [queryKey, sort, order],
  );
  const data = query.data;
  const dimmed = query.isFetching && data !== null;

  const activeSort = data?.sort ?? sort;
  const activeOrder = data?.order ?? order;

  const handleSort = (field: ProductSortField) => {
    const next = nextSort(field, sort, order, PRODUCT_DEFAULTS);
    setSort(next.sort);
    setOrder(next.order);
  };

  const handleMobileSort = (field: ProductSortField) => {
    setSort(field);
    setOrder(PRODUCT_DEFAULTS[field]);
  };

  const toggleProduct = (productId: string) => {
    setProduct(product === productId ? '' : productId);
  };

  return (
    <>
      <PageHeader
        title="Products"
        description="Every product sold in the selected period, sortable by any column. Revenue is net of discounts; growth compares against the immediately preceding period of equal length."
        meta={
          data ? (
            <span className="text-[11.5px] tracking-[0.02em] text-ink-3">
              {formatDateRange(data.period.start, data.period.end)} · {data.totals.product_count}{' '}
              {pluralize(data.totals.product_count, 'product')}
            </span>
          ) : undefined
        }
      />

      <FilterBar />

      {query.isLoading ? (
        <TableSkeleton rows={8} />
      ) : query.error ? (
        <ErrorState title="Products unavailable" message={describeError(query.error)} onRetry={query.reload} />
      ) : data ? (
        <div
          className={cn('transition-opacity duration-150', dimmed && 'opacity-60')}
          aria-busy={dimmed}
        >
          {data.rows.length === 0 ? (
            <EmptyState
              title="No product sales in this scope"
              message={`No product revenue was recorded between ${formatDateRange(
                data.period.start,
                data.period.end,
              )} under the current filters. Widen the period or clear filters.`}
              marker="Empty scope"
              action={
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <Panel
              index="01"
              title="Product performance"
              bodyClassName="p-0"
              actions={
                <span className="text-[11px] tracking-[0.04em] text-ink-3">
                  Sorted by {SORT_LABELS.find((item) => item.field === activeSort)?.label.toLowerCase()} ·{' '}
                  {activeOrder === 'asc' ? 'ascending' : 'descending'}
                </span>
              }
              footer="Select a product name to filter the workspace by that product; select it again to clear. Growth of products with no prior-period sales reads 'No prior baseline' and sorts last."
            >
              {/* Mobile sort controls (table headers are hidden on small screens) */}
              <div className="flex flex-wrap items-end gap-2 border-b border-line px-4 py-3 md:hidden">
                <SelectField
                  label="Sort by"
                  value={sort}
                  onChange={(event) => handleMobileSort(event.target.value as ProductSortField)}
                  className="w-[150px]"
                >
                  {SORT_LABELS.map((column) => (
                    <option key={column.field} value={column.field}>
                      {column.label}
                    </option>
                  ))}
                </SelectField>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-[30px]"
                  onClick={() => setOrder(order === 'asc' ? 'desc' : 'asc')}
                  aria-label={`Toggle sort direction, currently ${order === 'asc' ? 'ascending' : 'descending'}`}
                >
                  {order === 'asc' ? '↑ Asc' : '↓ Desc'}
                </Button>
              </div>

              {/* Desktop / tablet table */}
              <div className="hidden md:block">
                <TableShell
                  minWidthClass="min-w-[600px] xl:min-w-[880px]"
                  caption="Product performance, sortable"
                >
                  <thead>
                    <tr>
                      {SORT_LABELS.map((column) => (
                        <SortableTH<ProductSortField>
                          key={column.field}
                          field={column.field}
                          label={column.label}
                          title={column.title}
                          sort={activeSort}
                          order={activeOrder}
                          onSort={handleSort}
                          align={column.field === 'name' || column.field === 'category' ? 'left' : 'right'}
                          className={
                            column.field === 'units' ||
                            column.field === 'avg_price' ||
                            column.field === 'discount'
                              ? 'hidden xl:table-cell'
                              : undefined
                          }
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.product_id} className="hover:bg-surface/40">
                        <td className={cn(TABLE_CELL_CLASS, 'text-right font-mono text-[11px] text-ink-3')}>
                          {String(row.rank).padStart(2, '0')}
                        </td>
                        <td className={TABLE_CELL_CLASS}>
                          <button
                            type="button"
                            onClick={() => toggleProduct(row.product_id)}
                            title={`${product === row.product_id ? 'Clear' : 'Filter by'} ${row.product_name}`}
                            aria-pressed={product === row.product_id}
                            className={cn(
                              'text-left text-[12.5px] underline-offset-2 hover:text-accent hover:underline',
                              product === row.product_id ? 'text-accent' : 'text-ink',
                            )}
                          >
                            {row.product_name}
                          </button>
                          <span className="block font-mono text-[11px] text-ink-3">{row.product_id}</span>
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-[12px] text-ink-2')}>{row.category}</td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-ink')}>
                          {formatMoney(row.revenue)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num hidden text-right text-ink-2 xl:table-cell')}>
                          {formatNumber(row.units_sold)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num hidden text-right text-ink-2 xl:table-cell')}>
                          {formatMoneyExact(row.avg_selling_price)}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'data-num hidden text-right text-ink-2 xl:table-cell')}>
                          {row.avg_discount_pct.toFixed(1)}%
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-right')}>
                          <Delta pct={row.growth_pct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-surface/40">
                      <td
                        colSpan={3}
                        className="border-t border-line-strong px-3 py-2.5 text-[11px] font-semibold text-ink-3"
                      >
                        Totals · {data.totals.product_count} {pluralize(data.totals.product_count, 'product')}
                      </td>
                      <td className="data-num border-t border-line-strong px-3 py-2.5 text-right text-[12.5px] text-ink">
                        {formatMoney(data.totals.revenue)}
                      </td>
                      <td className="data-num hidden border-t border-line-strong px-3 py-2.5 text-right text-[12.5px] text-ink-2 xl:table-cell">
                        {formatNumber(data.totals.units_sold)}
                      </td>
                      <td className="data-num hidden border-t border-line-strong px-3 py-2.5 text-right text-[12.5px] text-ink-2 xl:table-cell">
                        {formatMoneyExact(data.totals.average_selling_price)}
                      </td>
                      <td className="hidden border-t border-line-strong px-3 py-2.5 text-right font-mono text-[11px] text-ink-3 xl:table-cell">
                        —
                      </td>
                      <td className="border-t border-line-strong px-3 py-2.5 text-right font-mono text-[11px] text-ink-3">
                        —
                      </td>
                    </tr>
                  </tfoot>
                </TableShell>
              </div>

              {/* Mobile cards */}
              <ul className="flex flex-col md:hidden">
                {data.rows.map((row) => (
                  <li key={row.product_id} className="border-b border-line px-4 py-3 last:border-b-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="text-[11px] text-ink-3">
                          {String(row.rank).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleProduct(row.product_id)}
                          aria-pressed={product === row.product_id}
                          className={cn(
                            'truncate text-left text-[13px] underline-offset-2 hover:text-accent hover:underline',
                            product === row.product_id ? 'text-accent' : 'text-ink',
                          )}
                        >
                          {row.product_name}
                        </button>
                      </div>
                      <span className="data-num shrink-0 text-[13px] text-ink">{formatMoney(row.revenue)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="text-[11.5px] text-ink-3">
                        {row.category} · {row.product_id}
                      </span>
                      <Delta pct={row.growth_pct} />
                    </div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-line/70 pt-2 text-[11.5px]">
                      <div>
                        <dt className="text-ink-3">Units</dt>
                        <dd className="text-ink-2 tabular-nums">{formatNumber(row.units_sold)}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-3">Avg price</dt>
                        <dd className="text-ink-2 tabular-nums">{formatMoneyExact(row.avg_selling_price)}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-3">Discount</dt>
                        <dd className="text-ink-2 tabular-nums">{row.avg_discount_pct.toFixed(1)}%</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>

              {/* Totals strip for mobile */}
              <dl className="grid grid-cols-2 gap-px border-t border-line-strong bg-line md:hidden">
                <div className="bg-raised px-4 py-2.5">
                  <dt className="ui-label text-ink-3">Total revenue</dt>
                  <dd className="data-num mt-1 text-[13px] text-ink">{formatMoney(data.totals.revenue)}</dd>
                </div>
                <div className="bg-raised px-4 py-2.5">
                  <dt className="ui-label text-ink-3">Total units</dt>
                  <dd className="data-num mt-1 text-[13px] text-ink">{formatNumber(data.totals.units_sold)}</dd>
                </div>
              </dl>
            </Panel>
          )}
        </div>
      ) : null}
    </>
  );
}
