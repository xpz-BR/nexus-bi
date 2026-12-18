import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { FilterBar } from '../components/FilterBar';
import { Badge, type BadgeTone } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, InlineNotice, PageSkeleton } from '../components/ui/StateBlock';
import { useFilters } from '../context/FiltersContext';
import { cn } from '../lib/cn';
import { formatDateRange, formatNumber, pluralize } from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { InsightTone } from '../types/api';

const TONE_META: Record<
  InsightTone,
  { label: string; badge: BadgeTone; rail: string; text: string; dot: string }
> = {
  positive: { label: 'Positive', badge: 'positive', rail: 'border-l-accent', text: 'text-accent', dot: 'bg-accent' },
  negative: { label: 'Negative', badge: 'negative', rail: 'border-l-neg', text: 'text-neg', dot: 'bg-neg' },
  warning: { label: 'Warning', badge: 'warning', rail: 'border-l-warn', text: 'text-warn', dot: 'bg-warn' },
  neutral: { label: 'Neutral', badge: 'neutral', rail: 'border-l-ink-3', text: 'text-ink-2', dot: 'bg-ink-3' },
};

const TONE_ORDER: InsightTone[] = ['positive', 'negative', 'warning', 'neutral'];

export function InsightsPage() {
  const { filters, queryKey, resetFilters } = useFilters();
  const query = useQuery((signal) => api.getInsights(filters, signal), [queryKey]);
  const data = query.data;
  const dimmed = query.isFetching && data !== null;

  return (
    <>
      <PageHeader
        title="Business Insights"
        description="Rule-based findings derived from validated sales records. Each finding states the rule that produced it and the figures behind it, so every conclusion can be checked."
        meta={
          data ? (
            <span className="text-[11.5px] tracking-[0.02em] text-ink-3">
              {formatDateRange(data.period.start, data.period.end)} · {formatNumber(data.record_count)}{' '}
              {pluralize(data.record_count, 'line item')}
            </span>
          ) : undefined
        }
      />

      <FilterBar />

      <div className="flex flex-col gap-3">
        <InlineNotice tone="neutral" title="Deterministic analysis — not AI">
          <p>
            NEXUS does not use machine learning, language models or generative AI. Every finding is computed by a
            documented rule applied to validated records, compared with the immediately preceding period of equal
            length ({data ? formatDateRange(data.previous_period.start, data.previous_period.end) : 'previous window'}).
            The literal rule is printed under each finding.
          </p>
        </InlineNotice>

        {query.isLoading ? (
          <PageSkeleton label="Loading business insights" />
        ) : query.error ? (
          <ErrorState
            title="Insights unavailable"
            message={describeError(query.error)}
            onRetry={query.reload}
          />
        ) : data ? (
          <div
            className={cn('flex flex-col gap-3 transition-opacity duration-150', dimmed && 'opacity-60')}
            aria-busy={dimmed}
          >
            <dl className="hairline-grid grid grid-cols-2 sm:grid-cols-4">
              {TONE_ORDER.map((tone) => {
                const meta = TONE_META[tone];
                return (
                  <div key={tone} className="bg-raised px-4 py-3">
                    <dt className="flex items-center gap-2">
                      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', meta.dot)} />
                      <span className="ui-label text-ink-3">{meta.label}</span>
                    </dt>
                    <dd className={cn('data-num mt-1.5 text-[22px] leading-none', meta.text)}>
                      {data.counts[tone]}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {data.insights.length === 0 ? (
              <EmptyState
                title="No insights in this scope"
                message="No rule produced a finding for the selected period and filters. Widen the period or reset filters and try again."
                marker="No findings"
                action={
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Reset filters
                  </Button>
                }
              />
            ) : (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="ui-label text-ink-3">
                    Findings · {data.insights.length}
                  </h2>
                  <p className="text-[11px] text-ink-3">
                    Evaluated against {formatNumber(data.record_count)} validated{' '}
                    {pluralize(data.record_count, 'line item')}
                  </p>
                </div>
                <ol className="flex flex-col gap-3">
                  {data.insights.map((insight, index) => {
                    const tone = TONE_META[insight.tone];
                    return (
                      <li key={insight.id}>
                        <article
                          className={cn(
                            'grid grid-cols-1 gap-x-5 gap-y-3 rounded-[16px] border border-l-2 border-line bg-raised p-4 sm:p-5 lg:grid-cols-[72px_minmax(0,1fr)]',
                            tone.rail,
                          )}
                          aria-labelledby={`insight-${insight.id}`}
                        >
                          <div className="flex items-center gap-2.5 lg:flex-col lg:items-start lg:gap-2">
                            <span className="data-num text-[13px] text-ink-2">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', tone.dot)} />
                              <span className={cn('text-[11px] font-medium', tone.text)}>
                                {tone.label}
                              </span>
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="ui-label text-ink-3">{insight.category}</span>
                              <Badge tone={tone.badge}>{insight.tone}</Badge>
                            </div>
                            <h3
                              id={`insight-${insight.id}`}
                              className="mt-1.5 text-[16px] leading-snug font-medium tracking-[-0.01em] text-ink sm:text-[17px]"
                            >
                              {insight.title}
                            </h3>
                            <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-2">
                              {insight.body}
                            </p>

                            {insight.metrics.length > 0 ? (
                              <dl className="mt-3.5 flex flex-wrap gap-x-7 gap-y-2.5 border-t border-line pt-3">
                                {insight.metrics.map((metric) => (
                                  <div key={metric.label} className="min-w-0">
                                    <dt className="ui-label text-ink-3">{metric.label}</dt>
                                    <dd className="data-num mt-1 text-[13px] text-ink">{metric.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : null}

                            <div className="mt-3.5 rounded-[12px] bg-base px-3.5 py-2.5">
                              <span className="ui-label block pb-1 text-ink-3">Rule</span>
                              <p className="font-mono text-[11px] leading-relaxed text-ink-2">{insight.rule}</p>
                            </div>
                          </div>
                        </article>
                      </li>
                    );
                  })}
                </ol>
                <p className="text-[11.5px] leading-relaxed text-ink-3">
                  Calculations use validated, analytics-eligible records only. Rows with error-severity issues are
                  excluded before any rule runs; warning-only rows are included.
                </p>
              </>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
