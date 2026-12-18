import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  DEFAULT_PRESET,
  inclusiveDays,
  resolvePreset,
  type PresetId,
} from '../lib/dates';
import type { DatasetMeta, FilterParams, ProductOption } from '../types/api';

interface FilterState {
  preset: PresetId;
  start: string;
  end: string;
  category: string;
  product: string;
}

interface FiltersContextValue {
  meta: DatasetMeta;
  preset: PresetId;
  start: string;
  end: string;
  category: string;
  product: string;
  filters: FilterParams;
  /** Stable primitive key representing the active filter combination. */
  queryKey: string;
  days: number;
  hasDatedRecords: boolean;
  productOptions: ProductOption[];
  hasActiveFilters: boolean;
  setPreset: (preset: PresetId) => void;
  setRange: (partial: { start?: string; end?: string }) => void;
  setCategory: (category: string) => void;
  setProduct: (product: string) => void;
  resetFilters: () => void;
}

const FiltersContext = createContext<FiltersContextValue | null>(null);

function clamp(iso: string, min: string, max: string): string {
  if (iso < min) return min;
  if (iso > max) return max;
  return iso;
}

function boundsOf(meta: DatasetMeta): { min: string; max: string } | null {
  if (!meta.date_min || !meta.date_max) return null;
  return { min: meta.date_min, max: meta.date_max };
}

function defaultRange(meta: DatasetMeta): { start: string; end: string } {
  const bounds = boundsOf(meta);
  if (!bounds) return { start: '', end: '' };
  return resolvePreset(DEFAULT_PRESET, bounds.min, bounds.max);
}

function productsForCategory(meta: DatasetMeta, category: string): ProductOption[] {
  if (!category) return meta.products;
  return meta.products.filter((option) => option.category === category);
}

export function FiltersProvider({ meta, children }: { meta: DatasetMeta; children: ReactNode }) {
  const [state, setState] = useState<FilterState>(() => ({
    preset: DEFAULT_PRESET,
    ...defaultRange(meta),
    category: '',
    product: '',
  }));

  const bounds = useMemo(() => boundsOf(meta), [meta]);

  const setPreset = useCallback(
    (preset: PresetId) => {
      setState((previous) => {
        if (preset === 'custom') return { ...previous, preset };
        if (!bounds) return { ...previous, preset };
        return { ...previous, preset, ...resolvePreset(preset, bounds.min, bounds.max) };
      });
    },
    [bounds],
  );

  const setRange = useCallback(
    (partial: { start?: string; end?: string }) => {
      if (!bounds) return;
      setState((previous) => {
        let start = clamp(partial.start ?? previous.start, bounds.min, bounds.max);
        let end = clamp(partial.end ?? previous.end, bounds.min, bounds.max);
        if (start > end) {
          if (partial.start !== undefined) end = start;
          else start = end;
        }
        return { ...previous, preset: 'custom', start, end };
      });
    },
    [bounds],
  );

  const setCategory = useCallback(
    (category: string) => {
      setState((previous) => {
        const allowed = productsForCategory(meta, category);
        const productStillValid =
          !previous.product || allowed.some((option) => option.product_id === previous.product);
        return {
          ...previous,
          category,
          product: productStillValid ? previous.product : '',
        };
      });
    },
    [meta],
  );

  const setProduct = useCallback(
    (product: string) => {
      setState((previous) => {
        if (!product) return { ...previous, product: '' };
        const option = meta.products.find((item) => item.product_id === product);
        if (previous.category && option && option.category !== previous.category) {
          return { ...previous, product, category: '' };
        }
        return { ...previous, product };
      });
    },
    [meta],
  );

  const resetFilters = useCallback(() => {
    setState(() => ({
      preset: DEFAULT_PRESET,
      ...defaultRange(meta),
      category: '',
      product: '',
    }));
  }, [meta]);

  const value = useMemo<FiltersContextValue>(() => {
    const filters: FilterParams = {};
    if (state.start) filters.start = state.start;
    if (state.end) filters.end = state.end;
    if (state.category) filters.category = state.category;
    if (state.product) filters.product = state.product;
    const productOptions = productsForCategory(meta, state.category);
    const initial = defaultRange(meta);
    const rangeIsDefault = state.start === initial.start && state.end === initial.end;
    return {
      meta,
      preset: state.preset,
      start: state.start,
      end: state.end,
      category: state.category,
      product: state.product,
      filters,
      queryKey: `${state.start}|${state.end}|${state.category}|${state.product}`,
      days: state.start && state.end ? inclusiveDays(state.start, state.end) : 0,
      hasDatedRecords: bounds !== null,
      productOptions,
      hasActiveFilters:
        state.preset === 'custom'
          ? true
          : state.preset !== DEFAULT_PRESET || Boolean(state.category) || Boolean(state.product) || !rangeIsDefault,
      setPreset,
      setRange,
      setCategory,
      setProduct,
      resetFilters,
    };
  }, [meta, state, bounds, setPreset, setRange, setCategory, setProduct, resetFilters]);

  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>;
}

export function useFilters(): FiltersContextValue {
  const context = useContext(FiltersContext);
  if (!context) throw new Error('useFilters must be used inside FiltersProvider');
  return context;
}
