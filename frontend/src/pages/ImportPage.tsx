import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { api } from '../api/endpoints';
import { describeError } from '../api/client';
import { Badge, SeverityBadge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { ErrorState, InlineNotice, SkeletonBar } from '../components/ui/StateBlock';
import { TABLE_CELL_CLASS, TableShell, Th } from '../components/ui/Table';
import { useDataset } from '../context/DatasetContext';
import { cn } from '../lib/cn';
import {
  formatBytes,
  formatDateRange,
  formatDateTime,
  formatMoneyExact,
  formatNumber,
  gradeForScore,
  gradeTone,
  pluralize,
} from '../lib/format';
import { useQuery } from '../lib/hooks';
import type { ColumnSpec, ImportCommitResponse, ImportPreview } from '../types/api';

const DEFAULT_MAX_UPLOAD_MB = 5;

function buildTemplateCsv(columns: ColumnSpec[]): string {
  const escape = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const header = columns.map((column) => escape(column.name)).join(',');
  const example = columns.map((column) => escape(column.example)).join(',');
  return `${header}\n${example}\n`;
}

function validateFileClient(file: File, maxUploadMb: number): string | null {
  if (!file.name.toLowerCase().endsWith('.csv')) {
    return `“${file.name}” is not a .csv file. Export the data as CSV and try again.`;
  }
  if (file.size === 0) {
    return 'The selected file is empty.';
  }
  const limitBytes = maxUploadMb * 1024 * 1024;
  if (file.size > limitBytes) {
    return `The file is ${formatBytes(file.size)}, which exceeds the ${maxUploadMb} MB upload limit.`;
  }
  return null;
}

function downloadTemplate(columns: ColumnSpec[]) {
  const csv = buildTemplateCsv(columns);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'nexus-import-template.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const SUMMARY_CELLS_CLASS = 'bg-base px-3 py-2.5';

export function ImportPage() {
  const { meta, loadSample, restoreDemo, applyImported } = useDataset();
  const schemaQuery = useQuery((signal) => api.getSchema(signal), []);
  const schema = schemaQuery.data;
  const maxUploadMb = schema?.max_upload_mb ?? DEFAULT_MAX_UPLOAD_MB;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [pending, setPending] = useState<'demo' | 'sample' | null>(null);

  const clearFileInput = () => {
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const selectFile = (nextFile: File) => {
    const problem = validateFileClient(nextFile, maxUploadMb);
    setPreview(null);
    setPreviewError(null);
    setPreviewing(false);
    setCommitError(null);
    setCommitResult(null);
    if (problem) {
      setFile(null);
      setClientError(problem);
      clearFileInput();
      return;
    }
    setClientError(null);
    setFile(nextFile);
  };

  const handleInputChange = (nextFile: File | undefined) => {
    if (nextFile) selectFile(nextFile);
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped) selectFile(dropped);
  };

  const removeFile = () => {
    setFile(null);
    setClientError(null);
    setPreview(null);
    setPreviewError(null);
    setCommitError(null);
    clearFileInput();
  };

  const runPreview = async () => {
    if (!file) return;
    setPreviewing(true);
    setPreviewError(null);
    setPreview(null);
    setCommitError(null);
    try {
      const result = await api.previewImport(file);
      setPreview(result);
    } catch (cause) {
      setPreviewError(describeError(cause));
    } finally {
      setPreviewing(false);
    }
  };

  const runCommit = async () => {
    if (!file || !preview?.can_import) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const result = await api.commitImport(file);
      setCommitResult(result);
      applyImported(result.dataset, result.message);
      setPreview(null);
      setFile(null);
      clearFileInput();
    } catch (cause) {
      setCommitError(describeError(cause));
    } finally {
      setCommitting(false);
    }
  };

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

  const scoreTone = preview ? gradeTone(gradeForScore(preview.quality_score)) : 'neutral';
  const sourceLabel =
    meta?.source === 'demo'
      ? 'Demo dataset'
      : meta?.source === 'validation_sample'
        ? 'Validation sample'
        : meta?.source === 'imported'
          ? 'Imported file'
          : '—';

  return (
    <>
      <PageHeader
        title="Data Import"
        description="Validate a CSV against the accepted schema, preview exactly what will be imported, then commit it. Invalid files are never accepted silently: blocking errors stop the import and error rows are excluded from analytics."
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-8">
          {commitResult ? (
            <Panel index="05" title="Import complete">
              <div role="status" className="flex flex-col gap-3">
                <InlineNotice tone="positive" title="Dataset replaced">
                  <p>{commitResult.message}</p>
                </InlineNotice>
                <dl className="hairline-grid grid grid-cols-3">
                  <div className={SUMMARY_CELLS_CLASS}>
                    <dt className="ui-label text-ink-3">Entered analytics</dt>
                    <dd className="data-num mt-1 text-[18px] text-ink">{formatNumber(commitResult.imported_rows)}</dd>
                  </div>
                  <div className={SUMMARY_CELLS_CLASS}>
                    <dt className="ui-label text-ink-3">Excluded errors</dt>
                    <dd className="data-num mt-1 text-[18px] text-neg">{formatNumber(commitResult.excluded_rows)}</dd>
                  </div>
                  <div className={SUMMARY_CELLS_CLASS}>
                    <dt className="ui-label text-ink-3">Warnings kept</dt>
                    <dd className="data-num mt-1 text-[18px] text-warn">{formatNumber(commitResult.warning_rows)}</dd>
                  </div>
                </dl>
                <p className="text-[12.5px] leading-relaxed text-ink-2">
                  The imported file is now the active in-memory dataset for every view. Filters have been reset to
                  the last 90 days of the imported date range.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/"
                    className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-[13px] font-semibold text-[#0B0B0D] shadow-[0_6px_16px_-10px_rgba(143,184,255,0.9)] transition-colors hover:bg-[#A8C9FF]"
                  >
                    Open Overview
                  </Link>
                  <Link
                    to="/quality"
                    className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-4 text-[13px] font-medium text-ink transition-colors hover:bg-elevated"
                  >
                    Review Data Quality
                  </Link>
                  <Link
                    to="/explorer"
                    className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-4 text-[13px] font-medium text-ink transition-colors hover:bg-elevated"
                  >
                    Explore records
                  </Link>
                </div>
              </div>
            </Panel>
          ) : null}

          <Panel
            index="01"
            title="Upload CSV"
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => schema && downloadTemplate(schema.columns)}
                disabled={!schema}
                title={schema ? 'Download a CSV with the accepted header and one example row' : 'Schema not loaded yet'}
              >
                Download CSV template
              </Button>
            }
          >
            <input
              ref={fileInputRef}
              id="csv-file-input"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose CSV file"
              onChange={(event) => handleInputChange(event.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              aria-describedby="upload-hint"
              className={cn(
                'flex w-full flex-col items-center justify-center gap-2 rounded-[16px] border border-dashed px-4 py-7 text-center transition-colors',
                dragActive
                  ? 'border-accent bg-accent/[0.06]'
                  : 'border-line-strong bg-base hover:border-ink-3 hover:bg-surface/40',
              )}
            >
              <Upload size={18} aria-hidden="true" className={dragActive ? 'text-accent' : 'text-ink-3'} />
              <span className="text-[13px] text-ink">
                {dragActive ? 'Drop the CSV file to select it' : 'Drop a CSV file here, or click to browse'}
              </span>
              <span id="upload-hint" className="text-[11.5px] leading-relaxed text-ink-3">
                Accepted: .csv up to {maxUploadMb} MB · UTF-8 or UTF-8 BOM · comma, semicolon or tab delimiter
              </span>
            </button>

            {clientError ? (
              <div className="mt-3">
                <InlineNotice tone="negative" title="File not accepted">
                  {clientError}
                </InlineNotice>
              </div>
            ) : null}

            {file ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-base px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[11.5px] text-ink" title={file.name}>
                    {file.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    {formatBytes(file.size)} · ready to validate
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="primary" size="sm" onClick={runPreview} disabled={previewing || committing}>
                    {previewing ? 'Validating…' : preview ? 'Re-run preview' : 'Preview validation'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={removeFile} disabled={previewing || committing}>
                    Remove
                  </Button>
                </div>
              </div>
            ) : null}

            <p className="mt-3 text-[11px] leading-relaxed text-ink-3">
              Client-side checks confirm the file is a non-empty .csv within the size limit. Schema and row
              validation always run on the server. New here?{' '}
              <button
                type="button"
                onClick={runSample}
                disabled={pending !== null}
                className="text-accent underline underline-offset-2 hover:text-[#B8D4FF] disabled:opacity-50"
              >
                Load the validation sample
              </button>{' '}
              to see a file with deliberate defects, or download the template for a clean starting point.
            </p>
          </Panel>

          <Panel
            index="02"
            title="Validation preview"
            bodyClassName="p-0"
            footer="Nothing changes until you confirm the import. Preview shows at most the first rows and issues reported by the API."
          >
            {previewing ? (
              <div role="status" aria-live="polite" className="flex flex-col gap-2.5 p-4">
                <span className="sr-only">Validating file against the import schema</span>
                <SkeletonBar className="h-4 w-48" />
                <div aria-hidden="true" className="skeleton h-16 w-full rounded-xl" />
                <SkeletonBar className="w-full" />
                <SkeletonBar className="w-3/4" />
              </div>
            ) : previewError ? (
              <div className="p-4">
                <InlineNotice tone="negative" title="The file could not be previewed">
                  <p>{previewError}</p>
                </InlineNotice>
                {file ? (
                  <div className="mt-3">
                    <Button variant="secondary" size="sm" onClick={runPreview}>
                      Try preview again
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : !preview ? (
              <div className="px-4 py-7">
                <p className="ui-label text-ink-3">Awaiting file</p>
                <p className="mt-1.5 text-[13px] text-ink">
                  {file ? 'Run “Preview validation” to check this file.' : 'Select a CSV file to validate it.'}
                </p>
                <p className="mt-1.5 max-w-2xl text-[12px] leading-relaxed text-ink-2">
                  The preview reports missing or extra columns, validates every row against the nine data-quality
                  checks, computes the quality score and shows which rows would enter analytics and which would be
                  excluded.
                </p>
              </div>
            ) : (
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11.5px] text-ink" title={preview.filename}>
                      {preview.filename}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-3">{formatBytes(preview.size_bytes)}</p>
                  </div>
                  <Badge tone={preview.can_import ? 'positive' : 'negative'}>
                    {preview.can_import ? 'Ready to import' : 'Import blocked'}
                  </Badge>
                </div>

                <div className="flex flex-col gap-3 p-4">
                  {preview.blocking_errors.length > 0 || !preview.schema_valid ? (
                    <InlineNotice tone="negative" title="Blocking problems">
                      <ul className="list-disc space-y-1 pl-4">
                        {preview.blocking_errors.map((error) => (
                          <li key={error}>{error}</li>
                        ))}
                        {preview.missing_columns.length > 0 ? (
                          <li>
                            Missing columns:{' '}
                            <span className="font-mono text-[11px] text-ink">
                              {preview.missing_columns.join(', ')}
                            </span>
                          </li>
                        ) : null}
                      </ul>
                    </InlineNotice>
                  ) : null}

                  {preview.extra_columns.length > 0 ? (
                    <InlineNotice tone="warning" title="Extra columns will be ignored">
                      <p>
                        The file contains columns that are not part of the schema:{' '}
                        <span className="font-mono text-[11px] text-ink">{preview.extra_columns.join(', ')}</span>. They
                        are kept out of the imported records.
                      </p>
                    </InlineNotice>
                  ) : null}

                  <dl className="hairline-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Data rows</dt>
                      <dd className="data-num mt-1 text-[17px] text-ink">{formatNumber(preview.row_count)}</dd>
                    </div>
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Valid</dt>
                      <dd className="data-num mt-1 text-[17px] text-ink">{formatNumber(preview.valid_records)}</dd>
                    </div>
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Warnings</dt>
                      <dd className="data-num mt-1 text-[17px] text-warn">{formatNumber(preview.warning_records)}</dd>
                    </div>
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Errors excluded</dt>
                      <dd className="data-num mt-1 text-[17px] text-neg">{formatNumber(preview.error_records)}</dd>
                    </div>
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Issues</dt>
                      <dd className="data-num mt-1 text-[17px] text-ink">{formatNumber(preview.issue_count)}</dd>
                    </div>
                    <div className={SUMMARY_CELLS_CLASS}>
                      <dt className="ui-label text-ink-3">Quality score</dt>
                      <dd
                        className={cn(
                          'data-num mt-1 text-[17px]',
                          scoreTone === 'positive'
                            ? 'text-accent'
                            : scoreTone === 'warning'
                              ? 'text-warn'
                              : scoreTone === 'negative'
                                ? 'text-neg'
                                : 'text-ink',
                        )}
                      >
                        {preview.quality_score.toFixed(1)}
                        <span className="ml-1.5 font-sans text-[10.5px] text-ink-2">
                          {gradeForScore(preview.quality_score)}
                        </span>
                      </dd>
                    </div>
                  </dl>

                  {preview.preview_rows.length > 0 ? (
                    <div>
                      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="ui-label text-ink-2">Preview rows</h3>
                        <span className="text-[11px] text-ink-3">
                          Showing {preview.preview_rows.length} of {formatNumber(preview.row_count)}{' '}
                          {pluralize(preview.row_count, 'row')}
                        </span>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-line">
                        <TableShell minWidthClass="min-w-[820px]" caption="Preview of parsed rows">
                          <thead>
                            <tr>
                              <Th align="right">Row</Th>
                              <Th>Status</Th>
                              <Th>Order</Th>
                              <Th>Date</Th>
                              <Th>Product</Th>
                              <Th align="right">Qty</Th>
                              <Th align="right">Unit price</Th>
                              <Th align="right">Disc</Th>
                              <Th align="right">Revenue</Th>
                              <Th align="right">Issues</Th>
                            </tr>
                          </thead>
                          <tbody>
                            {preview.preview_rows.map((row) => (
                              <tr key={row.row} className="hover:bg-surface/40">
                                <td className={cn(TABLE_CELL_CLASS, 'text-right font-mono text-[11px] text-ink-3')}>
                                  {row.row}
                                </td>
                                <td className={TABLE_CELL_CLASS}>
                                  <StatusBadge status={row.status} />
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11px] whitespace-nowrap text-ink-2')}>
                                  {row.order_id ?? '—'}
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'font-mono text-[11px] whitespace-nowrap text-ink-2')}>
                                  {row.order_date ?? '—'}
                                </td>
                                <td className={TABLE_CELL_CLASS}>
                                  <span className="block max-w-[170px] truncate text-[12px] text-ink">
                                    {row.product_name ?? '—'}
                                  </span>
                                  <span className="block text-[11px] text-ink-3">{row.category ?? '—'}</span>
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
                                  {row.quantity !== null ? formatNumber(row.quantity) : '—'}
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
                                  {formatMoneyExact(row.unit_price)}
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink-2')}>
                                  {row.discount_pct !== null ? `${row.discount_pct.toFixed(1)}%` : '—'}
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'data-num text-right text-[11.5px] text-ink')}>
                                  {formatMoneyExact(row.revenue)}
                                </td>
                                <td className={cn(TABLE_CELL_CLASS, 'text-right')}>
                                  {row.issue_count > 0 ? (
                                    <Badge tone={row.status === 'error' ? 'negative' : 'warning'}>
                                      {row.issue_count}
                                    </Badge>
                                  ) : (
                                    <span className="font-mono text-[11px] text-ink-3">0</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </TableShell>
                      </div>
                    </div>
                  ) : null}

                  {preview.preview_issues.length > 0 ? (
                    <details className="rounded-xl border border-line bg-base">
                      <summary className="cursor-pointer list-none px-3 py-2.5 text-[12px] font-medium text-ink-2 hover:text-ink">
                        <span aria-hidden="true" className="mr-1.5 text-ink-3">
                          ▸
                        </span>
                        Detected issues · showing {preview.preview_issues.length} of {formatNumber(preview.issue_count)}
                      </summary>
                      <ul className="flex flex-col border-t border-line">
                        {preview.preview_issues.map((issue, index) => (
                          <li
                            key={`${issue.row}-${issue.code}-${issue.field}-${index}`}
                            className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-line/70 px-3 py-2 text-[12px] last:border-b-0"
                          >
                            <span className="text-[11px] text-ink-3">Row {issue.row}</span>
                            <SeverityBadge severity={issue.severity} />
                            <span className="text-[11px] text-ink-3">
                              {issue.code} · {issue.field}
                            </span>
                            <span className="w-full text-ink-2 sm:w-auto sm:flex-1">{issue.message}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="text-[11.5px] text-ink-3">No validation issues were detected in this file.</p>
                  )}

                  {commitError ? (
                    <InlineNotice tone="negative" title="Import failed">
                      {commitError}
                    </InlineNotice>
                  ) : null}

                  <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-base px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-[12px] leading-relaxed text-ink-2">
                      {preview.can_import ? (
                        <>
                          Importing replaces the active in-memory dataset.{' '}
                          <span className="text-ink">
                            {formatNumber(preview.valid_records + preview.warning_records)} eligible{' '}
                            {pluralize(preview.valid_records + preview.warning_records, 'record')}
                          </span>{' '}
                          enter analytics
                          {preview.error_records > 0
                            ? `; ${formatNumber(preview.error_records)} with errors are excluded.`
                            : '.'}
                        </>
                      ) : (
                        'Import is blocked until the schema or data problems above are resolved and the file is validated again.'
                      )}
                    </p>
                    <Button
                      variant="primary"
                      size="md"
                      onClick={runCommit}
                      disabled={!preview.can_import || committing || previewing}
                      className="shrink-0"
                    >
                      {committing
                        ? 'Importing…'
                        : `Import ${formatNumber(preview.valid_records + preview.warning_records)} eligible ${pluralize(preview.valid_records + preview.warning_records, 'record')}`}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-3 xl:col-span-4">
          <Panel
            index="03"
            title="Active dataset"
            footer="Uploads replace the active dataset in memory for this API process only. Nothing is written to disk; restarting the API restores the bundled demo."
          >
            {meta ? (
              <>
                <dl className="flex flex-col gap-2 text-[12px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">Source</dt>
                    <dd>
                      <Badge tone={meta.source === 'demo' ? 'neutral' : meta.source === 'validation_sample' ? 'warning' : 'accent'}>
                        {sourceLabel}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">Dataset</dt>
                    <dd className="truncate text-right text-ink-2" title={meta.label}>
                      {meta.label}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">File</dt>
                    <dd className="truncate text-right font-mono text-[11px] text-ink-2" title={meta.filename}>
                      {meta.filename}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">Rows</dt>
                    <dd className="font-mono text-[11px] text-ink-2 tabular-nums">{formatNumber(meta.row_count)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">Quality</dt>
                    <dd className="font-mono text-[11px] text-ink-2 tabular-nums">
                      {meta.quality_score.toFixed(1)} · {gradeForScore(meta.quality_score)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="ui-label text-ink-3">Dates</dt>
                    <dd className="font-mono text-[11px] text-ink-2">
                      {meta.date_min && meta.date_max ? formatDateRange(meta.date_min, meta.date_max) : 'No dated records'}
                    </dd>
                  </div>
                  {meta.imported_at ? (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="ui-label text-ink-3">Imported</dt>
                      <dd className="font-mono text-[11px] text-ink-2">{formatDateTime(meta.imported_at)}</dd>
                    </div>
                  ) : null}
                </dl>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={runDemo}
                    disabled={pending !== null || meta.source === 'demo'}
                    title={meta.source === 'demo' ? 'The demo dataset is already active' : 'Reload the bundled demo CSV'}
                  >
                    {pending === 'demo' ? 'Restoring…' : 'Restore demo dataset'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={runSample}
                    disabled={pending !== null || meta.source === 'validation_sample'}
                    title={
                      meta.source === 'validation_sample'
                        ? 'The validation sample is already active'
                        : 'Load the CSV with deliberate defects'
                    }
                  >
                    {pending === 'sample' ? 'Loading…' : 'Load validation sample'}
                  </Button>
                </div>
              </>
            ) : (
              <p className="font-mono text-[11px] text-ink-3">Dataset metadata unavailable. Is the API running?</p>
            )}
          </Panel>

          <Panel
            index="04"
            title="Accepted schema"
            bodyClassName="p-0"
            footer={`Header names are normalised for case, spaces and dashes. Delimiter is auto-detected (comma, semicolon, tab). Max upload: ${maxUploadMb} MB.`}
          >
            {schemaQuery.isLoading ? (
              <div role="status" aria-live="polite" className="flex flex-col gap-2.5 p-4">
                <span className="sr-only">Loading schema</span>
                {[0, 1, 2, 3, 4].map((row) => (
                  <SkeletonBar key={row} className="h-5 w-full" />
                ))}
              </div>
            ) : schemaQuery.error ? (
              <div className="p-4">
                <ErrorState
                  title="Schema unavailable"
                  message={describeError(schemaQuery.error)}
                  onRetry={schemaQuery.reload}
                />
              </div>
            ) : schema ? (
              <ul className="flex flex-col">
                {schema.columns.map((column, index) => (
                  <li
                    key={column.name}
                    className={cn('px-4 py-2.5', index > 0 && 'border-t border-line')}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <code className="font-mono text-[11.5px] font-medium text-ink">{column.name}</code>
                      <span className="flex items-center gap-1.5">
                        <Badge tone="neutral">{column.type}</Badge>
                        <Badge tone={column.required ? 'accent' : 'neutral'}>
                          {column.required ? 'Required' : 'Optional'}
                        </Badge>
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-ink-2">{column.description}</p>
                    <p className="mt-1 text-[11px] text-ink-3">
                      e.g. <span className="text-ink-2">{column.example}</span>
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>
      </div>
    </>
  );
}
