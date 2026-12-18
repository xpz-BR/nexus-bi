/**
 * Thin fetch wrapper around the NEXUS API.
 *
 * All non-2xx responses use the backend error envelope
 * `{ "error": { "code", "message", "details" } }` and are surfaced as
 * `ApiClientError`. Aborted requests rethrow the original AbortError so query
 * hooks can ignore them.
 */

const DEFAULT_BASE_URL = 'http://localhost:8000';

export type QueryValue = string | number | boolean | null | undefined;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details ?? null;
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && error.name === 'AbortError';
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  const raw = configured || DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export function buildApiUrl(path: string, query?: Record<string, QueryValue>): string {
  const base = getApiBaseUrl();
  const root = base.endsWith('/api') ? base : `${base}/api`;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const search = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      search.append(key, String(value));
    }
  }
  const qs = search.toString();
  return `${root}${normalizedPath}${qs ? `?${qs}` : ''}`;
}

function describeDetails(details: unknown): string | null {
  if (Array.isArray(details) && details.length > 0) {
    const first = details[0] as { field?: string; message?: string };
    if (first && typeof first === 'object' && typeof first.message === 'string') {
      return first.field ? `${first.field}: ${first.message}` : first.message;
    }
  }
  return null;
}

export function describeError(error: unknown): string {
  if (error instanceof ApiClientError) {
    const detail = error.status === 422 ? describeDetails(error.details) : null;
    return detail ? `${error.message} (${detail})` : error.message;
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, QueryValue>;
  body?: FormData;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, signal } = options;
  const url = buildApiUrl(path, query);
  const base = getApiBaseUrl();

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      body,
      signal,
      headers: {
        Accept: 'application/json',
      },
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiClientError(
      0,
      'network_error',
      `Cannot reach the NEXUS API at ${base}. Check that the backend is running and that VITE_API_BASE_URL is correct.`,
    );
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          'http_error',
          `The API returned an unexpected ${response.status} response.`,
        );
      }
      throw new ApiClientError(
        response.status,
        'invalid_response',
        'The API returned a response that was not valid JSON.',
      );
    }
  }

  if (!response.ok) {
    const envelope = payload as { error?: { code?: string; message?: string; details?: unknown } } | null;
    const detail = envelope?.error;
    throw new ApiClientError(
      response.status,
      detail?.code ?? 'http_error',
      detail?.message ?? `The request failed with status ${response.status}.`,
      detail?.details,
    );
  }

  return payload as T;
}
