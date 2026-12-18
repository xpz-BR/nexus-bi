import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDebouncedValue, useQuery } from './hooks';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useQuery', () => {
  it('starts loading, resolves data and exposes reload', async () => {
    let call = 0;
    const fetcher = vi.fn(async () => {
      call += 1;
      return `result-${call}`;
    });
    const { result } = renderHook(() => useQuery(fetcher, ['a']));

    expect(result.current.isLoading).toBe(true);
    expect(result.current.isFetching).toBe(true);
    expect(result.current.data).toBeNull();

    await waitFor(() => expect(result.current.data).toBe('result-1'));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isFetching).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);

    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toBe('result-2'));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps previous data visible while refetching after deps change', async () => {
    const pending: Array<Deferred<string>> = [];
    const fetcher = vi.fn(() => {
      const next = deferred<string>();
      pending.push(next);
      return next.promise;
    });

    const { result, rerender } = renderHook(
      ({ key }: { key: string }) => useQuery(() => fetcher(), [key]),
      { initialProps: { key: 'first' } },
    );

    act(() => pending[0].resolve('data-1'));
    await waitFor(() => expect(result.current.data).toBe('data-1'));

    rerender({ key: 'second' });
    expect(result.current.data).toBe('data-1');
    expect(result.current.isFetching).toBe(true);
    expect(result.current.isLoading).toBe(false);

    act(() => pending[1].resolve('data-2'));
    await waitFor(() => expect(result.current.data).toBe('data-2'));
    expect(result.current.isFetching).toBe(false);
  });

  it('records errors and clears them on retry while dropping stale responses', async () => {
    const pending: Array<Deferred<string>> = [];
    const fetcher = vi.fn(() => {
      const next = deferred<string>();
      pending.push(next);
      return next.promise;
    });
    const { result } = renderHook(() => useQuery(fetcher, ['k']));

    act(() => pending[0].reject(new Error('Network down')));
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isFetching).toBe(false);
    expect(result.current.data).toBeNull();

    act(() => result.current.reload());
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(true);

    act(() => pending[1].resolve('recovered'));
    await waitFor(() => expect(result.current.data).toBe('recovered'));
    expect(result.current.error).toBeNull();
  });

  it('aborts in-flight requests when deps change and stays idle when disabled', async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => undefined);
    });

    const { result, rerender, unmount } = renderHook(
      ({ key, enabled }: { key: string; enabled: boolean }) => useQuery((signal) => fetcher(signal), [key], { enabled }),
      { initialProps: { key: 'a', enabled: true } },
    );

    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    rerender({ key: 'b', enabled: true });
    expect(signals[0].aborted).toBe(true);
    expect(signals).toHaveLength(2);

    rerender({ key: 'b', enabled: false });
    expect(signals[1].aborted).toBe(true);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isFetching).toBe(false);

    unmount();
  });

  it('does not call the fetcher while disabled', () => {
    const fetcher = vi.fn(async () => 'never');
    const { result } = renderHook(() => useQuery(fetcher, ['x'], { enabled: false }));
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ data: null, isLoading: false, isFetching: false });
  });
});

describe('useDebouncedValue', () => {
  it('only publishes the latest value after the delay', () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 300), {
        initialProps: { value: 'a' },
      });
      expect(result.current).toBe('a');

      rerender({ value: 'ab' });
      expect(result.current).toBe('a');
      act(() => vi.advanceTimersByTime(200));
      expect(result.current).toBe('a');

      rerender({ value: 'abc' });
      act(() => vi.advanceTimersByTime(299));
      expect(result.current).toBe('a');
      act(() => vi.advanceTimersByTime(1));
      expect(result.current).toBe('abc');
    } finally {
      vi.useRealTimers();
    }
  });
});
