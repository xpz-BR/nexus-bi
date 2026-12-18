import { Delta } from './ui/Delta';
import { cn } from '../lib/cn';
import {
  formatMoney,
  formatMoneyExact,
  formatNumber,
  formatSignedMoney,
} from '../lib/format';
import type { KpiSet } from '../types/api';

interface KpiStripProps {
  kpis: KpiSet;
  /** Previous-period length in days, used for the comparison caption. */
  previousDays?: number;
}

/** Splits "$1,234.56" so the cents can be rendered muted, like the reference UI. */
function splitValue(value: string): { whole: string; cents: string | null } {
  const dot = value.lastIndexOf('.');
  if (dot === -1) return { whole: value, cents: null };
  return { whole: value.slice(0, dot), cents: value.slice(dot + 1) };
}

export function KpiStrip({ kpis, previousDays }: KpiStripProps) {
  const comparison = previousDays ? `vs previous ${previousDays} days` : 'vs previous period';
  const cells = [
    {
      key: 'revenue',
      label: 'Net revenue',
      hero: true,
      value: formatMoney(kpis.revenue.value),
      previous: formatMoney(kpis.revenue.previous),
      secondary: formatSignedMoney(kpis.revenue.delta),
      deltaPct: kpis.revenue.delta_pct,
    },
    {
      key: 'orders',
      label: 'Orders',
      hero: false,
      value: formatNumber(kpis.orders.value),
      previous: formatNumber(kpis.orders.previous),
      secondary: `${kpis.orders.delta !== null && kpis.orders.delta > 0 ? '+' : ''}${formatNumber(kpis.orders.delta)} orders`,
      deltaPct: kpis.orders.delta_pct,
    },
    {
      key: 'aov',
      label: 'Avg order value',
      hero: false,
      value: formatMoneyExact(kpis.aov.value),
      previous: formatMoneyExact(kpis.aov.previous),
      secondary: formatSignedMoney(kpis.aov.delta, 2),
      deltaPct: kpis.aov.delta_pct,
    },
    {
      key: 'units',
      label: 'Units sold',
      hero: false,
      value: formatNumber(kpis.units.value),
      previous: formatNumber(kpis.units.previous),
      secondary: `${kpis.units.delta !== null && kpis.units.delta > 0 ? '+' : ''}${formatNumber(kpis.units.delta)} units`,
      deltaPct: kpis.units.delta_pct,
    },
  ];

  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cells.map((cell, index) => {
        const { whole, cents } = splitValue(cell.value);
        return (
          <div
            key={cell.key}
            style={{ animationDelay: `${index * 60}ms` }}
            className={cn(
              'card-in min-w-0 rounded-[20px] px-5 py-4 transition-colors duration-150',
              cell.hero
                ? 'border border-transparent bg-gradient-to-br from-[#C9DDFF] via-[#9CC0FF] to-[#6E9EF0] text-[#0B0B0D] shadow-[0_18px_40px_-24px_rgba(110,158,240,0.9)]'
                : 'border border-white/[0.06] bg-raised hover:bg-surface/70',
            )}
          >
            <dt className={cn('ui-label', cell.hero ? 'text-[#0B0B0D]/70' : 'text-ink-2')}>{cell.label}</dt>
            <dd className="mt-2">
              <p
                className={cn(
                  'text-[26px] leading-none font-semibold tracking-[-0.03em] sm:text-[28px]',
                  cell.hero ? 'text-[#0B0B0D]' : 'text-ink',
                )}
              >
                {whole}
                {cents ? (
                  <span className={cell.hero ? 'text-[#0B0B0D]/45' : 'text-ink-3'}>.{cents}</span>
                ) : null}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Delta
                  pct={cell.deltaPct}
                  className={cell.hero ? 'bg-black/10 text-[#0B0B0D]' : undefined}
                />
                <span
                  className={cn(
                    'text-[11px]',
                    cell.hero ? 'text-[#0B0B0D]/60' : 'text-ink-3',
                  )}
                >
                  {cell.secondary !== '' && cell.deltaPct !== null ? `${cell.secondary} · ` : ''}
                  prev {cell.previous}
                </span>
              </div>
              <p className="sr-only">{comparison}</p>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
