import type { ReactNode } from 'react';
import { useDocumentTitle } from '../../lib/hooks';

interface PageHeaderProps {
  title: string;
  description?: string;
  meta?: ReactNode;
  docTitle?: string;
}

export function PageHeader({ title, description, meta, docTitle }: PageHeaderProps) {
  useDocumentTitle(docTitle ?? title);
  return (
    <header className="flex flex-col gap-3 border-b border-line/70 pb-5 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h1 className="font-display text-[26px] leading-[1.1] font-semibold tracking-[-0.02em] text-ink sm:text-[30px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-2">{description}</p>
        ) : null}
      </div>
      {meta ? (
        <div className="shrink-0 rounded-full border border-line bg-surface/60 px-3.5 py-1.5 text-[11.5px] text-ink-2">
          {meta}
        </div>
      ) : null}
    </header>
  );
}
