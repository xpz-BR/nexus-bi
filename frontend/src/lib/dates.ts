/**
 * Calendar-date helpers that work on ISO strings (YYYY-MM-DD) in UTC so the
 * browser timezone can never shift a business day.
 */

export type PresetId = 'last_30' | 'last_90' | 'last_6m' | 'last_12m' | 'ytd' | 'full' | 'custom';

export interface DateRange {
  start: string;
  end: string;
}

export interface PresetDefinition {
  id: Exclude<PresetId, 'custom'>;
  label: string;
  short: string;
  description: string;
}

export const PRESETS: PresetDefinition[] = [
  { id: 'last_30', label: 'Last 30 days', short: '30D', description: '30 days ending on the latest date in the dataset' },
  { id: 'last_90', label: 'Last 90 days', short: '90D', description: '90 days ending on the latest date in the dataset' },
  { id: 'last_6m', label: 'Last 6 months', short: '6M', description: '6 calendar months ending on the latest date in the dataset' },
  { id: 'last_12m', label: 'Last 12 months', short: '12M', description: '12 calendar months ending on the latest date in the dataset' },
  { id: 'ytd', label: 'Year to date', short: 'YTD', description: 'January 1 of the latest year through the latest date' },
  { id: 'full', label: 'Full dataset', short: 'FULL', description: 'Every dated record in the dataset' },
];

export const DEFAULT_PRESET: Exclude<PresetId, 'custom'> = 'last_90';

export function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toIsoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function fromIso(iso: string): Date {
  const parts = parseIsoDate(iso);
  if (!parts) throw new Error(`Invalid ISO date: ${iso}`);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

export function isValidIsoDate(iso: string): boolean {
  return parseIsoDate(iso) !== null;
}

export function addDays(iso: string, amount: number): string {
  const date = fromIso(iso);
  date.setUTCDate(date.getUTCDate() + amount);
  return toIsoDate(date);
}

/** Shift by calendar months, clamping the day to the target month's length. */
export function shiftMonths(iso: string, months: number): string {
  const { year, month, day } = parseIsoDate(iso) ?? { year: 1970, month: 1, day: 1 };
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total - targetYear * 12; // 0-based
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${targetYear}-${pad(targetMonth + 1)}-${pad(clampedDay)}`;
}

/** Inclusive day count between two ISO dates. Returns 0 when end < start. */
export function inclusiveDays(start: string, end: string): number {
  const a = fromIso(start).getTime();
  const b = fromIso(end).getTime();
  if (b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

function clampToBounds(iso: string, min: string, max: string): string {
  if (iso < min) return min;
  if (iso > max) return max;
  return iso;
}

/**
 * Resolve a preset against the active dataset's dated bounds. The window
 * always ends on `dateMax` so presets stay meaningful for any imported file.
 */
export function resolvePreset(
  preset: Exclude<PresetId, 'custom'>,
  dateMin: string,
  dateMax: string,
): DateRange {
  let start = dateMin;
  switch (preset) {
    case 'last_30':
      start = addDays(dateMax, -29);
      break;
    case 'last_90':
      start = addDays(dateMax, -89);
      break;
    case 'last_6m':
      start = addDays(shiftMonths(dateMax, -6), 1);
      break;
    case 'last_12m':
      start = addDays(shiftMonths(dateMax, -12), 1);
      break;
    case 'ytd':
      start = `${parseIsoDate(dateMax)?.year ?? 1970}-01-01`;
      break;
    case 'full':
      start = dateMin;
      break;
  }
  return { start: clampToBounds(start, dateMin, dateMax), end: dateMax };
}

export function presetLabel(preset: PresetId): string {
  if (preset === 'custom') return 'Custom range';
  return PRESETS.find((item) => item.id === preset)?.label ?? 'Custom range';
}
