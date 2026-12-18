import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  apiRequest,
  buildApiUrl,
  describeError,
  getApiBaseUrl,
  isAbortError,
} from './client';

function fakeResponse(
  status: number,
  body: string,
  ok = status >= 200 && status < 300,
): Response {
  return {
    ok,
    status,
    text: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('URL building', () => {
  it('defaults to localhost:8000 and appends /api', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    expect(getApiBaseUrl()).toBe('http://localhost:8000');
    expect(buildApiUrl('/overview')).toBe('http://localhost:8000/api/overview');
  });

  it('normalises trailing slashes and avoids duplicating /api', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://nexus.example.com/');
    expect(buildApiUrl('/health')).toBe('https://nexus.example.com/api/health');
    vi.stubEnv('VITE_API_BASE_URL', 'https://nexus.example.com/api/');
    expect(buildApiUrl('overview')).toBe('https://nexus.example.com/api/overview');
  });

  it('serialises defined query values and drops empty ones', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8000');
    const url = buildApiUrl('/transactions', {
      start: '2025-10-03',
      end: '2025-12-31',
      category: '',
      product: undefined,
      page: 2,
      page_size: 25,
      status: 'all',
      zero: 0,
      flag: false,
    });
    expect(url).toBe(
      'http://localhost:8000/api/transactions?start=2025-10-03&end=2025-12-31&page=2&page_size=25&status=all&zero=0&flag=false',
    );
    expect(buildApiUrl('/dataset', {})).toBe('http://localhost:8000/api/dataset');
  });
});

describe('apiRequest', () => {
  it('returns parsed JSON on success and passes method, body and signal', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(200, JSON.stringify({ status: 'ok' })));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const result = await apiRequest<{ status: string }>('/health', { signal: controller.signal });
    expect(result).toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/api/health');
    expect(init.method).toBe('GET');
    expect(init.signal).toBe(controller.signal);
    expect(init.headers).toEqual({ Accept: 'application/json' });
  });

  it('surfaces the backend error envelope with code, message and details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        fakeResponse(
          422,
          JSON.stringify({
            error: {
              code: 'validation_error',
              message: 'Request validation failed.',
              details: [{ field: 'start', message: 'Invalid date' }],
            },
          }),
        ),
      ),
    );
    const failure = await apiRequest('/overview').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiClientError);
    const apiError = failure as ApiClientError;
    expect(apiError.status).toBe(422);
    expect(apiError.code).toBe('validation_error');
    expect(apiError.message).toBe('Request validation failed.');
    expect(apiError.details).toEqual([{ field: 'start', message: 'Invalid date' }]);
    expect(describeError(apiError)).toBe('Request validation failed. (start: Invalid date)');
  });

  it('falls back to a generic message when the error envelope is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => fakeResponse(500, '')));
    const failure = (await apiRequest('/dataset').catch((error: unknown) => error)) as ApiClientError;
    expect(failure.status).toBe(500);
    expect(failure.code).toBe('http_error');
    expect(failure.message).toBe('The request failed with status 500.');
  });

  it('reports non-JSON error and success responses distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => fakeResponse(502, '<html>Bad gateway</html>')));
    const badGateway = (await apiRequest('/health').catch((error: unknown) => error)) as ApiClientError;
    expect(badGateway.code).toBe('http_error');
    expect(badGateway.message).toContain('unexpected 502 response');

    vi.stubGlobal('fetch', vi.fn(async () => fakeResponse(200, '<html>not json</html>')));
    const badJson = (await apiRequest('/health').catch((error: unknown) => error)) as ApiClientError;
    expect(badJson.status).toBe(200);
    expect(badJson.code).toBe('invalid_response');
  });

  it('turns a network failure into an actionable ApiClientError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const failure = (await apiRequest('/dataset').catch((error: unknown) => error)) as ApiClientError;
    expect(failure).toBeInstanceOf(ApiClientError);
    expect(failure.status).toBe(0);
    expect(failure.code).toBe('network_error');
    expect(failure.message).toContain('Cannot reach the NEXUS API at http://localhost:8000');
  });

  it('rethrows abort errors untouched so queries can ignore them', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(abort)));
    await expect(apiRequest('/overview')).rejects.toBe(abort);
    expect(isAbortError(abort)).toBe(true);
    expect(isAbortError(new Error('other'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('describes unknown errors safely', () => {
    expect(describeError(new Error('Boom'))).toBe('Boom');
    expect(describeError('Boom')).toBe('An unexpected error occurred.');
  });
});
