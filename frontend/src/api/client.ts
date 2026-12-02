import type { AuthTokens, PaginatedResponse } from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const ACCESS_KEY = 'savefood.access';
const REFRESH_KEY = 'savefood.refresh';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// Токены живут в localStorage: ссылки из Telegram открываются в Chrome Custom Tab,
// а у sessionStorage своё хранилище на каждую вкладку — из-за этого диплинк разлогинивал.
const tokenStorage: Storage = (() => {
  try {
    const probe = '__savefood_storage_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return sessionStorage;
  }
})();

function readStoredToken(key: string): string | null {
  const stored = tokenStorage.getItem(key);
  if (stored) return stored;
  const legacy = sessionStorage.getItem(key);
  if (legacy) {
    try {
      tokenStorage.setItem(key, legacy);
    } catch {
      return legacy;
    }
    sessionStorage.removeItem(key);
    return legacy;
  }
  return null;
}

function writeStoredToken(key: string, value: string | null): void {
  try {
    if (value) tokenStorage.setItem(key, value);
    else tokenStorage.removeItem(key);
  } catch {
    // Приватный режим без localStorage — остаёмся на токене в памяти.
  }
  sessionStorage.removeItem(key);
}

let accessToken: string | null = readStoredToken(ACCESS_KEY);
let refreshToken: string | null = readStoredToken(REFRESH_KEY);
let renewingPromise: Promise<void> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function setTokens(tokens?: Partial<AuthTokens> | null): void {
  accessToken = tokens?.access ?? null;
  refreshToken = tokens?.refresh ?? null;
  writeStoredToken(ACCESS_KEY, accessToken);
  writeStoredToken(REFRESH_KEY, refreshToken);
}

export function hasSession(): boolean {
  return Boolean(readStoredToken(ACCESS_KEY));
}

export function getAccessToken(): string | null {
  accessToken = readStoredToken(ACCESS_KEY);
  return accessToken;
}

function getRefreshToken(): string | null {
  refreshToken = readStoredToken(REFRESH_KEY);
  return refreshToken;
}

function extractErrorMessage(data: unknown, status: number): string {
  if (!data || typeof data !== 'object') return `Ошибка ${status}`;
  const record = data as Record<string, unknown>;
  if (typeof record.detail === 'string' && record.detail.trim()) return record.detail;
  if (Array.isArray(record.detail) && record.detail.length > 0) return record.detail.map(String).join(', ');
  const parts = Object.entries(record).map(([key, value]) => {
    const formatted = Array.isArray(value) ? value.map(String).join(', ') : String(value);
    return `${key}: ${formatted}`;
  });
  return parts.join('; ') || `Ошибка ${status}`;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: FormData | object;
  auth?: boolean;
  headers?: Record<string, string>;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  allowRetry = true,
): Promise<T> {
  const { method = 'GET', body, auth = true, headers: extraHeaders = {} } = options;
  const headers: Record<string, string> = { ...extraHeaders };
  const token = getAccessToken();
  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const isFormData = body instanceof FormData;
  if (body && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const normalizedPath = path.startsWith('/') ? path.slice(1) : path;
  const response = await fetch(`${API_BASE}/${normalizedPath}`, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const currentRefresh = getRefreshToken();
  if (response.status === 401 && auth && currentRefresh && allowRetry) {
    if (!renewingPromise) {
      renewingPromise = apiRequest<AuthTokens>(
        'auth/token/refresh/',
        { method: 'POST', body: { refresh: currentRefresh }, auth: false },
        false,
      )
        .then(nextTokens => {
          setTokens({ access: nextTokens.access, refresh: nextTokens.refresh || currentRefresh });
        })
        .catch(error => {
          setTokens(null);
          unauthorizedHandler?.();
          throw error;
        })
        .finally(() => {
          renewingPromise = null;
        });
    }
    await renewingPromise;
    return apiRequest<T>(path, options, false);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const data: unknown = await response
    .json()
    .catch(() => ({ detail: 'Сервер вернул неожиданный ответ.' }));

  if (!response.ok) {
    if (response.status === 401 && auth) {
      setTokens(null);
      unauthorizedHandler?.();
    }
    throw new ApiError(extractErrorMessage(data, response.status), response.status);
  }

  return data as T;
}

export async function fetchAll<T>(path: string, auth = true): Promise<T[]> {
  const rows: T[] = [];
  let nextPath: string | null = path;
  while (nextPath) {
    const page: T[] | PaginatedResponse<T> = await apiRequest<T[] | PaginatedResponse<T>>(nextPath, { auth });
    if (Array.isArray(page)) {
      return page;
    }
    rows.push(...page.results);
    if (page.next) {
      const parsed: URL = new URL(page.next, window.location.origin);
      const prefix = `${API_BASE}/`;
      nextPath = parsed.pathname.startsWith(prefix)
        ? parsed.pathname.slice(prefix.length) + parsed.search
        : parsed.pathname.replace(/^\/api\/v1\//, '') + parsed.search;
    } else {
      nextPath = null;
    }
  }
  return rows;
}
