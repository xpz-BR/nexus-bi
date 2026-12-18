import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/hooks';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <div className="flex flex-col items-start gap-3 pt-6">
      <p className="ui-label text-neg">Error 404</p>
      <h1 className="font-display text-[26px] leading-tight font-semibold tracking-[-0.02em] text-ink">
        This page does not exist
      </h1>
      <p className="max-w-md text-[13px] leading-relaxed text-ink-2">
        The view you requested is not part of the NEXUS workspace. Use the navigation to open Overview, Sales
        Analytics, Products, Data Quality, Business Insights, Data Explorer or Data Import.
      </p>
      <Link
        to="/"
        className="mt-1 inline-flex h-9 items-center rounded-full bg-accent px-4 text-[13px] font-semibold text-[#0B0B0D] shadow-[0_6px_16px_-10px_rgba(143,184,255,0.9)] transition-colors hover:bg-[#A8C9FF]"
      >
        Back to Overview
      </Link>
    </div>
  );
}
