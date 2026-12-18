import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { demoMeta, sampleMeta } from '../test/fixtures';
import type { DatasetMeta } from '../types/api';
import { FiltersProvider, useFilters } from './FiltersContext';

function wrapperFor(meta: DatasetMeta) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <FiltersProvider meta={meta}>{children}</FiltersProvider>;
  };
}

describe('FiltersContext', () => {
  it('defaults to the last 90 days ending on the dataset max date', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(demoMeta) });
    expect(result.current.preset).toBe('last_90');
    expect(result.current.start).toBe('2025-10-03');
    expect(result.current.end).toBe('2025-12-31');
    expect(result.current.days).toBe(90);
    expect(result.current.filters).toEqual({ start: '2025-10-03', end: '2025-12-31' });
    expect(result.current.queryKey).toBe('2025-10-03|2025-12-31||');
    expect(result.current.hasActiveFilters).toBe(false);
    expect(result.current.hasDatedRecords).toBe(true);
    expect(result.current.productOptions).toHaveLength(demoMeta.products.length);
  });

  it('resolves presets against dataset bounds and updates the query key', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(demoMeta) });

    act(() => result.current.setPreset('last_30'));
    expect(result.current.start).toBe('2025-12-02');
    expect(result.current.end).toBe('2025-12-31');
    expect(result.current.days).toBe(30);
    expect(result.current.hasActiveFilters).toBe(true);

    act(() => result.current.setPreset('full'));
    expect(result.current.start).toBe('2025-01-01');
    expect(result.current.end).toBe('2025-12-31');
    expect(result.current.hasActiveFilters).toBe(true);

    act(() => result.current.resetFilters());
    expect(result.current.preset).toBe('last_90');
    expect(result.current.hasActiveFilters).toBe(false);
  });

  it('treats choosing the default window as a preset as inactive', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(sampleMeta) });
    expect(result.current.start).toBe('2025-01-01');
    expect(result.current.end).toBe('2025-01-29');

    act(() => result.current.setPreset('last_90'));
    expect(result.current.preset).toBe('last_90');
    expect(result.current.hasActiveFilters).toBe(false);

    act(() => result.current.setPreset('last_30'));
    expect(result.current.preset).toBe('last_30');
    expect(result.current.start).toBe('2025-01-01');
    expect(result.current.hasActiveFilters).toBe(true);
  });

  it('clamps custom ranges and keeps start <= end', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(demoMeta) });

    act(() => result.current.setRange({ start: '2024-01-01' }));
    expect(result.current.start).toBe('2025-01-01');
    expect(result.current.end).toBe('2025-12-31');
    expect(result.current.preset).toBe('custom');
    expect(result.current.hasActiveFilters).toBe(true);

    act(() => result.current.setRange({ start: '2026-06-01' }));
    expect(result.current.start).toBe('2025-12-31');
    expect(result.current.end).toBe('2025-12-31');

    act(() => result.current.setRange({ end: '2025-01-01' }));
    expect(result.current.start).toBe('2025-01-01');
    expect(result.current.end).toBe('2025-01-01');
    expect(result.current.days).toBe(1);

    act(() => result.current.setRange({ end: '2030-01-01' }));
    expect(result.current.end).toBe('2025-12-31');
  });

  it('clears a product that is incompatible with the newly selected category', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(demoMeta) });

    act(() => result.current.setCategory('Computers'));
    expect(result.current.productOptions.map((option) => option.product_id)).toEqual(['P-1001', 'P-1002']);

    act(() => result.current.setProduct('P-1001'));
    expect(result.current.filters).toMatchObject({ category: 'Computers', product: 'P-1001' });

    act(() => result.current.setCategory('Audio'));
    expect(result.current.category).toBe('Audio');
    expect(result.current.product).toBe('');
    expect(result.current.productOptions.map((option) => option.product_id)).toEqual(['P-2001']);

    act(() => result.current.setCategory(''));
    expect(result.current.productOptions).toHaveLength(demoMeta.products.length);
  });

  it('clears the category when a product from another category is chosen', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(demoMeta) });

    act(() => result.current.setCategory('Audio'));
    act(() => result.current.setProduct('P-1001'));
    expect(result.current.product).toBe('P-1001');
    expect(result.current.category).toBe('');
    expect(result.current.filters).toEqual({
      start: '2025-10-03',
      end: '2025-12-31',
      product: 'P-1001',
    });

    act(() => result.current.setProduct(''));
    expect(result.current.product).toBe('');
  });

  it('handles datasets without dated records', () => {
    const undated: DatasetMeta = {
      ...demoMeta,
      date_min: null,
      date_max: null,
      source: 'imported',
    };
    const { result } = renderHook(() => useFilters(), { wrapper: wrapperFor(undated) });
    expect(result.current.hasDatedRecords).toBe(false);
    expect(result.current.start).toBe('');
    expect(result.current.end).toBe('');
    expect(result.current.days).toBe(0);
    expect(result.current.filters).toEqual({});
    expect(result.current.hasActiveFilters).toBe(false);

    act(() => result.current.setPreset('last_30'));
    expect(result.current.preset).toBe('last_30');
    expect(result.current.start).toBe('');
    act(() => result.current.setRange({ start: '2025-01-01' }));
    expect(result.current.start).toBe('');
  });

  it('throws when used outside the provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useFilters())).toThrow('useFilters must be used inside FiltersProvider');
    consoleError.mockRestore();
  });
});
