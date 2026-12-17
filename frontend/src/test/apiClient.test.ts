import axios, { AxiosError, AxiosHeaders, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import {
  apiClient,
  clearAuthSession,
  getStoredAccessToken,
  getStoredRefreshToken,
  getStoredUser,
  refreshAccessToken,
  resolveApiBaseUrl,
  setAuthSession,
  subscribeToAuthSession,
} from '../api/client';
import { createMockUser } from './testUtils';

const originalAdapter = apiClient.defaults.adapter;
const originalLocation = window.location;

const makeAxiosResponse = <T,>(
  data: T,
  config: InternalAxiosRequestConfig,
  status = 200
): AxiosResponse<T> => ({
  data,
  status,
  statusText: status === 200 ? 'OK' : 'Error',
  headers: new AxiosHeaders(),
  config,
});

const makeHttpError = (
  status: number,
  config: InternalAxiosRequestConfig,
  message = 'HTTP Error'
): AxiosError => {
  const response = makeAxiosResponse({ status, message }, config, status);
  return new AxiosError(message, String(status), config, undefined, response);
};

describe('apiClient & Session Token Refresh Security', () => {
  beforeEach(() => {
    clearAuthSession();
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        href: 'http://localhost:5173/dashboard',
        assign: vi.fn(),
        replace: vi.fn(),
      },
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    clearAuthSession();
  });

  it('keeps accessToken strictly in memory, configures cookie transport, and never writes tokens to Web Storage', () => {
    const user = createMockUser(['EMPLOYEE']);
    sessionStorage.setItem('lms_session_refresh_token', 'stale-legacy-refresh');
    setAuthSession('mem-access-1', 'legacy-ignored-refresh', user);

    expect(apiClient.defaults.withCredentials).toBe(true);
    expect(apiClient.defaults.headers['X-Auth-Transport']).toBe('cookie');
    expect(getStoredAccessToken()).toBe('mem-access-1');
    expect(getStoredRefreshToken()).toBeNull();
    expect(getStoredUser()).toEqual(user);

    // Only non-sensitive user UI summary stored in sessionStorage; zero tokens in sessionStorage or localStorage
    expect(sessionStorage.getItem('lms_session_refresh_token')).toBeNull();
    expect(sessionStorage.getItem('lms_session_user_data')).toContain('employee@company.com');
    expect(localStorage.length).toBe(0);
    expect(Object.values(sessionStorage).some((val) => val.includes('mem-access-1'))).toBe(false);
    expect(Object.values(sessionStorage).some((val) => val.includes('legacy-ignored-refresh'))).toBe(false);

    clearAuthSession();
    expect(getStoredAccessToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
    expect(sessionStorage.getItem('lms_session_refresh_token')).toBeNull();
    expect(sessionStorage.getItem('lms_session_user_data')).toBeNull();
  });

  it('notifies subscribers when auth session changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToAuthSession(listener);

    setAuthSession('access-sub', 'refresh-sub', createMockUser(['MANAGER']));
    expect(listener).toHaveBeenCalledTimes(1);

    clearAuthSession();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  it('attaches Bearer token from memory via request interceptor', async () => {
    setAuthSession('active-jwt-token', 'refresh-1', createMockUser(['EMPLOYEE']));

    const capturedHeaders: Array<string | undefined> = [];
    apiClient.defaults.adapter = vi.fn(async (config) => {
      capturedHeaders.push(config.headers?.Authorization as string | undefined);
      return makeAxiosResponse({ ok: true }, config);
    });

    await apiClient.get('/api/employees/me');
    expect(capturedHeaders[0]).toBe('Bearer active-jwt-token');

    clearAuthSession();
    await apiClient.get('/api/leave-types');
    expect(capturedHeaders[1]).toBeUndefined();
  });

  it('refreshes expired token on 401 via HttpOnly cookie transport and retries the failed request', async () => {
    const user = createMockUser(['EMPLOYEE']);
    setAuthSession('expired-access', user);

    const postSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'rotated-access-v2',
        refreshToken: null,
        user,
      },
    });

    const adapterSpy = vi.fn(async (config: InternalAxiosRequestConfig) => {
      const auth = config.headers?.Authorization;
      if (auth === 'Bearer expired-access') {
        throw makeHttpError(401, config, 'Token expired');
      }
      return makeAxiosResponse({ id: 101, email: 'employee@company.com' }, config);
    });
    apiClient.defaults.adapter = adapterSpy;

    const res = await apiClient.get('/api/employees/me');

    expect(res.status).toBe(200);
    expect(res.data).toEqual({ id: 101, email: 'employee@company.com' });
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/auth\/refresh$/),
      {},
      expect.objectContaining({
        withCredentials: true,
        headers: expect.objectContaining({
          'X-Auth-Transport': 'cookie',
        }),
      })
    );
    expect(getStoredAccessToken()).toBe('rotated-access-v2');
    expect(sessionStorage.getItem('lms_session_refresh_token')).toBeNull();
    expect(adapterSpy).toHaveBeenCalledTimes(2);
  });

  it('coalesces simultaneous 401 responses into a single-flight cookie refresh and replays all queued callers', async () => {
    const user = createMockUser(['MANAGER']);
    setAuthSession('expired-concurrent-access', user);

    let resolveRefresh!: (val: { data: { accessToken: string; refreshToken: null; user: typeof user } }) => void;
    const refreshDeferred = new Promise<{
      data: { accessToken: string; refreshToken: null; user: typeof user };
    }>((resolve) => {
      resolveRefresh = resolve;
    });

    const postSpy = vi.spyOn(axios, 'post').mockImplementationOnce(() => refreshDeferred);

    apiClient.defaults.adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.headers?.Authorization === 'Bearer expired-concurrent-access') {
        throw makeHttpError(401, config, 'Expired access token');
      }
      return makeAxiosResponse({ url: config.url, tokenUsed: config.headers?.Authorization }, config);
    });

    const pendingRequests = Promise.all([
      apiClient.get('/api/employees/me'),
      apiClient.get('/api/leave-balances/me'),
      apiClient.get('/api/leave-requests/me'),
    ]);

    const { waitFor } = await import('@testing-library/react');
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    resolveRefresh({
      data: {
        accessToken: 'single-flight-access-v2',
        refreshToken: null,
        user,
      },
    });

    const results = await pendingRequests;
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.data)).toEqual([
      { url: '/api/employees/me', tokenUsed: 'Bearer single-flight-access-v2' },
      { url: '/api/leave-balances/me', tokenUsed: 'Bearer single-flight-access-v2' },
      { url: '/api/leave-requests/me', tokenUsed: 'Bearer single-flight-access-v2' },
    ]);
    expect(sessionStorage.getItem('lms_session_refresh_token')).toBeNull();
  });

  it('discards late in-flight refresh responses if clearAuthSession ran mid-flight (logout race guard)', async () => {
    const user = createMockUser(['EMPLOYEE']);
    setAuthSession('stale-access', user);

    let resolveRefresh!: (val: { data: { accessToken: string; refreshToken: null; user: typeof user } }) => void;
    const refreshDeferred = new Promise<{
      data: { accessToken: string; refreshToken: null; user: typeof user };
    }>((resolve) => {
      resolveRefresh = resolve;
    });

    vi.spyOn(axios, 'post').mockImplementationOnce(() => refreshDeferred);
    const inFlightRefresh = refreshAccessToken();

    // User clicks logout while refresh request is still on the wire
    clearAuthSession();

    resolveRefresh({
      data: {
        accessToken: 'zombie-access-token',
        refreshToken: null,
        user,
      },
    });

    await expect(inFlightRefresh).rejects.toThrow(/cleared/i);
    expect(getStoredAccessToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
  });

  it('does not trigger token refresh for /api/auth/login or /api/auth/logout 401 responses', async () => {
    setAuthSession('some-access', 'some-refresh', createMockUser(['EMPLOYEE']));
    const postSpy = vi.spyOn(axios, 'post');

    apiClient.defaults.adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      throw makeHttpError(401, config, 'Invalid credentials');
    });

    await expect(apiClient.post('/api/auth/login', { email: 'a@b.com', password: 'bad' })).rejects.toThrow();
    await expect(apiClient.post('/api/auth/logout', { refreshToken: 'some-refresh' })).rejects.toThrow();

    expect(postSpy).not.toHaveBeenCalled();
  });

  it('clears session and redirects to /login?expired=true when refresh token is invalid or revoked (HTTP 401)', async () => {
    setAuthSession('stale-access', 'revoked-refresh-token', createMockUser(['EMPLOYEE']));

    vi.spyOn(axios, 'post').mockRejectedValueOnce(
      makeHttpError(401, { headers: new AxiosHeaders() } as InternalAxiosRequestConfig, 'Refresh token revoked')
    );

    apiClient.defaults.adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      throw makeHttpError(401, config, 'Unauthorized');
    });

    await expect(apiClient.get('/api/employees/me')).rejects.toThrow();

    expect(getStoredAccessToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
    expect(window.location.href).toBe('/login?expired=true');
  });

  it('preserves session user metadata and does not force redirect when /api/auth/refresh fails with a transient network error', async () => {
    setAuthSession('stale-access', createMockUser(['EMPLOYEE']));

    vi.spyOn(axios, 'post').mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));

    await expect(refreshAccessToken()).rejects.toThrow('Network Error');

    // Session marker remains intact so subsequent reload/retry can recover once network returns
    expect(getStoredUser()).not.toBeNull();
    expect(window.location.href).toBe('http://localhost:5173/dashboard');
  });

  it('prevents infinite retry loop when retried request still returns 401', async () => {
    const user = createMockUser(['EMPLOYEE']);
    setAuthSession('expired-access', 'valid-refresh', user);

    const postSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'still-rejected-access',
        refreshToken: 'rotated-refresh',
        user,
      },
    });

    const adapterSpy = vi.fn(async (config: InternalAxiosRequestConfig) => {
      throw makeHttpError(401, config, 'Still unauthorized');
    });
    apiClient.defaults.adapter = adapterSpy;

    await expect(apiClient.get('/api/employees/me')).rejects.toThrow();
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(adapterSpy).toHaveBeenCalledTimes(2);
  });

  it('resolves VITE_API_BASE_URL cleanly across dev defaults, trailing slashes, and same-origin proxy modes', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:8080');
    expect(resolveApiBaseUrl(undefined, '')).toBe('');
    expect(resolveApiBaseUrl('')).toBe('');
    expect(resolveApiBaseUrl('   ')).toBe('');
    expect(resolveApiBaseUrl('/')).toBe('');
    expect(resolveApiBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(resolveApiBaseUrl('https://api.enterprise.example/lms///')).toBe('https://api.enterprise.example/lms');
  });
});
