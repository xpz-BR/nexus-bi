import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export function InlineNotice({
  tone = 'neutral',
  title,
  children,
  className,
}: {
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const toneClass = {
    neutral: 'border-line-strong bg-surface text-ink-2',
    positive: 'border-accent/30 bg-accent/[0.06] text-ink-2',
    negative: 'border-neg/35 bg-neg/[0.07] text-ink-2',
    warning: 'border-warn/35 bg-warn/[0.07] text-ink-2',
  }[tone];
  const markerClass = {
    neutral: 'bg-ink-3',
    positive: 'bg-accent',
    negative: 'bg-neg',
    warning: 'bg-warn',
  }[tone];
  return (
    <div
      role={tone === 'negative' ? 'alert' : 'status'}
      className={cn(
        'relative overflow-hidden rounded-[16px] border py-3.5 pr-4 pl-4 text-[12.5px] leading-relaxed',
        toneClass,
        className,
      )}
    >
      <span aria-hidden="true" className={cn('absolute top-0 bottom-0 left-0 w-[2px]', markerClass)} />
      {title ? <p className="mb-1 font-medium text-ink">{title}</p> : null}
      <div>{children}</div>
    </div>
  );
}

export function ErrorState({
  title = 'Could not load this view',
  message,
  onRetry,
  retryLabel = 'Retry',
  children,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[16px] border border-neg/35 bg-raised p-5"
    >
      <div>
        <p className="ui-label text-neg">Request failed</p>
        <h2 className="mt-1.5 text-[15px] font-medium text-ink">{title}</h2>
        <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-ink-2">{message}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : null}
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  message,
  action,
  marker = 'No data',
}: {
  title: string;
  message: string;
  action?: ReactNode;
  marker?: string;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-[16px] border border-dashed border-line-strong bg-raised/60 px-5 py-8">
      <p className="ui-label text-ink-3">{marker}</p>
      <h2 className="text-[15px] font-medium text-ink">{title}</h2>
      <p className="max-w-xl text-[12.5px] leading-relaxed text-ink-2">{message}</p>
      {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

export function SkeletonBar({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('skeleton h-3 rounded-xl', className)} />;
}

export function PanelSkeleton({ height = 220 }: { height?: number }) {
  return (
    <div aria-hidden="true" className="rounded-[16px] border border-line bg-raised p-4">
      <SkeletonBar className="w-36" />
      <div className="skeleton mt-4 w-full rounded-xl" style={{ height }} />
    </div>
  );
}

export function PageSkeleton({ label = 'Loading data' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((cell) => (
            <div key={cell} className="rounded-[20px] border border-white/[0.06] bg-raised p-4">
              <SkeletonBar className="w-20" />
              <SkeletonBar className="mt-3 h-7 w-32" />
              <SkeletonBar className="mt-3 w-24" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <PanelSkeleton height={240} />
          <PanelSkeleton height={240} />
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="rounded-[16px] border border-line bg-raised p-4">
      <span className="sr-only">Loading records</span>
      <div aria-hidden="true" className="flex flex-col gap-2.5">
        {Array.from({ length: rows }, (_, index) => (
          <SkeletonBar key={index} className="h-5 w-full" />
        ))}
      </div>
    </div>
  );
}
