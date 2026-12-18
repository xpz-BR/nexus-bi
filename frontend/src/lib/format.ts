/** Display formatters. Every number shown in the UI is formatted here. */

export const DASH = '—';

function isBlank(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

export function formatMoney(value: number | null | undefined, decimals = 0): string {
  if (isBlank(value)) return DASH;
  const safe = Object.is(value, -0) ? 0 : value;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatMoneyExact(value: number | null | undefined): string {
  return formatMoney(value, 2);
}

export function formatSignedMoney(value: number | null | undefined, decimals = 0): string {
  if (isBlank(value)) return DASH;
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${formatMoney(Math.abs(value), decimals)}`;
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (isBlank(value)) return DASH;
  const safe = Object.is(value, -0) ? 0 : value;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatPercent(
  value: number | null | undefined,
  options: { signed?: boolean; decimals?: number } = {},
): string {
  if (isBlank(value)) return DASH;
  const { signed = false, decimals = 1 } = options;
  const safe = Object.is(value, -0) || Math.abs(value) < 0.05 * 10 ** -decimals ? 0 : value;
  const sign = safe > 0 ? (signed ? '+' : '') : safe < 0 ? '-' : '';
  return `${sign}${Math.abs(safe).toFixed(decimals)}%`;
}

function trimZero(value: number, decimals: number): string {
  return value.toFixed(decimals).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function formatCompactMoney(value: number | null | undefined): string {
  if (isBlank(value)) return DASH;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}$${trimZero(abs / 1_000_000, 1)}M`;
  if (abs >= 1_000) return `${sign}$${trimZero(abs / 1_000, 0)}k`;
  return `${sign}$${trimZero(abs, 0)}`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (isBlank(value)) return DASH;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}${trimZero(abs / 1_000_000, 1)}M`;
  if (abs >= 1_000) return `${sign}${trimZero(abs / 1_000, 1)}k`;
  return `${sign}${trimZero(abs, 0)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function formatDate(iso: string | null | undefined, style: 'long' | 'medium' | 'short' = 'medium'): string {
  if (!iso) return DASH;
  const parts = parseIsoParts(iso);
  if (!parts) return iso;
  const { year, month, day } = parts;
  const monthLabel = MONTHS[month - 1] ?? '';
  if (style === 'long') return `${monthLabel} ${day}, ${year}`;
  if (style === 'short') return `${monthLabel} ${day}`;
  return `${monthLabel} ${day}, ${year}`;
}

export function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return DASH;
  const startParts = parseIsoParts(start);
  const endParts = parseIsoParts(end);
  if (!startParts || !endParts) return `${start} – ${end}`;
  const startLabel = formatDate(start, 'medium');
  if (startParts.year === endParts.year) {
    return `${formatDate(start, 'short')} – ${formatDate(end, 'medium')}`;
  }
  return `${startLabel} – ${formatDate(end, 'medium')}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (isBlank(bytes)) return DASH;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

export type Tone = 'positive' | 'negative' | 'warning' | 'neutral';

export function deltaTone(delta: number | null | undefined): Tone {
  if (delta === null || delta === undefined || !Number.isFinite(delta) || delta === 0) return 'neutral';
  return delta > 0 ? 'positive' : 'negative';
}

export function gradeForScore(score: number): string {
  if (score >= 95) return 'Excellent';
  if (score >= 85) return 'Good';
  if (score >= 70) return 'Fair';
  return 'Poor';
}

export function gradeTone(grade: string): Tone {
  switch (grade.toLowerCase()) {
    case 'excellent':
    case 'good':
      return 'positive';
    case 'fair':
      return 'warning';
    case 'poor':
      return 'negative';
    default:
      return 'neutral';
  }
}
