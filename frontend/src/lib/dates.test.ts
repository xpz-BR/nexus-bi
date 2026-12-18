import { describe, expect, it } from 'vitest';
import {
  addDays,
  inclusiveDays,
  isValidIsoDate,
  parseIsoDate,
  presetLabel,
  resolvePreset,
  shiftMonths,
} from './dates';

describe('ISO calendar helpers', () => {
  it('validates real calendar dates, including leap years', () => {
    expect(parseIsoDate('2025-12-31')).toEqual({ year: 2025, month: 12, day: 31 });
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseIsoDate('2025-02-29')).toBeNull();
    expect(parseIsoDate('2025-02-30')).toBeNull();
    expect(parseIsoDate('2025-13-01')).toBeNull();
    expect(parseIsoDate('2025-1-1')).toBeNull();
    expect(isValidIsoDate('2025-01-01')).toBe(true);
    expect(isValidIsoDate('nope')).toBe(false);
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2025-10-03', -89)).toBe('2025-07-06');
  });

  it('shifts months and clamps the day to the target month length', () => {
    expect(shiftMonths('2025-03-31', -1)).toBe('2025-02-28');
    expect(shiftMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(shiftMonths('2025-01-15', -1)).toBe('2024-12-15');
    expect(shiftMonths('2025-08-31', 6)).toBe('2026-02-28');
    expect(shiftMonths('2025-12-31', -12)).toBe('2024-12-31');
  });

  it('counts inclusive days and returns 0 for reversed ranges', () => {
    expect(inclusiveDays('2025-01-01', '2025-01-01')).toBe(1);
    expect(inclusiveDays('2025-01-01', '2025-01-02')).toBe(2);
    expect(inclusiveDays('2025-01-01', '2025-12-31')).toBe(365);
    expect(inclusiveDays('2025-12-31', '2025-01-01')).toBe(0);
  });
});

describe('resolvePreset', () => {
  const min = '2025-01-01';
  const max = '2025-12-31';

  it('resolves windows ending on the dataset max date', () => {
    expect(resolvePreset('last_30', min, max)).toEqual({ start: '2025-12-02', end: max });
    expect(resolvePreset('last_90', min, max)).toEqual({ start: '2025-10-03', end: max });
    expect(resolvePreset('last_6m', min, max)).toEqual({ start: '2025-07-01', end: max });
    expect(resolvePreset('last_12m', min, max)).toEqual({ start: '2025-01-01', end: max });
    expect(resolvePreset('ytd', min, max)).toEqual({ start: '2025-01-01', end: max });
    expect(resolvePreset('full', min, max)).toEqual({ start: min, end: max });
  });

  it('produces the expected inclusive day counts', () => {
    expect(inclusiveDays(resolvePreset('last_30', min, max).start, max)).toBe(30);
    expect(inclusiveDays(resolvePreset('last_90', min, max).start, max)).toBe(90);
    expect(inclusiveDays(resolvePreset('last_6m', min, max).start, max)).toBe(184);
    expect(inclusiveDays(resolvePreset('ytd', min, max).start, max)).toBe(365);
  });

  it('clamps the start to the dataset minimum for short datasets', () => {
    const lateMin = '2025-01-01';
    const lateMax = '2025-01-29';
    expect(resolvePreset('last_90', lateMin, lateMax)).toEqual({ start: '2025-01-01', end: lateMax });
    expect(resolvePreset('last_30', lateMin, lateMax)).toEqual({ start: '2025-01-01', end: lateMax });
    expect(resolvePreset('last_6m', lateMin, lateMax)).toEqual({ start: '2025-01-01', end: lateMax });
    expect(resolvePreset('last_12m', lateMin, lateMax)).toEqual({ start: '2025-01-01', end: lateMax });
    expect(resolvePreset('last_30', '2025-03-01', '2025-03-10')).toEqual({ start: '2025-03-01', end: '2025-03-10' });
    expect(resolvePreset('ytd', '2025-03-01', '2025-03-10')).toEqual({ start: '2025-03-01', end: '2025-03-10' });
  });

  it('resolves YTD from the max date year for cross-year datasets', () => {
    expect(resolvePreset('ytd', '2023-06-01', '2025-03-15')).toEqual({ start: '2025-01-01', end: '2025-03-15' });
  });

  it('labels presets', () => {
    expect(presetLabel('last_90')).toBe('Last 90 days');
    expect(presetLabel('custom')).toBe('Custom range');
  });
});
