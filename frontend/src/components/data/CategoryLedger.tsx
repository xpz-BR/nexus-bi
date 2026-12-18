import { categoryColor } from '../../lib/chart';
import { cn } from '../../lib/cn';
import { formatMoney } from '../../lib/format';
import type { CategoryMetric } from '../../types/api';
import { Delta } from '../ui/Delta';

interface CategoryLedgerProps {
  categories: CategoryMetric[];
  selected?: string;
  onSelect?: (category: string) => void;
}

/**
 * Editorial ledger bars for category revenue. Every row is a button so the
 * cross-filter is reachable by keyboard as well as pointer.
 */
export function CategoryLedger({ categories, selected = '', onSelect }: CategoryLedgerProps) {
  if (categories.length === 0) {
    return <p className="font-mono text-[11px] text-ink-3">No category revenue in this scope.</p>;
  }
  const max = Math.max(...categories.map((item) => item.revenue), 1);

  return (
    <ul className="flex flex-col" aria-label="Revenue by category">
      {categories.map((item, index) => {
        const active = selected === item.category;
        const color = categoryColor(item.category, index);
        const width = Math.max((item.revenue / max) * 100, 1.5);
        const inner = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className={active ? 'truncate text-[12.5px] font-medium text-accent' : 'truncate text-[12.5px] text-ink'}>
                  {item.category}
                </span>
                {active ? <span className="ui-label shrink-0 text-accent">Filtered</span> : null}
              </span>
              <span className="data-num shrink-0 text-[12.5px] text-ink">{formatMoney(item.revenue)}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${width}%`, backgroundColor: color, opacity: active || !selected ? 0.95 : 0.55 }}
                />
              </div>
              <span className="data-num w-11 shrink-0 text-right text-[10.5px] text-ink-2">
                {item.share_pct.toFixed(1)}%
              </span>
              <span className="hidden w-[108px] shrink-0 text-right sm:inline">
                <Delta pct={item.growth_pct} />
              </span>
            </div>
          </>
        );

        if (!onSelect) {
          return (
            <li key={item.category} className="border-b border-line px-1 py-2.5 last:border-b-0">
              {inner}
            </li>
          );
        }

        return (
          <li key={item.category} className="border-b border-line last:border-b-0">
            <button
              type="button"
              onClick={() => onSelect(item.category)}
              aria-pressed={active}
              title={`${active ? 'Clear category filter' : `Filter by ${item.category}`}`}
              className={cn(
                'w-full rounded-xl px-1 py-2.5 text-left transition-colors hover:bg-surface/50',
                active && 'bg-surface/40',
              )}
            >
              {inner}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
