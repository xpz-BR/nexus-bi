import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface PanelProps {
  index?: string;
  title: string;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}

export function Panel({ index, title, actions, footer, children, className, bodyClassName, id }: PanelProps) {
  const autoId = useId();
  const headingId = `${id ?? autoId}-title`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        'card-in flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-white/[0.06] bg-raised shadow-[0_1px_2px_rgba(0,0,0,0.35),0_24px_48px_-32px_rgba(0,0,0,0.9)]',
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-4 pb-1">
        <h2 id={headingId} className="flex items-baseline gap-2">
          {index ? (
            <span aria-hidden="true" className="text-[13px] leading-none font-semibold text-accent tabular-nums">
              {index}
            </span>
          ) : null}
          <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{title}</span>
        </h2>
        {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
      </header>
      <div className={cn('min-w-0 flex-1 px-5 pt-2.5 pb-4', bodyClassName)}>{children}</div>
      {footer ? (
        <footer className="mx-5 mb-4 rounded-[12px] bg-surface/60 px-3.5 py-2 text-[11.5px] leading-relaxed text-ink-3">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
