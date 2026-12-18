import { useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { Badge, SeverityBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import {
  ErrorState,
  InlineNotice,
  PageSkeleton,
  TableSkeleton,
} from '../components/ui/StateBlock';
import { TableShell, TABLE_CELL_CLASS, Th } from '../components/ui/Table';
import { useDataset } from '../context/DatasetContext';
import { cn } from '../lib/cn';
import { formatNumber, gradeTone, pluralize } from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { QualityIssue, Severity } from '../types/api';

type IssueFilter = 'all' | Severity;

export function DataQualityPage() {
  const { meta, version, loadSample, restoreDemo } = useDataset();
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const [pending, setPending] = useState<'sample' | 'demo' | null>(null);

  const query = useQuery((signal) => api.getQuality(signal), [version]);
  const report = query.data;
  const dimmed = query.isFetching && report !== null;

  const checkLabels = useMemo(() => {
    const map = new Map<string, string>();
    report?.checks.forEach((check) => map.set(check.code, check.label));
    return map;
  }, [report]);

  const filteredIssues: QualityIssue[] = useMemo(() => {
    if (!report) return [];
    if (issueFilter === 'all') return report.issues;
    return report.issues.filter((issue) => issue.severity === issueFilter);
  }, [report, issueFilter]);

  const runSample = async () => {
    setPending('sample');
    await loadSample();
    setPending(null);
  };

  const runDemo = async () => {
    setPending('demo');
    await restoreDemo();
    setPending(null);
  };

  const scoreTone = report ? gradeTone(report.grade) : 'neutral';
  const meterColor =
    scoreTone === 'positive' ? 'bg-accent' : scoreTone === 'warning' ? 'bg-warn' : scoreTone === 'negative' ? 'bg-neg' : 'bg-ink-2';

  return (
    <>
      <PageHeader
        title="Data Quality"
        description="Dataset-level validation of the active dataset. Every row is checked; records with errors are excluded from analytics, while warning-only records remain at half score weight."
        meta={
          meta ? (
            <span className="text-[11.5px] tracking-[0.02em] text-ink-3">
              {meta.filename} · dataset-level (not date filtered)
            </span>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3">
        {meta && meta.source === 'demo' && report && report.error_records === 0 && report.warning_records === 0 ? (
          <InlineNotice tone="neutral" title="The demo dataset is clean">
            <p>
              The bundled FY 2025 demo file has no defects, so every check below reports zero issues. Load the
              validation sample to see defects detected, scored and excluded in practice.
            </p>
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={runSample} disabled={pending !== null}>
                {pending === 'sample' ? 'Loading sample…' : 'Load validation sample'}
              </Button>
            </div>
          </InlineNotice>
        ) : null}

        {query.isLoading ? (
          <PageSkeleton label="Loading data quality report" />
        ) : query.error ? (
          <ErrorState
            title="Quality report unavailable"
            message={describeError(query.error)}
            onRetry={query.reload}
          />
        ) : report ? (
          <div
            className={cn('flex flex-col gap-3 transition-opacity duration-150', dimmed && 'opacity-60')}
            aria-busy={dimmed}
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <Panel
                index="01"
                title="Quality score"
                className="lg:col-span-5"
                footer="Grades: Excellent ≥ 95 · Good ≥ 85 · Fair ≥ 70 · Poor < 70"
              >
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                  <p className="data-num text-[52px] leading-[0.9] font-medium tracking-[-0.04em] text-ink">
                    {report.quality_score.toFixed(1)}
                  </p>
                  <div className="flex flex-col items-start gap-1.5">
                    <Badge tone={scoreTone === 'neutral' ? 'neutral' : scoreTone}>{report.grade}</Badge>
                    <span className="text-[11px] font-medium text-ink-3">out of 100</span>
                  </div>
                </div>
                <div
                  className="mt-4 h-2 overflow-hidden rounded-full bg-surface"
                  role="meter"
                  aria-label="Quality score"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={report.quality_score}
                  aria-valuetext={`${report.quality_score.toFixed(1)} out of 100, grade ${report.grade}`}
                >
                  <div
                    className={cn('h-full rounded-full', meterColor)}
                    style={{ width: `${Math.max(0, Math.min(100, report.quality_score))}%` }}
                  />
                </div>
                <div className="mt-3 flex items-baseline justify-between text-[11px] text-ink-3">
                  <span>0</span>
                  <span>70</span>
                  <span>85</span>
                  <span>95</span>
                  <span>100</span>
                </div>
                <p className="mt-4 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-2">
                  {report.score_formula}
                </p>
              </Panel>

              <Panel
                index="02"
                title="Record composition"
                className="lg:col-span-7"
                footer="Restoring the demo or loading the sample replaces the active in-memory dataset immediately."
              >
                <dl className="hairline-grid grid grid-cols-2 sm:grid-cols-4">
                  {[
                    { label: 'Total rows', value: report.total_records, hint: 'Parsed data rows' },
                    { label: 'Valid', value: report.valid_records, hint: 'Full weight' },
                    { label: 'Warning only', value: report.warning_records, hint: 'Half weight, kept' },
                    { label: 'Errors', value: report.error_records, hint: 'Excluded from analytics' },
                  ].map((cell) => (
                    <div key={cell.label} className="bg-base px-3 py-3">
                      <dt className="ui-label text-ink-3">{cell.label}</dt>
                      <dd className="data-num mt-1.5 text-[20px] leading-none text-ink">
                        {formatNumber(cell.value)}
                      </dd>
                      <p className="mt-1.5 font-mono text-[9.5px] leading-snug text-ink-3">{cell.hint}</p>
                    </div>
                  ))}
                </dl>

                <div className="mt-4 flex flex-col gap-2.5 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[11.5px] leading-relaxed text-ink-3">
                    {formatNumber(report.issue_count)} {pluralize(report.issue_count, 'issue')} across{' '}
                    {formatNumber(report.records_with_issues)} {pluralize(report.records_with_issues, 'record')} ·{' '}
                    {formatNumber(report.excluded_from_analytics)} excluded from analytics
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={runDemo}
                      disabled={pending !== null || meta?.source === 'demo'}
                      title={meta?.source === 'demo' ? 'The demo dataset is already active' : 'Reload the bundled demo CSV'}
                    >
                      {pending === 'demo' ? 'Restoring demo…' : 'Restore demo dataset'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={runSample}
                      disabled={pending !== null || meta?.source === 'validation_sample'}
                      title={
                        meta?.source === 'validation_sample'
                          ? 'The validation sample is already active'
                          : 'Load the CSV with deliberate defects'
                      }
                    >
                      {pending === 'sample' ? 'Loading sample…' : 'Load validation sample'}
                    </Button>
                  </div>
                </div>
              </Panel>
            </div>

            <Panel
              index="03"
              title="Validation checks"
              bodyClassName="p-0"
              footer={`All ${report.checks.length} checks always run on every row. Error-severity issues exclude a row from analytics; warning-severity issues keep it in.`}
            >
              <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_86px_64px_104px] gap-3 border-b border-line px-4 py-2 md:grid">
                <span className="ui-label text-ink-3">Check</span>
                <span className="ui-label text-ink-3">Rule</span>
                <span className="ui-label text-ink-3">Severity</span>
                <span className="ui-label text-right text-ink-3">Issues</span>
                <span className="ui-label text-right text-ink-3">Rows hit</span>
              </div>
              <ul>
                {report.checks.map((check, index) => (
                  <li
                    key={check.code}
                    className={cn(
                      'grid grid-cols-1 gap-x-3 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_86px_64px_104px] md:items-baseline',
                      index > 0 && 'border-t border-line',
                      check.issues_found === 0 ? 'opacity-80' : undefined,
                    )}
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        className={cn(
                          'text-[12.5px]',
                          check.issues_found > 0 ? 'font-medium text-ink' : 'text-ink-2',
                        )}
                      >
                        {check.label}
                      </span>
                      <span className="font-mono text-[11px] text-ink-3">{check.code}</span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-ink-3 md:text-ink-2">{check.description}</p>
                    <div>
                      <SeverityBadge severity={check.severity} />
                    </div>
                    <div className="flex items-baseline gap-2 font-mono text-[11px] md:justify-end">
                      <span className="text-ink-3 md:hidden">Issues</span>
                      <span className={check.issues_found > 0 ? 'text-ink tabular-nums' : 'text-ink-3 tabular-nums'}>
                        {formatNumber(check.issues_found)}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 font-mono text-[11px] md:justify-end">
                      <span className="text-ink-3 md:hidden">Rows hit</span>
                      <span className="text-ink-2 tabular-nums">{formatNumber(check.records_affected)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>

            <Panel
              index="04"
              title="Detected issues"
              bodyClassName="p-0"
              actions={
                <SegmentedControl<IssueFilter>
                  label="Filter issues by severity"
                  value={issueFilter}
                  onChange={setIssueFilter}
                  options={[
                    { value: 'all', label: `All ${report.issues.length}` },
                    { value: 'error', label: `Error ${report.error_issue_count}` },
                    { value: 'warning', label: `Warning ${report.warning_issue_count}` },
                  ]}
                />
              }
              footer={
                report.issues_truncated
                  ? `Showing the first ${formatNumber(report.issues.length)} of ${formatNumber(report.total_issues)} issues. Row numbers refer to data rows in the source CSV.`
                  : `Row numbers refer to data rows in the source CSV. Issues are listed in row order.`
              }
            >
              {report.issues.length === 0 ? (
                <div className="px-4 py-8">
                  <p className="ui-label text-ink-3">No issues</p>
                  <p className="mt-1.5 text-[13px] text-ink">Every record passed validation.</p>
                  <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-ink-2">
                    All {formatNumber(report.total_records)} {pluralize(report.total_records, 'row')} passed every
                    check. Import a file with defects or load the validation sample to inspect the issue ledger.
                  </p>
                </div>
              ) : filteredIssues.length === 0 ? (
                <div className="px-4 py-6 text-[12.5px] text-ink-2">
                  No {issueFilter} issues detected in this dataset.{' '}
                  <button
                    type="button"
                    onClick={() => setIssueFilter('all')}
                    className="text-accent underline underline-offset-2"
                  >
                    Show all issues
                  </button>
                </div>
              ) : (
                <TableShell
                  minWidthClass="min-w-[820px]"
                  caption={`Detected data quality issues, ${filteredIssues.length} shown`}
                >
                  <thead>
                    <tr>
                      <Th align="right">Row</Th>
                      <Th>Order ID</Th>
                      <Th>Field</Th>
                      <Th>Check</Th>
                      <Th>Severity</Th>
                      <Th>Message</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIssues.map((issue, index) => (
                      <tr key={`${issue.row}-${issue.code}-${issue.field}-${index}`} className="hover:bg-surface/40">
                        <td className={cn(TABLE_CELL_CLASS, 'text-right font-mono text-[11px] text-ink-3 tabular-nums')}>
                          {issue.row}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11.5px] whitespace-nowrap text-ink-2')}>
                          {issue.order_id ?? '—'}
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11px] text-ink-2')}>{issue.field}</td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-[12px] whitespace-nowrap text-ink')}>
                          {checkLabels.get(issue.code) ?? issue.code}
                          <span className="block font-mono text-[11px] text-ink-3">{issue.code}</span>
                        </td>
                        <td className={TABLE_CELL_CLASS}>
                          <SeverityBadge severity={issue.severity} />
                        </td>
                        <td className={cn(TABLE_CELL_CLASS, 'text-[12px] leading-relaxed text-ink-2')}>
                          {issue.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              )}
              {issueFilter !== 'all' && report.issues.length > 0 ? (
                <p className="border-t border-line px-4 py-2 text-[11.5px] text-ink-3">
                  Showing {filteredIssues.length} of {report.issues.length} listed issues
                  {report.issues_truncated
                    ? ` (${formatNumber(report.total_issues)} total in dataset)`
                    : ''}
                  . Severity filter applies to the listed issues.
                </p>
              ) : null}
            </Panel>
          </div>
        ) : (
          <TableSkeleton />
        )}
      </div>
    </>
  );
}
