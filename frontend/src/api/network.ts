export const NETWORK_ERROR_KIND = {
  OFFLINE: 'OFFLINE',
  TIMEOUT: 'TIMEOUT',
  SERVER_ERROR: 'SERVER_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  ABORTED: 'ABORTED',
} as const;

export type NetworkErrorKind = (typeof NETWORK_ERROR_KIND)[keyof typeof NETWORK_ERROR_KIND];

function readEnvPositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
}

export const NETWORK_TIMEOUTS = {
  DEFAULT_MS: readEnvPositiveInt(import.meta.env.VITE_API_TIMEOUT_MS, 12000),
  AI_UPLOAD_MS: readEnvPositiveInt(import.meta.env.VITE_AI_UPLOAD_TIMEOUT_MS, 15000),
  MEDIA_UPLOAD_MS: readEnvPositiveInt(import.meta.env.VITE_MEDIA_UPLOAD_TIMEOUT_MS, 15000),
} as const;

export const NETWORK_ERROR_COPY: Record<
  NetworkErrorKind,
  { title: string; message: string }
> = {
  OFFLINE: {
    title: 'Нет подключения к сети',
    message: 'Слабый сигнал или отсутствует интернет. Проверьте сеть и повторите отправку.',
  },
  TIMEOUT: {
    title: 'Сервер отвечает слишком долго',
    message: 'Превышено время ожидания ответа по мобильной сети. Нажмите «Повторить».',
  },
  SERVER_ERROR: {
    title: 'Временная ошибка сервера',
    message: 'Сервер временно перегружен или недоступен. Попробуйте повторить запрос.',
  },
  VALIDATION_ERROR: {
    title: 'Проверьте данные запроса',
    message: 'Не удалось выполнить запрос. Проверьте введённые данные.',
  },
  ABORTED: {
    title: 'Запрос отменён',
    message: 'Запрос был отменён.',
  },
};

export function classifyHttpStatus(status: number): NetworkErrorKind {
  if (status === 408 || status === 504) {
    return NETWORK_ERROR_KIND.TIMEOUT;
  }
  if (status === 429 || status >= 500) {
    return NETWORK_ERROR_KIND.SERVER_ERROR;
  }
  return NETWORK_ERROR_KIND.VALIDATION_ERROR;
}

export function isRetryableKind(kind: NetworkErrorKind): boolean {
  return (
    kind === NETWORK_ERROR_KIND.OFFLINE ||
    kind === NETWORK_ERROR_KIND.TIMEOUT ||
    kind === NETWORK_ERROR_KIND.SERVER_ERROR
  );
}
