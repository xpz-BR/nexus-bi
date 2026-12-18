import { useFilters } from '../context/FiltersContext';
import { addDays, PRESETS, type PresetId } from '../lib/dates';
import { formatDateRange } from '../lib/format';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { SegmentedControl, type SegmentedOption } from './ui/SegmentedControl';

const DATE_INPUT_CLASS =
  'h-[30px] w-[132px] rounded-xl border border-line-strong bg-surface px-2.5 text-[12px] text-ink transition-colors hover:border-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45';

const PRESET_OPTIONS: SegmentedOption<PresetId>[] = PRESETS.map((preset) => ({
  value: preset.id,
  label: preset.short,
  ariaLabel: preset.label,
  title: `${preset.label} — ${preset.description}`,
}));

const SELECT_CLASS =
  'h-[30px] rounded-xl border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink transition-colors hover:border-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45';

export function FilterBar() {
  const {
    meta,
    preset,
    start,
    end,
    category,
    product,
    productOptions,
    days,
    hasDatedRecords,
    hasActiveFilters,
    setPreset,
    setRange,
    setCategory,
    setProduct,
    resetFilters,
  } = useFilters();

  const min = meta.date_min ?? undefined;
  const max = meta.date_max ?? undefined;
  const previousEnd = start ? addDays(start, -1) : '';
  const previousStart = previousEnd && days > 0 ? addDays(previousEnd, -(days - 1)) : '';

  return (
    <section
      aria-label="Filters"
      className="sticky top-14 z-20 -mx-4 mb-5 border-b border-line/70 bg-base/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
    >
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
          <div className="flex flex-col gap-1">
            <span className="ui-label text-ink-3">Period</span>
            <SegmentedControl<PresetId>
              label="Date range preset"
              options={PRESET_OPTIONS}
              value={preset === 'custom' ? 'custom' : preset}
              onChange={(value) => setPreset(value)}
              disabled={!hasDatedRecords}
            />
          </div>
          <div className="flex items-end gap-1.5">
            <label className="flex flex-col gap-1">
              <span className="ui-label text-ink-3">From</span>
              <input
                type="date"
                aria-label="Start date"
                value={start}
                min={min}
                max={max}
                disabled={!hasDatedRecords}
                onChange={(event) => setRange({ start: event.target.value })}
                className={DATE_INPUT_CLASS}
              />
            </label>
            <span aria-hidden="true" className="pb-1.5 font-mono text-[11px] text-ink-3">
              →
            </span>
            <label className="flex flex-col gap-1">
              <span className="ui-label text-ink-3">To</span>
              <input
                type="date"
                aria-label="End date"
                value={end}
                min={min}
                max={max}
                disabled={!hasDatedRecords}
                onChange={(event) => setRange({ end: event.target.value })}
                className={DATE_INPUT_CLASS}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="ui-label text-ink-3">Category</span>
            <select
              aria-label="Category filter"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={`${SELECT_CLASS} w-[150px]`}
            >
              <option value="">All categories</option>
              {meta.categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="ui-label text-ink-3">Product</span>
            <select
              aria-label="Product filter"
              value={product}
              onChange={(event) => setProduct(event.target.value)}
              className={`${SELECT_CLASS} w-[196px] max-w-[52vw]`}
            >
              <option value="">All products</option>
              {productOptions.map((option) => (
                <option key={option.product_id} value={option.product_id}>
                  {option.product_name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            size="sm"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
            className="h-[30px]"
          >
            Reset filters
          </Button>
        </div>
      </div>

      <p
        className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] tracking-[0.02em] text-ink-3"
        aria-live="polite"
      >
        {hasDatedRecords ? (
          <>
            <span className="text-ink-2">{formatDateRange(start, end)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {days} {days === 1 ? 'day' : 'days'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              vs prior {previousStart && previousEnd ? formatDateRange(previousStart, previousEnd) : '—'}
            </span>
            {preset === 'custom' ? <Badge tone="accent">Custom</Badge> : null}
            {category ? (
              <>
                <span aria-hidden="true">·</span>
                <span>Category: {category}</span>
              </>
            ) : null}
            {product ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Product:{' '}
                  {meta.products.find((option) => option.product_id === product)?.product_name ?? product}
                </span>
              </>
            ) : null}
          </>
        ) : (
          <span>No dated, analytics-eligible records in the active dataset.</span>
        )}
      </p>
    </section>
  );
}
