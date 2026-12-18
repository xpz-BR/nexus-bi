import { cn } from '../../lib/cn';
import { formatPercent } from '../../lib/format';

interface DeltaProps {
  pct: number | null | undefined;
  className?: string;
  size?: 'sm' | 'md';
}

/** Signed percent change as a compact status pill (▲ / ▼). */
export function Delta({ pct, className, size = 'sm' }: DeltaProps) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className={cn('text-[10.5px] text-ink-3', className)}>No prior baseline</span>;
  }
  const direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  const toneClass =
    direction === 'up' ? 'bg-pos/12 text-pos' : direction === 'down' ? 'bg-neg/12 text-neg' : 'bg-surface text-ink-2';
  const glyph = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '■';
  const sr = direction === 'up' ? 'increase' : direction === 'down' ? 'decrease' : 'no change';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium tabular-nums whitespace-nowrap',
        size === 'md' ? 'text-[12px]' : 'text-[11px]',
        toneClass,
        className,
      )}
    >
      <span aria-hidden="true" className="text-[8px] leading-none">
        {glyph}
      </span>
      <span>{formatPercent(pct, { signed: true })}</span>
      <span className="sr-only">{sr} versus previous period</span>
    </span>
  );
}
