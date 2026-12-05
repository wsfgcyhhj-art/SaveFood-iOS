import type { AuthTokens, PaginatedResponse } from '../types';
import {
  NETWORK_ERROR_COPY,
  NETWORK_ERROR_KIND,
  NETWORK_TIMEOUTS,
  classifyHttpStatus,
  type NetworkErrorKind,
} from './network';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const ACCESS_KEY = 'savefood.access';
const REFRESH_KEY = 'savefood.refresh';

export class ApiError extends Error {
  readonly status: number;
  readonly kind: NetworkErrorKind;
  readonly body?: unknown;

  constructor(
    message: string,
    status: number,
    kind: NetworkErrorKind = classifyHttpStatus(status),
    body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.kind = kind;
    this.body = body;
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

export function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError && error.kind === NETWORK_ERROR_KIND.ABORTED) {
    return true;
  }
  return error instanceof DOMException && error.name === 'AbortError';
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

function getAccessToken(): string | null {
  accessToken = readStoredToken(ACCESS_KEY);
  return accessToken;
}

function getRefreshToken(): string | null {
  refreshToken = readStoredToken(REFRESH_KEY);
  return refreshToken;
}

const SENDER_LIABILITY_MESSAGE = 'Подтвердите ответственность за продукты и повторите действие.';

function isSenderLiabilityPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  if ('sender_liability_accepted' in data) return true;
  if (!('code' in data)) return false;
  const code = Array.isArray(data.code) ? data.code[0] : data.code;
  return code === 'sender_liability_required';
}

export function isSenderLiabilityError(error: unknown): boolean {
  return error instanceof ApiError && isSenderLiabilityPayload(error.body);
}

function extractErrorMessage(data: unknown, status: number): string {
  if (isSenderLiabilityPayload(data)) return SENDER_LIABILITY_MESSAGE;
  if (!data || typeof data !== 'object') return `Ошибка ${status}`;
  if ('detail' in data) {
    if (typeof data.detail === 'string' && data.detail.trim()) return data.detail;
    if (Array.isArray(data.detail) && data.detail.length > 0) return data.detail.map(String).join(', ');
  }
  const parts = Object.entries(data).map(([key, value]) => {
    const formatted = Array.isArray(value) ? value.map(String).join(', ') : String(value);
    return `${key}: ${formatted}`;
  });
  return parts.join('; ') || `Ошибка ${status}`;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: FormData | object;
  auth?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  allowRetry = true,
): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    headers: extraHeaders = {},
    timeoutMs = NETWORK_TIMEOUTS.DEFAULT_MS,
    signal,
  } = options;

  if (signal?.aborted) {
    throw new ApiError(NETWORK_ERROR_COPY.ABORTED.message, 0, NETWORK_ERROR_KIND.ABORTED);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(NETWORK_ERROR_COPY.OFFLINE.message, 0, NETWORK_ERROR_KIND.OFFLINE);
  }

  const headers: Record<string, string> = { ...extraHeaders };
  const token = getAccessToken();
  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const isFormData = body instanceof FormData;
  if (body && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  let abortedByCaller = false;

  const onExternalAbort = () => {
    abortedByCaller = true;
    controller.abort();
  };
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const timerId =
    timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  const throwIfAbortedOrTimedOut = (err?: unknown) => {
    if (abortedByCaller || signal?.aborted) {
      throw new ApiError(NETWORK_ERROR_COPY.ABORTED.message, 0, NETWORK_ERROR_KIND.ABORTED);
    }
    if (timedOut || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new ApiError(NETWORK_ERROR_COPY.TIMEOUT.message, 408, NETWORK_ERROR_KIND.TIMEOUT);
    }
  };

  const normalizedPath = path.startsWith('/') ? path.slice(1) : path;
  try {
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/${normalizedPath}`, {
        method,
        headers,
        body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      throwIfAbortedOrTimedOut(err);
      throw new ApiError(NETWORK_ERROR_COPY.OFFLINE.message, 0, NETWORK_ERROR_KIND.OFFLINE);
    }

    throwIfAbortedOrTimedOut();

    const currentRefresh = getRefreshToken();
    if (response.status === 401 && auth && currentRefresh && allowRetry) {
      const remainingBeforeRefresh =
        timeoutMs > 0 ? Math.max(1000, timeoutMs - (Date.now() - startedAt)) : timeoutMs;
      if (!renewingPromise) {
        renewingPromise = apiRequest<AuthTokens>(
          'auth/token/refresh/',
          { method: 'POST', body: { refresh: currentRefresh }, auth: false, timeoutMs: remainingBeforeRefresh },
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
      throwIfAbortedOrTimedOut();
      if (timeoutMs > 0 && Date.now() - startedAt >= timeoutMs) {
        throw new ApiError(NETWORK_ERROR_COPY.TIMEOUT.message, 408, NETWORK_ERROR_KIND.TIMEOUT);
      }
      const nextRemainingMs =
        timeoutMs > 0 ? Math.max(1000, timeoutMs - (Date.now() - startedAt)) : timeoutMs;
      return apiRequest<T>(path, { ...options, timeoutMs: nextRemainingMs }, false);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch (err) {
      throwIfAbortedOrTimedOut(err);
      data = { detail: 'Сервер вернул неожиданный ответ.' };
    }

    throwIfAbortedOrTimedOut();

    if (!response.ok) {
      if (response.status === 401 && auth) {
        setTokens(null);
        unauthorizedHandler?.();
      }
      throw new ApiError(
        extractErrorMessage(data, response.status),
        response.status,
        classifyHttpStatus(response.status),
        data,
      );
    }

    return data as T;
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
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
