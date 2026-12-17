import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { AuthResponse, User } from '../types';

const DEFAULT_DEV_API_BASE_URL = import.meta.env.PROD ? '' : 'http://localhost:8080';

/**
 * Resolves the API root from VITE_API_BASE_URL:
 * - undefined: environment default ('http://localhost:8080' in dev/test, '' in production builds)
 * - "" or "/": same-origin relative URLs ('') for Nginx/reverse-proxy deployments
 * - explicit URL: normalized without trailing slashes
 */
export const resolveApiBaseUrl = (
  rawValue: string | undefined,
  defaultBaseUrl = DEFAULT_DEV_API_BASE_URL
): string => {
  if (rawValue === undefined) {
    return defaultBaseUrl;
  }
  const trimmed = rawValue.trim();
  if (trimmed === '' || trimmed === '/') {
    return '';
  }
  return trimmed.replace(/\/+$/, '');
};

const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Auth-Transport': 'cookie',
  },
  timeout: 15000,
});

// Ephemeral tab-scoped sessionStorage holds strictly non-secret user UI metadata (NO tokens in Web Storage).
// Refresh tokens reside strictly in HttpOnly; SameSite=Strict cookies managed by the server.
const SESSION_USER_DATA_KEY = 'lms_session_user_data';
const LEGACY_SESSION_KEYS = ['lms_session_refresh_token', 'refresh_token', 'access_token'];
const LEGACY_LOCAL_KEYS = [
  'access_token',
  'refresh_token',
  'user_data',
  'lms_access_token',
  'lms_refresh_token',
  'lms_user',
  'token',
  'user',
];

// Short-lived JWT Access Token is held strictly in JavaScript module memory (RAM)
let inMemoryAccessToken: string | null = null;

// Monotonic session generation prevents late in-flight refresh responses from resurrecting logged-out sessions
let sessionGeneration = 0;

// Single-flight promise prevents concurrent/StrictMode double-refresh on rotating refresh tokens
let refreshPromise: Promise<string> | null = null;

type SessionListener = () => void;
const sessionListeners = new Set<SessionListener>();

const notifySessionListeners = (): void => {
  sessionListeners.forEach((listener) => listener());
};

export const subscribeToAuthSession = (listener: SessionListener): (() => void) => {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
};

const scrubLegacyStorage = (): void => {
  try {
    LEGACY_LOCAL_KEYS.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
  try {
    LEGACY_SESSION_KEYS.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
};

// Scrub any previously persisted Web Storage credentials immediately on module load
scrubLegacyStorage();

export const getStoredAccessToken = (): string | null => inMemoryAccessToken;

export const getStoredRefreshToken = (): string | null => null;

export const getStoredUser = (): User | null => {
  try {
    const raw = window.sessionStorage.getItem(SESSION_USER_DATA_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
};

export const hasActiveCookieSession = (): boolean => Boolean(inMemoryAccessToken || getStoredUser());

export const setAuthSession = (
  accessToken: string,
  refreshTokenOrUserData?: unknown,
  maybeUserData?: unknown
): void => {
  const userData =
    maybeUserData !== undefined
      ? maybeUserData
      : typeof refreshTokenOrUserData === 'object' && refreshTokenOrUserData !== null
        ? refreshTokenOrUserData
        : undefined;

  scrubLegacyStorage();
  inMemoryAccessToken = accessToken;

  try {
    if (userData) {
      window.sessionStorage.setItem(
        SESSION_USER_DATA_KEY,
        typeof userData === 'string' ? userData : JSON.stringify(userData)
      );
    }
  } catch {
    // Fallback gracefully if sessionStorage is unavailable; access token remains in memory
  }

  notifySessionListeners();
};

export const clearAuthSession = (): void => {
  sessionGeneration += 1;
  inMemoryAccessToken = null;
  scrubLegacyStorage();
  try {
    window.sessionStorage.removeItem(SESSION_USER_DATA_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
  notifySessionListeners();
};

/**
 * Performs a single-flight refresh exchange with POST /api/auth/refresh using the browser's HttpOnly cookie.
 * Concurrent callers (including React 18 StrictMode double-mounts or parallel 401 retries)
 * share the same in-flight request so single-use rotating refresh tokens are never reused.
 */
export const refreshAccessToken = async (): Promise<string> => {
  if (refreshPromise) {
    return refreshPromise;
  }

  if (!hasActiveCookieSession()) {
    throw new Error('No active session refresh context available.');
  }

  const requestGeneration = sessionGeneration;

  refreshPromise = axios
    .post<AuthResponse>(
      `${API_BASE_URL}/api/auth/refresh`,
      {},
      {
        withCredentials: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Auth-Transport': 'cookie',
        },
        timeout: 15000,
      }
    )
    .then((response) => {
      if (requestGeneration !== sessionGeneration) {
        throw new Error('Session was cleared while refresh was in flight.');
      }

      const newAccessToken = response.data?.accessToken;
      if (!newAccessToken) {
        throw new Error('Refresh response did not contain an access token.');
      }

      setAuthSession(newAccessToken, response.data?.user);
      return newAccessToken;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
};

// Request Interceptor: Attach in-memory JWT Access Token
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = getStoredAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: AxiosError) => Promise.reject(error)
);

const isInvalidTokenStatus = (status?: number): boolean =>
  status === 400 || status === 401 || status === 403 || status === 404;

const extractBearerToken = (config?: InternalAxiosRequestConfig): string | null => {
  const authHeader = config?.headers?.Authorization ?? config?.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
};

// Response Interceptor: Handle 401 unauthorized & automatic single-flight token refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    const status = error.response?.status;
    const requestUrl = originalRequest?.url || '';

    const isAuthRoute =
      requestUrl.includes('/api/auth/login') ||
      requestUrl.includes('/api/auth/register') ||
      requestUrl.includes('/api/auth/refresh') ||
      requestUrl.includes('/api/auth/logout');

    if (status === 401 && !isAuthRoute && originalRequest) {
      if (originalRequest._retry || !hasActiveCookieSession()) {
        clearAuthSession();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login?expired=true';
        }
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      // If another concurrent request already rotated and updated the in-memory access token
      // after this request was dispatched with an older token, reuse it without double-refreshing.
      const sentToken = extractBearerToken(originalRequest);
      const currentAccessToken = getStoredAccessToken();
      if (currentAccessToken && sentToken && sentToken !== currentAccessToken) {
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${currentAccessToken}`;
        }
        return apiClient(originalRequest);
      }

      try {
        const newAccessToken = await refreshAccessToken();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return apiClient(originalRequest);
      } catch (refreshErr) {
        const isAxiosErr = axios.isAxiosError(refreshErr);
        const refreshStatus = isAxiosErr ? refreshErr.response?.status : undefined;
        const isNetworkOutage = isAxiosErr && !refreshErr.response;

        // Purge session on HTTP token rejection or invalid local/response token state,
        // while avoiding destructive logouts during transient network interruptions.
        if (!isNetworkOutage && (!refreshStatus || isInvalidTokenStatus(refreshStatus))) {
          clearAuthSession();
          if (window.location.pathname !== '/login') {
            window.location.href = '/login?expired=true';
          }
        }
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
