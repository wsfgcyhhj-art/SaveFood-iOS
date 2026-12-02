import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { boxesApi } from '../api/boxes.api';
import { ApiError, isAbortError } from '../api/client';
import { BadgePill } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { RetryBanner } from '../components/ui/RetryBanner';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { isDemoModeRequested, useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { DonorSamplePreset, SmartBoxScanResult, SmartBoxStation } from '../types';
import { celebrate, haptic } from '../utils/format';
import { compressPhoto, formatFileSize, validateImageFile } from '../utils/media';

export function SmartBoxScanPage() {
  const { id, go, setReturnHash } = useRouter();
  const { user } = useAuth();
  const { config } = useConfig();
  const { showError, showMessage } = useToast();

  const boxId = id.trim();
  const [station, setStation] = useState<SmartBoxStation | null>(null);
  const [stationLoading, setStationLoading] = useState(true);
  const [stationError, setStationError] = useState<unknown>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [description, setDescription] = useState('');
  const [result, setResult] = useState<SmartBoxScanResult | null>(null);
  const [scanError, setScanError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const previewRef = useRef(previewUrl);
  previewRef.current = previewUrl;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const stationAbortRef = useRef<AbortController | null>(null);

  const loadStation = useCallback(async () => {
    stationAbortRef.current?.abort();
    if (!boxId) {
      setStation(null);
      setStationLoading(false);
      setStationError(new ApiError('Станция не указана.', 404));
      return;
    }
    const controller = new AbortController();
    stationAbortRef.current = controller;
    setStationLoading(true);
    setStationError(null);
    try {
      const data = await boxesApi.getStation(boxId, controller.signal);
      if (!controller.signal.aborted) {
        setStation(data);
      }
    } catch (err) {
      if (!isAbortError(err)) {
        setStation(null);
        setStationError(err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setStationLoading(false);
      }
    }
  }, [boxId]);

  useEffect(() => {
    void loadStation();
    return () => {
      stationAbortRef.current?.abort();
    };
  }, [loadStation]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const setCompressedPhoto = async (raw: File): Promise<File> => {
    const valid = validateImageFile(raw);
    const compressed = await compressPhoto(valid);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const nextUrl = URL.createObjectURL(compressed);
    setFile(compressed);
    setPreviewUrl(nextUrl);
    setResult(null);
    setScanError(null);
    return compressed;
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    scanAbortRef.current?.abort();
    setBusy(true);
    try {
      await setCompressedPhoto(raw);
      showMessage('Фото сжато и готово к сканированию.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const submitScan = async (photoFile: File, desc: string) => {
    if (!boxId) return;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setBusy(true);
    setScanError(null);
    try {
      const form = new FormData();
      form.set('photo', photoFile);
      if (desc.trim()) {
        form.set('description', desc.trim());
      }
      const scanRes = await boxesApi.scan(boxId, form, controller.signal);
      if (controller.signal.aborted) return;
      setResult(scanRes);
      if (scanRes.ai_category === 'edible') {
        celebrate();
        haptic(25);
      } else if (scanRes.ai_category === 'recycle') {
        haptic(20);
      }
    } catch (err) {
      if (!isAbortError(err)) {
        setScanError(err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  };

  const handlePresetClick = async (preset: DonorSamplePreset) => {
    scanAbortRef.current?.abort();
    setBusy(true);
    setScanError(null);
    try {
      const res = await fetch(preset.image_url);
      if (!res.ok) throw new Error('Демо-фото недоступно.');
      const blob = await res.blob();
      const raw = new File([blob], `${preset.key}.jpg`, { type: blob.type || 'image/jpeg' });
      const compressed = await setCompressedPhoto(raw);
      setDescription(preset.description);
      await submitScan(compressed, preset.description);
    } catch (err) {
      if (!isAbortError(err)) {
        setScanError(err);
      }
      setBusy(false);
    }
  };

  const handleReset = () => {
    scanAbortRef.current?.abort();
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFile(null);
    setPreviewUrl('');
    setDescription('');
    setResult(null);
    setScanError(null);
    setBusy(false);
  };

  if (stationLoading) {
    return <Skeleton />;
  }

  if (stationError instanceof ApiError && stationError.status === 404) {
    return (
      <div className="shell">
        <article className="screen" data-screen="smart-box">
          <ScreenHeader title="Умный эко-бокс" subtitle="Станция не найдена" backRoute="home" />
          <div className="scroll content narrow" data-testid="smart-box-not-found">
            <EmptyState
              message={`Станция «${boxId || '—'}» не найдена или удалена. Проверьте QR-код на корпусе бокса.`}
              action={
                <Button variant="primary" onClick={() => go('home')}>
                  На главную
                </Button>
              }
            />
          </div>
        </article>
      </div>
    );
  }

  if (stationError && !station) {
    return (
      <div className="shell">
        <article className="screen" data-screen="smart-box">
          <ScreenHeader title="Умный эко-бокс" subtitle={`Станция ${boxId}`} backRoute="home" />
          <div className="scroll content narrow">
            <RetryBanner
              error={stationError}
              preserveHint="Не удалось загрузить данные станции. Проверьте подключение и повторите."
              onRetry={() => {
                void loadStation();
              }}
            />
          </div>
        </article>
      </div>
    );
  }

  if (!station) {
    return null;
  }

  const presets = isDemoModeRequested() ? (config?.dictionaries.donor_sample_presets ?? []) : [];
  const stationInactive = !station.is_active;

  return (
    <div className="shell">
      <article className="screen" data-screen="smart-box" aria-busy={busy}>
        <ScreenHeader
          title="Умный эко-бокс"
          subtitle={`Станция ${station.box_id}`}
          backRoute="home"
          right={
            <BadgePill
              tone={!station.is_active || station.is_full ? 'red' : 'green'}
              icon={!station.is_active || station.is_full ? 'x' : 'sparkles'}
            >
              {!station.is_active
                ? 'Отключена'
                : station.is_full
                  ? `Заполнен (${station.fill_percent}%)`
                  : `Готов (${station.fill_percent}%)`}
            </BadgePill>
          }
        />

        <div className="scroll content narrow screen-enter">
          <section className="card smart-box-station-card" data-testid="smart-box-station-card">
            <span className="eyebrow">PHYSICAL AI · СТАНЦИЯ ПРИЁМА</span>
            <h2>{station.name}</h2>
            <p className="caption muted">{station.address}</p>
            <a
              className="inline-link"
              href={`/downloads/${encodeURIComponent(station.box_id)}-qr.png`}
              download={`${station.box_id}-qr.png`}
              data-testid="download-station-qr"
            >
              <Icon name="download" size="small" />
              <span>Скачать QR станции</span>
            </a>
          </section>

          {!user && (
            <section className="card smart-box-auth-hint" data-testid="smart-box-auth-hint">
              <div className="row between wrap gap8">
                <span className="caption">Войдите, чтобы получить баллы за сдачу</span>
                <Button
                  variant="compact"
                  icon="user"
                  onClick={() => {
                    setReturnHash(`box/${station.box_id}`);
                    go('auth');
                  }}
                >
                  Войти
                </Button>
              </div>
            </section>
          )}

          {stationInactive && (
            <div className="verdict-alert verdict-alert--danger" role="alert" data-testid="smart-box-inactive-warning">
              <Icon name="x" />
              <div>
                <strong>Станция временно отключена.</strong> Приём продуктов на этой точке сейчас недоступен.
              </div>
            </div>
          )}

          {station.is_full && station.is_active && (
            <div className="verdict-alert verdict-alert--warning smart-box-full-alert" role="status" data-testid="smart-box-full-warning">
              <Icon name="package" />
              <div>
                <strong>Бокс заполнен на {station.fill_percent}%.</strong> Волонтёр уже уведомлён о заборе; отсек может быть почти полон.
              </div>
            </div>
          )}

          {scanError !== null && (
            <RetryBanner
              error={scanError}
              busy={busy}
              onRetry={() => {
                if (file) void submitScan(file, description);
              }}
            />
          )}

          {result && (
            <section
              className={`smart-box-verdict smart-box-verdict--${result.ai_category}`}
              data-testid="smart-box-verdict"
            >
              <div className="row between wrap gap8">
                <BadgePill
                  tone={
                    result.ai_category === 'edible'
                      ? 'green'
                      : result.ai_category === 'recycle'
                        ? 'amber'
                        : 'red'
                  }
                  icon={
                    result.ai_category === 'edible'
                      ? 'check-check'
                      : result.ai_category === 'recycle'
                        ? 'recycle'
                        : 'x'
                  }
                >
                  {result.command ? `Команда #${result.command}` : 'Отсек заблокирован'}
                </BadgePill>
                {result.points_earned > 0 && (
                  <strong className="smart-box-points">+{result.points_earned} баллов</strong>
                )}
              </div>

              <h2>
                {result.ai_category === 'edible'
                  ? `Открыт ${result.box_label || 'Бокс №1 — Для людей'}`
                  : result.ai_category === 'recycle'
                    ? `Открыт ${result.box_label || 'Бокс №2 — На переработку'}`
                    : 'Бокс не открыт — на фото не обнаружена еда'}
              </h2>
              <p>{result.ai_comment}</p>
              <Button
                variant="secondary"
                icon="camera"
                data-testid="smart-box-scan-again"
                onClick={handleReset}
                disabled={busy}
              >
                Сканировать ещё
              </Button>
            </section>
          )}

          {!result && (
            <>
              <div className="photo-wrap">
                {previewUrl ? (
                  <div className={busy ? 'vision-scanner full' : ''}>
                    <img className="food-photo" src={previewUrl} alt="Фото продукта для эко-бокса" />
                    {busy && <div className="scan-line" />}
                    {file && (
                      <span className="smart-box-photo-meta" data-testid="compressed-photo-size">
                        {formatFileSize(file.size)}
                      </span>
                    )}
                  </div>
                ) : (
                  <label className="upload smart-box-camera-btn" data-testid="smart-box-upload">
                    <Icon name="camera" size="large" />
                    <strong>Сфотографировать продукт</strong>
                    <span className="caption">
                      Наведите камеру на еду — ИИ сам откроет нужный отсек бокса
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      capture="environment"
                      disabled={stationInactive}
                      onChange={e => {
                        void handleFileChange(e);
                      }}
                    />
                  </label>
                )}

                {previewUrl && !busy && (
                  <label className="photo-edit">
                    <Icon name="camera" size="small" />
                    <span>Переснять</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      capture="environment"
                      className="sr-only"
                      disabled={stationInactive}
                      onChange={e => {
                        void handleFileChange(e);
                      }}
                    />
                  </label>
                )}
              </div>

              {busy && (
                <div className="toast" role="status" data-testid="smart-box-progress">
                  <Icon name="loader-circle" size="spinner" />
                  <span>Gemini Vision проверяет свежесть и выбирает отсек…</span>
                </div>
              )}

              <label className="field">
                <span>Комментарий (опционально)</span>
                <input
                  className="input"
                  name="description"
                  placeholder="Например: свежий плов, яблоки или овощные очистки"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  disabled={busy || stationInactive}
                />
              </label>

              {presets.length > 0 && (
                <div className="column gap8">
                  <span className="caption muted">Быстрые демо-пресеты для проверки бокса:</span>
                  <div className="presets">
                    {presets.map(preset => (
                      <button
                        key={preset.key}
                        type="button"
                        className="preset"
                        data-testid={`smart-box-preset-${preset.key}`}
                        disabled={busy || stationInactive}
                        onClick={() => {
                          void handlePresetClick(preset);
                        }}
                      >
                        <img src={preset.image_url} alt={preset.label} />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {!result && (
          <footer className="screen-footer">
            <Button
              icon={busy ? 'loader-circle' : 'sparkles'}
              iconSize={busy ? 'spinner' : ''}
              disabled={busy || !file || stationInactive}
              loading={busy}
              data-testid="smart-box-submit"
              onClick={() => {
                if (file) void submitScan(file, description);
              }}
            >
              {busy ? 'ИИ анализирует продукт…' : 'Сканировать и открыть бокс'}
            </Button>
          </footer>
        )}
      </article>
    </div>
  );
}
