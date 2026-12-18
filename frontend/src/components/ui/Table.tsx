import type { ReactNode, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import type { SortOrder } from '../../types/api';

export const TABLE_HEAD_CLASS =
  'border-b border-line bg-raised px-3 py-3 text-left text-[11px] font-semibold tracking-[0.01em] text-ink-3 whitespace-nowrap';

export const TABLE_CELL_CLASS = 'border-b border-line/70 px-3 py-2.5 align-middle';

export function TableShell({
  children,
  minWidthClass = 'min-w-[760px]',
  className,
  caption,
}: {
  children: ReactNode;
  minWidthClass?: string;
  className?: string;
  caption?: string;
}) {
  return (
    <div className={cn('thin-scroll relative w-full overflow-x-auto', className)}>
      <table className={cn('w-full border-collapse text-left text-[12.5px]', minWidthClass)}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </div>
  );
}

export function Th({
  children,
  align = 'left',
  className,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { align?: 'left' | 'right' }) {
  return (
    <th
      scope="col"
      className={cn(TABLE_HEAD_CLASS, align === 'right' && 'text-right', className)}
      {...rest}
    >
      {children}
    </th>
  );
}

interface SortableTHProps<K extends string> {
  field: K;
  label: string;
  sort: K;
  order: SortOrder;
  onSort: (field: K) => void;
  align?: 'left' | 'right';
  className?: string;
  title?: string;
}

export function SortableTH<K extends string>({
  field,
  label,
  sort,
  order,
  onSort,
  align = 'left',
  className,
  title,
}: SortableTHProps<K>) {
  const active = sort === field;
  const ariaSort = active ? (order === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn(TABLE_HEAD_CLASS, 'p-0', align === 'right' && 'text-right', className)}
    >
      <button
        type="button"
        title={title}
        onClick={() => onSort(field)}
        className={cn(
          'flex h-full w-full items-center gap-1.5 px-3 py-3 text-[11px] font-semibold transition-colors',
          align === 'right' && 'justify-end',
          active ? 'text-ink' : 'text-ink-3 hover:text-ink-2',
        )}
      >
        <span>{label}</span>
        <span
          aria-hidden="true"
          className={cn('text-[8px] leading-none', active ? 'text-accent' : 'text-ink-3/60')}
        >
          {active ? (order === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

export function nextSort<K extends string>(
  field: K,
  currentSort: K,
  currentOrder: SortOrder,
  defaults: Record<K, SortOrder>,
): { sort: K; order: SortOrder } {
  if (field === currentSort) {
    return { sort: field, order: currentOrder === 'asc' ? 'desc' : 'asc' };
  }
  return { sort: field, order: defaults[field] };
}
