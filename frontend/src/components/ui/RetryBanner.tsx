import { ApiError } from '../../api/client';
import { NETWORK_ERROR_COPY, NETWORK_ERROR_KIND } from '../../api/network';
import { Button } from './Button';
import { Icon } from './Icon';

export interface RetryBannerProps {
  error: unknown;
  onRetry: () => void;
  busy?: boolean;
  preserveHint?: string;
  testId?: string;
}

export function RetryBanner({
  error,
  onRetry,
  busy = false,
  preserveHint = 'Ваше фото и введённые данные сохранены — нажмите «Повторить».',
  testId = 'retry-banner',
}: RetryBannerProps) {
  const apiError = error instanceof ApiError ? error : null;
  const kind = apiError?.kind ?? NETWORK_ERROR_KIND.SERVER_ERROR;
  const copy = NETWORK_ERROR_COPY[kind];
  const detail =
    kind === NETWORK_ERROR_KIND.VALIDATION_ERROR && apiError?.message
      ? apiError.message
      : error instanceof Error && error.message && !apiError
        ? error.message
        : copy.message;

  return (
    <section
      className="retry-banner"
      role="alert"
      data-testid={testId}
      data-error-kind={kind}
    >
      <div className="retry-banner__head">
        <Icon name="loader-circle" />
        <div className="column gap4 fill">
          <strong>{copy.title}</strong>
          <p>{detail}</p>
        </div>
      </div>
      {preserveHint && <p className="caption retry-banner__hint">{preserveHint}</p>}
      <Button
        variant="primary"
        icon="arrow-right"
        loading={busy}
        disabled={busy}
        data-testid="retry-button"
        onClick={onRetry}
      >
        Повторить
      </Button>
    </section>
  );
}
