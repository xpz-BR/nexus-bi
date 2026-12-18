import { describe, expect, it } from 'vitest';
import {
  DASH,
  deltaTone,
  formatBytes,
  formatCompactMoney,
  formatCompactNumber,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  formatPercent,
  formatSignedMoney,
  gradeForScore,
  gradeTone,
  pluralize,
} from './format';

describe('formatMoney / formatNumber', () => {
  it('formats USD with zero decimals by default and exact cents when asked', () => {
    expect(formatMoney(1274816.67)).toBe('$1,274,817');
    expect(formatMoneyExact(862.62)).toBe('$862.62');
    expect(formatMoney(0)).toBe('$0');
  });

  it('renders a dash for null, undefined and non-finite values', () => {
    expect(formatMoney(null)).toBe(DASH);
    expect(formatMoney(Number.NaN)).toBe(DASH);
    expect(formatNumber(undefined)).toBe(DASH);
    expect(formatPercent(null)).toBe(DASH);
    expect(formatCompactMoney(null)).toBe(DASH);
  });

  it('normalises negative zero', () => {
    expect(formatMoney(-0)).toBe('$0');
    expect(formatNumber(-0)).toBe('0');
  });

  it('formats signed money with explicit + and -', () => {
    expect(formatSignedMoney(72318.8)).toBe('+$72,319');
    expect(formatSignedMoney(-44.93, 2)).toBe('-$44.93');
    expect(formatSignedMoney(0)).toBe('$0');
  });

  it('formats signed and unsigned percentages rounded to one decimal', () => {
    expect(formatPercent(21.74)).toBe('21.7%');
    expect(formatPercent(21.74, { signed: true })).toBe('+21.7%');
    expect(formatPercent(-5, { signed: true })).toBe('-5.0%');
    expect(formatPercent(0.0001)).toBe('0.0%');
    expect(formatPercent(12.34, { decimals: 2 })).toBe('12.34%');
  });

  it('formats compact money and counts for chart axes', () => {
    expect(formatCompactMoney(1274816.67)).toBe('$1.3M');
    expect(formatCompactMoney(406295.93)).toBe('$406k');
    expect(formatCompactMoney(999)).toBe('$999');
    expect(formatCompactMoney(-34000)).toBe('-$34k');
    expect(formatCompactNumber(1500)).toBe('1.5k');
    expect(formatCompactNumber(1000)).toBe('1k');
    expect(formatCompactNumber(2366)).toBe('2.4k');
    expect(formatCompactNumber(999)).toBe('999');
  });
});

describe('date formatting', () => {
  it('formats ISO dates without timezone drift', () => {
    expect(formatDate('2025-12-31', 'long')).toBe('Dec 31, 2025');
    expect(formatDate('2025-12-31', 'medium')).toBe('Dec 31, 2025');
    expect(formatDate('2025-12-31', 'short')).toBe('Dec 31');
    expect(formatDate('2025-01-01', 'medium')).toBe('Jan 1, 2025');
    expect(formatDate(null)).toBe(DASH);
    expect(formatDate('not-a-date')).toBe('not-a-date');
  });

  it('formats a same-year range once and a cross-year range twice', () => {
    expect(formatDateRange('2025-10-03', '2025-12-31')).toBe('Oct 3 – Dec 31, 2025');
    expect(formatDateRange('2024-12-20', '2025-01-05')).toBe('Dec 20, 2024 – Jan 5, 2025');
    expect(formatDateRange(null, '2025-01-05')).toBe(DASH);
  });

  it('formats timestamps and byte sizes', () => {
    expect(formatDateTime(null)).toBe(DASH);
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
    expect(formatDateTime('2026-12-17T10:00:00Z')).toMatch(/2026/);
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
    expect(formatBytes(null)).toBe(DASH);
  });
});

describe('tone & grading helpers', () => {
  it('maps delta signs to semantic tones', () => {
    expect(deltaTone(1.2)).toBe('positive');
    expect(deltaTone(-0.1)).toBe('negative');
    expect(deltaTone(0)).toBe('neutral');
    expect(deltaTone(null)).toBe('neutral');
    expect(deltaTone(Number.NaN)).toBe('neutral');
  });

  it('derives grades from score bands matching the backend', () => {
    expect(gradeForScore(100)).toBe('Excellent');
    expect(gradeForScore(95)).toBe('Excellent');
    expect(gradeForScore(94.9)).toBe('Good');
    expect(gradeForScore(85)).toBe('Good');
    expect(gradeForScore(84.9)).toBe('Fair');
    expect(gradeForScore(75.8)).toBe('Fair');
    expect(gradeForScore(70)).toBe('Fair');
    expect(gradeForScore(69.9)).toBe('Poor');
    expect(gradeForScore(0)).toBe('Poor');
  });

  it('maps grades to badge tones', () => {
    expect(gradeTone('Excellent')).toBe('positive');
    expect(gradeTone('Good')).toBe('positive');
    expect(gradeTone('Fair')).toBe('warning');
    expect(gradeTone('Poor')).toBe('negative');
    expect(gradeTone('unknown')).toBe('neutral');
  });

  it('pluralizes counts', () => {
    expect(pluralize(1, 'record')).toBe('record');
    expect(pluralize(0, 'record')).toBe('records');
    expect(pluralize(2, 'entry', 'entries')).toBe('entries');
  });
});
