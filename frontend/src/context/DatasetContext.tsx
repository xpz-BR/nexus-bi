import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { describeError } from '../api/client';
import { api } from '../api/endpoints';
import type { DatasetActionResponse, DatasetMeta } from '../types/api';

export interface Notice {
  tone: 'positive' | 'negative' | 'neutral';
  message: string;
}

interface DatasetContextValue {
  meta: DatasetMeta | null;
  loading: boolean;
  error: string | null;
  /** Increments whenever the active dataset is replaced or reset, keying filtered views. */
  version: number;
  refresh: () => void;
  loadSample: () => Promise<DatasetActionResponse | null>;
  restoreDemo: () => Promise<DatasetActionResponse | null>;
  applyImported: (meta: DatasetMeta, message: string) => void;
  notice: Notice | null;
  notify: (notice: Notice) => void;
  dismissNotice: () => void;
}

const DatasetContext = createContext<DatasetContextValue | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<DatasetMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
    }
  }, []);

  const notify = useCallback(
    (next: Notice) => {
      clearNoticeTimer();
      setNotice(next);
      noticeTimer.current = window.setTimeout(() => {
        setNotice(null);
        noticeTimer.current = null;
      }, 7000);
    },
    [clearNoticeTimer],
  );

  const dismissNotice = useCallback(() => {
    clearNoticeTimer();
    setNotice(null);
  }, [clearNoticeTimer]);

  useEffect(() => clearNoticeTimer, [clearNoticeTimer]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api
      .getDataset(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setMeta(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeError(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadNonce]);

  const refresh = useCallback(() => setReloadNonce((value) => value + 1), []);

  const runAction = useCallback(
    async (action: () => Promise<DatasetActionResponse>): Promise<DatasetActionResponse | null> => {
      try {
        const response = await action();
        setMeta(response.dataset);
        setVersion((value) => value + 1);
        setError(null);
        notify({ tone: 'positive', message: response.message });
        return response;
      } catch (cause) {
        notify({ tone: 'negative', message: describeError(cause) });
        return null;
      }
    },
    [notify],
  );

  const loadSample = useCallback(() => runAction(() => api.loadSample()), [runAction]);
  const restoreDemo = useCallback(() => runAction(() => api.resetDataset()), [runAction]);

  const applyImported = useCallback(
    (nextMeta: DatasetMeta, message: string) => {
      setMeta(nextMeta);
      setVersion((value) => value + 1);
      setError(null);
      notify({ tone: 'positive', message });
    },
    [notify],
  );

  const value = useMemo<DatasetContextValue>(
    () => ({
      meta,
      loading,
      error,
      version,
      refresh,
      loadSample,
      restoreDemo,
      applyImported,
      notice,
      notify,
      dismissNotice,
    }),
    [
      meta,
      loading,
      error,
      version,
      refresh,
      loadSample,
      restoreDemo,
      applyImported,
      notice,
      notify,
      dismissNotice,
    ],
  );

  return <DatasetContext.Provider value={value}>{children}</DatasetContext.Provider>;
}

export function useDataset(): DatasetContextValue {
  const context = useContext(DatasetContext);
  if (!context) throw new Error('useDataset must be used inside DatasetProvider');
  return context;
}
