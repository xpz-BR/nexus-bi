import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { FilterBar } from '../components/FilterBar';
import { Badge, SeverityBadge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { SelectField, TextField } from '../components/ui/Controls';
import { PageHeader } from '../components/ui/PageHeader';
import { Pagination } from '../components/ui/Pagination';
import { Panel } from '../components/ui/Panel';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/StateBlock';
import { nextSort, SortableTH, TABLE_CELL_CLASS, TableShell, Th } from '../components/ui/Table';
import { useFilters } from '../context/FiltersContext';
import { cn } from '../lib/cn';
import {
  formatDate,
  formatDateRange,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  pluralize,
} from '../lib/format';
import { useDebouncedValue, useQuery } from '../lib/hooks';
import type {
  RecordStatus,
  SortOrder,
  Transaction,
  TransactionSortField,
  TransactionStatusFilter,
} from '../types/api';

const TX_DEFAULTS: Record<TransactionSortField, SortOrder> = {
  row: 'asc',
  order_id: 'asc',
  order_date: 'desc',
  customer_id: 'asc',
  product_name: 'asc',
  category: 'asc',
  quantity: 'desc',
  unit_price: 'desc',
  discount_pct: 'desc',
  revenue: 'desc',
};

const STATUS_OPTIONS: Array<{ value: TransactionStatusFilter; label: string; title: string }> = [
  { value: 'all', label: 'All', title: 'All dated records in scope' },
  { value: 'valid', label: 'Valid', title: 'Records with no issues' },
  { value: 'warning', label: 'Warning', title: 'Records with warnings only (included in analytics)' },
  { value: 'error', label: 'Error', title: 'Records with blocking errors (excluded from analytics)' },
];

function statusLabel(status: RecordStatus): string {
  return status === 'valid' ? 'valid' : status === 'warning' ? 'warning' : 'error';
}

function TransactionDetails({ transaction }: { transaction: Transaction }) {
  const facts: Array<[string, string]> = [
    ['Segment', transaction.customer_segment ?? '—'],
    ['Region', transaction.region ?? '—'],
    ['Channel', transaction.channel ?? '—'],
    ['Product ID', transaction.product_id ?? '—'],
    ['Gross amount', formatMoneyExact(transaction.gross_amount)],
    ['Revenue', formatMoneyExact(transaction.revenue)],
    ['Unit price', formatMoneyExact(transaction.unit_price)],
    ['Discount', transaction.discount_pct !== null ? `${transaction.discount_pct.toFixed(1)}%` : '—'],
  ];
  return (
    <div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="ui-label text-ink-3">{label}</dt>
            <dd className="data-num mt-0.5 truncate text-[11px] text-ink-2" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {transaction.issues.length > 0 ? (
        <div className="mt-3 border-t border-line pt-2.5">
          <p className="ui-label text-ink-3">
            Validation issues ({transaction.issue_count})
          </p>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {transaction.issues.map((issue, index) => (
              <li
                key={`${issue.code}-${issue.field}-${index}`}
                className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px]"
              >
                <SeverityBadge severity={issue.severity} />
                <span className="text-[11px] text-ink-3">
                  {issue.code} · {issue.field}
                </span>
                <span className="text-ink-2">{issue.message}</span>
              </li>
            ))}
          </ul>
          {transaction.status === 'error' ? (
            <p className="mt-2 text-[11px] text-ink-3">
              This row has blocking errors and is excluded from every analytical total.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-2.5 text-[11px] text-ink-3">No validation issues on this row.</p>
      )}
    </div>
  );
}

export function ExplorerPage() {
  const { meta, filters, queryKey, hasActiveFilters, resetFilters } = useFilters();

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<TransactionStatusFilter>('all');
  const [segment, setSegment] = useState('');
  const [region, setRegion] = useState('');
  const [channel, setChannel] = useState('');
  const [sort, setSort] = useState<TransactionSortField>('order_date');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());

  const query = useQuery(
    (signal) =>
      api.getTransactions(
        {
          ...filters,
          search,
          status,
          segment,
          region,
          channel,
          sort,
          order,
          page,
          page_size: pageSize,
        },
        signal,
      ),
    [queryKey, search, status, segment, region, channel, sort, order, page, pageSize],
  );
  const data = query.data;
  const dimmed = query.isFetching && data !== null;

  const hasLocalFilters = Boolean(searchInput.trim() || status !== 'all' || segment || region || channel);
  const searching = searchInput.trim() !== search;

  useEffect(() => {
    setPage(1);
  }, [search, status, segment, region, channel, sort, order, pageSize, queryKey]);

  useEffect(() => {
    setExpanded(new Set());
  }, [search, status, segment, region, channel, sort, order, page, pageSize, queryKey]);

  const pageRef = useRef(page);
  pageRef.current = page;

  useEffect(() => {
    // Clamp to an API-returned page only once the response has settled. While a
    // refetch is in flight `data` still describes the previous page.
    if (data && !query.isFetching && data.page !== pageRef.current) setPage(data.page);
  }, [data, query.isFetching]);

  const toggleExpanded = (row: number) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(row)) next.delete(row);
      else next.add(row);
      return next;
    });
  };

  const resetLocalFilters = () => {
    setSearchInput('');
    setStatus('all');
    setSegment('');
    setRegion('');
    setChannel('');
    setPage(1);
  };

  const handleSort = (field: TransactionSortField) => {
    const next = nextSort(field, sort, order, TX_DEFAULTS);
    setSort(next.sort);
    setOrder(next.order);
  };

  const pageWindow = useMemo(() => {
    if (!data) return '';
    if (data.total === 0) return '';
    return `${formatNumber((data.page - 1) * data.page_size + 1)}–${formatNumber(
      Math.min(data.page * data.page_size, data.total),
    )} of ${formatNumber(data.total)}`;
  }, [data]);

  return (
    <>
      <PageHeader
        title="Data Explorer"
        description="Line-item ledger for the selected period. Search, filter by record status or customer dimensions, sort any column and expand a row for its validation trail."
        meta={
          data ? (
            <span className="text-[11.5px] tracking-[0.02em] text-ink-3">
              {formatDateRange(data.period.start, data.period.end)} · {formatNumber(data.scope_total)} dated{' '}
              {pluralize(data.scope_total, 'record')}
            </span>
          ) : undefined
        }
      />

      <FilterBar />

      <Panel
        index="01"
        title="Transactions"
        bodyClassName="p-0"
        actions={
          data ? (
            <span className="text-[11px] tracking-[0.04em] text-ink-3">
              {searching ? 'Searching…' : pageWindow ? `${pageWindow} ${pluralize(data.total, 'record')}` : 'No records'}
            </span>
          ) : null
        }
        footer="Rows with invalid or missing dates cannot be placed on the timeline; they appear only in Data Quality. Row numbers reference the source CSV data rows."
      >
        {/* Local toolbar */}
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5 border-b border-line px-4 py-3">
          <TextField
            label="Search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Order, customer, product, region…"
            icon={<Search size={13} aria-hidden="true" />}
            maxLength={200}
            autoComplete="off"
            wrapperClassName="w-full sm:w-[248px] lg:w-[280px]"
          />
          <div className="flex flex-col gap-1">
            <span className="ui-label text-ink-3">Record status</span>
            <SegmentedControl<TransactionStatusFilter>
              label="Record status filter"
              options={STATUS_OPTIONS}
              value={status}
              onChange={setStatus}
            />
          </div>
          <SelectField
            label="Segment"
            value={segment}
            onChange={(event) => setSegment(event.target.value)}
            className="w-[132px]"
          >
            <option value="">All segments</option>
            {meta.segments.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Region"
            value={region}
            onChange={(event) => setRegion(event.target.value)}
            className="w-[136px]"
          >
            <option value="">All regions</option>
            {meta.regions.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Channel"
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
            className="w-[142px]"
          >
            <option value="">All channels</option>
            {meta.channels.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectField>
          <Button
            variant="secondary"
            size="sm"
            className="h-[30px]"
            onClick={resetLocalFilters}
            disabled={!hasLocalFilters}
          >
            Clear local filters
          </Button>
        </div>

        {query.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={8} />
          </div>
        ) : query.error ? (
          <div className="p-4">
            <ErrorState
              title="Transactions unavailable"
              message={describeError(query.error)}
              onRetry={query.reload}
            />
          </div>
        ) : data ? (
          <div className={cn('transition-opacity duration-150', dimmed && 'opacity-60')} aria-busy={dimmed}>
            {data.total === 0 ? (
              <div className="p-4">
                {data.scope_total === 0 ? (
                  <EmptyState
                    title="No transactions in this period"
                    message={`No dated records exist between ${formatDateRange(
                      data.period.start,
                      data.period.end,
                    )} under the current category and product filters. Widen the period or reset the filters.`}
                    marker="Empty scope"
                    action={
                      <Button variant="secondary" size="sm" onClick={resetFilters}>
                        Reset global filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    title="No transactions match these filters"
                    message={`${formatNumber(data.scope_total)} dated ${pluralize(
                      data.scope_total,
                      'record exists',
                      'records exist',
                    )} in this scope, but none match the current search, status, segment, region or channel filters.`}
                    marker="No matches"
                    action={
                      <>
                        {hasLocalFilters ? (
                          <Button variant="secondary" size="sm" onClick={resetLocalFilters}>
                            Clear local filters
                          </Button>
                        ) : null}
                        {hasActiveFilters ? (
                          <Button variant="secondary" size="sm" onClick={resetFilters}>
                            Reset global filters
                          </Button>
                        ) : null}
                      </>
                    }
                  />
                )}
              </div>
            ) : (
              <>
                {/* Desktop / tablet table */}
                <div className="hidden md:block">
                  <TableShell minWidthClass="min-w-[980px]" caption="Transactions ledger">
                    <thead>
                      <tr>
                        <Th className="w-9">
                          <span className="sr-only">Details</span>
                        </Th>
                        <SortableTH field="row" label="Row" sort={sort} order={order} onSort={handleSort} align="right" className="w-[56px]" />
                        <SortableTH field="order_date" label="Date" sort={sort} order={order} onSort={handleSort} />
                        <SortableTH field="order_id" label="Order" sort={sort} order={order} onSort={handleSort} />
                        <SortableTH field="customer_id" label="Customer" sort={sort} order={order} onSort={handleSort} />
                        <SortableTH field="product_name" label="Product" sort={sort} order={order} onSort={handleSort} />
                        <SortableTH field="quantity" label="Qty" sort={sort} order={order} onSort={handleSort} align="right" />
                        <SortableTH field="unit_price" label="Unit price" sort={sort} order={order} onSort={handleSort} align="right" />
                        <SortableTH field="discount_pct" label="Disc %" sort={sort} order={order} onSort={handleSort} align="right" />
                        <SortableTH field="revenue" label="Revenue" sort={sort} order={order} onSort={handleSort} align="right" />
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((tx) => {
                        const isOpen = expanded.has(tx.row);
                        return (
                          <FragmentRow
                            key={tx.row}
                            tx={tx}
                            isOpen={isOpen}
                            onToggle={() => toggleExpanded(tx.row)}
                          />
                        );
                      })}
                    </tbody>
                  </TableShell>
                </div>

                {/* Mobile cards */}
                <ul className="flex flex-col md:hidden">
                  {data.items.map((tx) => {
                    const isOpen = expanded.has(tx.row);
                    const detailId = `tx-card-${tx.row}`;
                    return (
                      <li key={tx.row} className="border-b border-line px-4 py-3 last:border-b-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[11px] text-ink-3">
                            Row {tx.row} · {formatDate(tx.order_date, 'medium')}
                          </span>
                          <StatusBadge status={tx.status} />
                        </div>
                        <div className="mt-1.5 flex items-baseline justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] text-ink">{tx.product_name ?? '—'}</p>
                            <p className="text-[11.5px] text-ink-3">
                              {tx.order_id ?? '—'} · {tx.customer_id ?? '—'}
                            </p>
                          </div>
                          <span className="data-num shrink-0 text-[13px] text-ink">
                            {formatMoney(tx.revenue, 2)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-3">
                          {tx.category ?? '—'} · qty {tx.quantity !== null ? formatNumber(tx.quantity) : '—'} · unit{' '}
                          {formatMoneyExact(tx.unit_price)} · disc{' '}
                          {tx.discount_pct !== null ? `${tx.discount_pct.toFixed(1)}%` : '—'}
                        </p>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(tx.row)}
                          aria-expanded={isOpen}
                          aria-controls={detailId}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-xl text-[12px] font-medium text-accent"
                        >
                          <ChevronDown
                            size={13}
                            aria-hidden="true"
                            className={cn('transition-transform', isOpen && 'rotate-180')}
                          />
                          {isOpen ? 'Hide details' : 'Details'}
                          {tx.issue_count > 0
                            ? ` · ${tx.issue_count} ${pluralize(tx.issue_count, 'issue')}`
                            : ''}
                        </button>
                        {isOpen ? (
                          <div id={detailId} className="mt-2.5 border-t border-line pt-2.5">
                            <TransactionDetails transaction={tx} />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>

                <div className="px-4 py-3">
                  <Pagination
                    page={data.page}
                    totalPages={data.total_pages}
                    total={data.total}
                    pageSize={data.page_size}
                    onPageChange={setPage}
                    onPageSizeChange={(size) => {
                      setPageSize(size);
                      setPage(1);
                    }}
                    pageSizeOptions={[25, 50, 100]}
                  />
                </div>
              </>
            )}
          </div>
        ) : null}
      </Panel>
    </>
  );
}

function FragmentRow({
  tx,
  isOpen,
  onToggle,
}: {
  tx: Transaction;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const detailId = `tx-detail-${tx.row}`;
  return (
    <>
      <tr className={cn('align-top hover:bg-surface/40', isOpen && 'bg-surface/40')}>
        <td className={cn(TABLE_CELL_CLASS, 'pr-1')}>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isOpen}
            aria-controls={detailId}
            aria-label={`${isOpen ? 'Hide' : 'Show'} details for row ${tx.row}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-xl border border-transparent text-ink-3 hover:border-line-strong hover:bg-surface hover:text-ink"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn('transition-transform', isOpen && 'rotate-180')}
            />
          </button>
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'text-right font-mono text-[11px] text-ink-3 tabular-nums')}>
          {tx.row}
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11.5px] whitespace-nowrap text-ink-2')}>
          {formatDate(tx.order_date, 'medium')}
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11px] whitespace-nowrap text-ink-2')}>
          {tx.order_id ?? '—'}
        </td>
        <td className={TABLE_CELL_CLASS}>
          <span className="block font-mono text-[11px] whitespace-nowrap text-ink-2">{tx.customer_id ?? '—'}</span>
          <span className="block text-[10.5px] whitespace-nowrap text-ink-3">{tx.customer_segment ?? '—'}</span>
        </td>
        <td className={TABLE_CELL_CLASS}>
          <span className="block max-w-[190px] truncate text-[12.5px] text-ink" title={tx.product_name ?? undefined}>
            {tx.product_name ?? '—'}
          </span>
          <span className="block text-[11px] text-ink-3">{tx.category ?? '—'}</span>
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
          {tx.quantity !== null ? formatNumber(tx.quantity) : '—'}
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
          {formatMoneyExact(tx.unit_price)}
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
          {tx.discount_pct !== null ? `${tx.discount_pct.toFixed(1)}%` : '—'}
        </td>
        <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink')}>
          {formatMoneyExact(tx.revenue)}
        </td>
        <td className={TABLE_CELL_CLASS}>
          <div className="flex items-center gap-1.5">
            <StatusBadge status={tx.status} />
            {tx.issue_count > 0 ? (
              <Badge tone={tx.status === 'error' ? 'negative' : 'warning'} title={`${tx.issue_count} validation issues`}>
                {tx.issue_count} {pluralize(tx.issue_count, 'issue')}
              </Badge>
            ) : null}
          </div>
        </td>
      </tr>
      {isOpen ? (
        <tr id={detailId} className="bg-base/60">
          <td colSpan={11} className="border-b border-line px-4 py-3">
            <p className="ui-label mb-2 text-ink-3">
              Row {tx.row} details · {statusLabel(tx.status)}
            </p>
            <TransactionDetails transaction={tx} />
          </td>
        </tr>
      ) : null}
    </>
  );
}
