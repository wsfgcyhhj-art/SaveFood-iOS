import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { requestsApi } from '../api/requests.api';
import { boxesApi } from '../api/boxes.api';
import { ApiError, isAbortError, isSenderLiabilityError } from '../api/client';
import { BadgePill } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ConsentCheckbox, useSenderLiability } from '../components/ui/LegalConsent';
import { Icon } from '../components/ui/Icon';
import { RetryBanner } from '../components/ui/RetryBanner';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type {
  DonorSamplePreset,
  SmartBoxControlAction,
  SmartBoxControlResult,
  SmartBoxScanResult,
  SmartBoxStation,
} from '../types';
import { USER_ROLE } from '../types';
import { celebrate, haptic } from '../utils/format';
import { compressPhoto, formatFileSize, validateImageFile } from '../utils/media';

const CONTROL_LABELS: Record<SmartBoxControlAction, string> = {
  open_both: 'Команда «Открыть оба бокса (№1 и №2)» отправлена на станцию.',
  close_both: 'Команда «Закрыть оба бокса» отправлена на станцию.',
  open_1: 'Команда «Открыть бокс №1» отправлена на станцию.',
  close_1: 'Команда «Закрыть бокс №1» отправлена на станцию.',
  open_2: 'Команда «Открыть бокс №2» отправлена на станцию.',
  close_2: 'Команда «Закрыть бокс №2» отправлена на станцию.',
  close_and_reset: 'Станция сброшена. Команда закрытия отправлена.',
};

export function SmartBoxScanPage() {
  const { id, go, setReturnHash } = useRouter();
  const { user } = useAuth();
  const { config } = useConfig();
  const { showError, showMessage } = useToast();

  const boxId = id.trim();
  const [station, setStation] = useState<SmartBoxStation | null>(null);
  const [stationLoading, setStationLoading] = useState(true);
  const [stationError, setStationError] = useState<unknown>(null);

  const { requestConsent, consentModal, consentLoading } = useSenderLiability(boxId);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [description, setDescription] = useState('');
  const [result, setResult] = useState<SmartBoxScanResult | null>(null);
  const [scanError, setScanError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [partyConfirmed, setPartyConfirmed] = useState(false);
  const [deviceState, setDeviceState] = useState<'waiting' | 'acknowledged' | 'received' | 'expired'>('waiting');

  useEffect(() => {
    const requestId = result?.request_id;
    if (!requestId || !user || config?.qa_mode) return;
    const controller = new AbortController();
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 45) {
        setDeviceState(state => state === 'received' ? state : 'expired');
        window.clearInterval(timer);
        return;
      }
      void requestsApi.getById(requestId, controller.signal).then(food => {
        if (controller.signal.aborted) return;
        if (food.status !== 'CREATED' && food.status !== 'CANCELLED') {
          setDeviceState('received');
          window.clearInterval(timer);
        } else if (food.status === 'CANCELLED') {
          setDeviceState('expired');
          window.clearInterval(timer);
        } else if (food.box_opened_at) {
          setDeviceState('acknowledged');
        }
      }).catch(() => {});
    }, 2000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [config?.qa_mode, result?.request_id, user]);

  const isStationOperator = Boolean(
    user &&
      (user.is_staff ||
        user.role === USER_ROLE.VOLUNTEER ||
        user.role === USER_ROLE.MANAGER ||
        user.role === USER_ROLE.ADMIN),
  );
  const canControlStation = Boolean(
    user &&
      (user.is_staff ||
        user.role === USER_ROLE.MANAGER ||
        user.role === USER_ROLE.ADMIN ||
        (user.role === USER_ROLE.VOLUNTEER && user.is_verified)),
  );
  const [panelMode, setPanelMode] = useState<'volunteer' | 'donor'>(() =>
    isStationOperator ? 'volunteer' : 'donor',
  );
  const [controlBusy, setControlBusy] = useState<SmartBoxControlAction | null>(null);
  const [controlResult, setControlResult] = useState<SmartBoxControlResult | null>(null);
  const [controlFeedback, setControlFeedback] = useState('');

  useEffect(() => {
    if (isStationOperator) {
      setPanelMode('volunteer');
    } else {
      setPanelMode('donor');
    }
  }, [isStationOperator]);

  useEffect(() => {
    if (!user && boxId) {
      setReturnHash(`box/${boxId}`);
    }
  }, [user, boxId, setReturnHash]);

  const previewRef = useRef(previewUrl);
  previewRef.current = previewUrl;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanSeqRef = useRef(0);
  const mountedRef = useRef(true);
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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scanSeqRef.current += 1;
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
    setPartyConfirmed(false);
    setScanError(null);
    return compressed;
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    scanSeqRef.current += 1;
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

  const submitScan = async (photoFile: File, desc: string, consentRetry = false) => {
    if (!boxId) return;
    const reqSeq = ++scanSeqRef.current;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    const isStale = () =>
      !mountedRef.current || scanSeqRef.current !== reqSeq || controller.signal.aborted;

    setBusy(true);
    setScanError(null);
    try {
      const form = new FormData();
      form.set('photo', photoFile);
      form.set('sender_liability_accepted', 'true');
      if (desc.trim()) {
        form.set('description', desc.trim());
      }
      const scanRes = await boxesApi.scan(boxId, form, controller.signal);
      if (isStale()) return;
      setDeviceState('waiting');
      setResult(scanRes);
      if (scanRes.ai_category === 'edible') {
        celebrate();
        haptic(25);
      } else if (scanRes.ai_category === 'recycle') {
        haptic(20);
      }
    } catch (err) {
      if (isStale() || isAbortError(err)) return;
      controller.abort();
      scanSeqRef.current += 1;
      if (isSenderLiabilityError(err)) {
        if (!consentRetry) requestConsent(() => void submitScan(photoFile, desc, true), true);
        else showError(err);
      } else {
        setScanError(err);
        if (err instanceof ApiError && err.status === 409) void loadStation();
      }
      setBusy(false);
    } finally {
      if (mountedRef.current && scanSeqRef.current === reqSeq) {
        setBusy(false);
      }
    }
  };

  const handlePresetClick = async (preset: DonorSamplePreset) => {
    const presetSeq = ++scanSeqRef.current;
    scanAbortRef.current?.abort();
    setBusy(true);
    setScanError(null);
    try {
      const res = await fetch(preset.image_url);
      if (!res.ok) throw new Error('Демо-фото недоступно.');
      const blob = await res.blob();
      if (!mountedRef.current || scanSeqRef.current !== presetSeq) return;
      const raw = new File([blob], `${preset.key}.jpg`, { type: blob.type || 'image/jpeg' });
      const compressed = await setCompressedPhoto(raw);
      if (!mountedRef.current || scanSeqRef.current !== presetSeq) return;
      setDescription(preset.description);
      await submitScan(compressed, preset.description);
    } catch (err) {
      if (!mountedRef.current || scanSeqRef.current !== presetSeq) return;
      if (!isAbortError(err)) {
        setScanError(err);
      }
      setBusy(false);
    }
  };

  const handleReset = () => {
    scanSeqRef.current += 1;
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

  const handleControl = async (action: SmartBoxControlAction) => {
    if (!station || controlBusy !== null) return;
    setControlBusy(action);
    try {
      const res = await boxesApi.controlSmartBox(station.box_id, action);
      setControlResult(res);
      if (res.awaiting_confirmation) {
        setControlFeedback('Команда отправлена. Показания обновятся после подтверждения станции.');
        return;
      }
      if (action === 'close_and_reset') {
        setStation(prev =>
          prev
            ? {
                ...prev,
                is_full: res.station_is_full,
                fill_percent: res.fill_percent,
                pending_pickups_count: 0,
              }
            : prev,
        );
        const msg = `Забрано заявок: ${res.picked_up_count}. Бокс свободен (${res.fill_percent}%).`;
        setControlFeedback(msg);
        showMessage(msg);
      } else {
        const msg = `${CONTROL_LABELS[action]} (Команда #${res.command})`;
        setControlFeedback(msg);
        showMessage(msg);
      }
      haptic(20);
    } catch (err) {
      showError(err);
    } finally {
      setControlBusy(null);
    }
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

  const presets = config?.qa_mode ? (config?.dictionaries.donor_sample_presets ?? []) : [];
  const stationInactive = !station.is_active;
  const scanUnavailable = stationInactive || station.is_full || station.is_online === false || (!user && !config?.qa_mode);
  const showVolunteerPanel = isStationOperator && panelMode === 'volunteer';
  const showDonorScanner = !isStationOperator || panelMode === 'donor';
  const pendingPickups = station.pending_pickups_count ?? 0;

  return (
    <div className="shell">
      <article className="screen" data-screen="smart-box" aria-busy={busy || controlBusy !== null}>
        <ScreenHeader
          title="Умный эко-бокс"
          subtitle={`Станция ${station.box_id}`}
          backRoute="home"
          right={
            <BadgePill
              tone={!station.is_active || station.is_full || station.is_online === false ? 'red' : 'green'}
              icon={!station.is_active || station.is_full ? 'x' : 'sparkles'}
            >
              {!station.is_active
                ? 'Отключена'
                : station.is_online === false ? 'Нет связи' : station.is_full
                  ? `Заполнен (${station.fill_percent}%)`
                  : `Готов (${station.fill_percent}%)`}
            </BadgePill>
          }
        />

        <div className="scroll content narrow screen-enter">
          <section className="card forest-card smart-box-station-card" data-testid="smart-box-station-card">
            <span className="eyebrow" style={{ color: '#86EFAC' }}>PHYSICAL AI · СТАНЦИЯ ПРИЁМА</span>
            <h2>{station.name}</h2>
            <p className="caption muted">{station.box_id} · {station.address}</p>
            <div className="forest-tiles">
              <div className="forest-tile">
                <strong>{station.is_full ? 'Заполнена' : 'На связи'}</strong>
                <span>статус</span>
              </div>
              <div className="forest-tile">
                <strong>{station.fill_percent}%</strong>
                <span>заполнено</span>
              </div>
            </div>
            <a
              className="inline-link"
              style={{ color: '#86EFAC' }}
              href={`/downloads/${encodeURIComponent(station.box_id)}-qr.png`}
              download={`${station.box_id}-qr.png`}
              data-testid="download-station-qr"
            >
              <Icon name="download" size="small" />
              <span>Скачать QR станции</span>
            </a>
          </section>

          {user && !isStationOperator && (
            <section className="card smart-box-compartments">
              <h3>Отсеки станции</h3>
              <div className="smart-box-compartment">
                <Icon name="heart" />
                <p><strong>Отсек №1</strong><br />Съедобные продукты</p>
              </div>
              <div className="smart-box-compartment">
                <Icon name="recycle" />
                <p><strong>Отсек №2</strong><br />Органика на переработку</p>
              </div>
            </section>
          )}

          {!user && (
            <section className="card smart-box-auth-hint" data-testid="smart-box-auth-hint">
              <div className="row between wrap gap8">
                <span className="caption">Для сдачи продуктов войдите в SaveFood</span>
                <Button
                  variant="compact"
                  icon="user"
                  data-testid="smart-box-volunteer-login"
                  onClick={() => {
                    setReturnHash(`box/${station.box_id}`);
                    go('auth');
                  }}
                >
                  Войти через SaveFood
                </Button>
              </div>
            </section>
          )}

          {isStationOperator && (
            <div className="tabs" role="tablist" aria-label="Режим работы со станцией">
              <button
                type="button"
                role="tab"
                aria-selected={panelMode === 'volunteer'}
                className={`tab ${panelMode === 'volunteer' ? 'active' : ''}`}
                data-testid="smart-box-tab-volunteer"
                onClick={() => setPanelMode('volunteer')}
              >
                Пульт волонтёра
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panelMode === 'donor'}
                className={`tab ${panelMode === 'donor' ? 'active' : ''}`}
                data-testid="smart-box-tab-donor"
                onClick={() => setPanelMode('donor')}
              >
                Сдать еду как донор
              </button>
            </div>
          )}

          {showVolunteerPanel && (
            <section className="card volunteer-box-panel" data-testid="volunteer-box-panel">
              <div className="row between wrap gap8">
                <span className="eyebrow">ПУЛЬТ ВОЛОНТЁРА СТАНЦИИ</span>
                <BadgePill
                  tone={station.is_full ? 'red' : 'green'}
                  icon={station.is_full ? 'package' : 'check-check'}
                >
                  {station.is_full ? 'Заполнен' : 'Свободен'}
                </BadgePill>
              </div>

              <div className="volunteer-box-metrics" data-testid="volunteer-box-status">
                <div className="volunteer-box-metric">
                  <span className="caption muted">Заполнено</span>
                  <strong>{station.fill_percent}%</strong>
                </div>
                <div className="volunteer-box-metric">
                  <span className="caption muted">Статус</span>
                  <strong>{station.is_full ? 'Заполнен' : 'Свободен'}</strong>
                </div>
                <div className="volunteer-box-metric">
                  <span className="caption muted">К забору</span>
                  <strong>{pendingPickups}</strong>
                </div>
              </div>

              {!canControlStation && (
                <div className="verdict-alert verdict-alert--warning" role="alert">
                  <Icon name="shield-check" />
                  <div>
                    <strong>Требуется верификация волонтёра.</strong> Управление отсеками доступно после подтверждения организацией.
                  </div>
                </div>
              )}

              <Button
                variant="primary"
                icon={controlBusy === 'open_both' ? 'loader-circle' : 'package'}
                iconSize={controlBusy === 'open_both' ? 'spinner' : ''}
                loading={controlBusy === 'open_both'}
                disabled={!canControlStation || stationInactive || controlBusy !== null}
                data-testid="box-ctrl-open-both"
                onClick={() => {
                  void handleControl('open_both');
                }}
              >
                Открыть сразу оба бокса (№1 и №2)
              </Button>

              <div className="volunteer-box-grid">
                <Button
                  variant="secondary"
                  loading={controlBusy === 'open_1'}
                  disabled={!canControlStation || stationInactive || controlBusy !== null}
                  data-testid="box-ctrl-open-1"
                  onClick={() => {
                    void handleControl('open_1');
                  }}
                >
                  Открыть №1
                </Button>
                <Button
                  variant="secondary"
                  loading={controlBusy === 'close_1'}
                  disabled={!canControlStation || stationInactive || controlBusy !== null}
                  data-testid="box-ctrl-close-1"
                  onClick={() => {
                    void handleControl('close_1');
                  }}
                >
                  Закрыть №1
                </Button>
                <Button
                  variant="secondary"
                  loading={controlBusy === 'open_2'}
                  disabled={!canControlStation || stationInactive || controlBusy !== null}
                  data-testid="box-ctrl-open-2"
                  onClick={() => {
                    void handleControl('open_2');
                  }}
                >
                  Открыть №2
                </Button>
                <Button
                  variant="secondary"
                  loading={controlBusy === 'close_2'}
                  disabled={!canControlStation || stationInactive || controlBusy !== null}
                  data-testid="box-ctrl-close-2"
                  onClick={() => {
                    void handleControl('close_2');
                  }}
                >
                  Закрыть №2
                </Button>
              </div>

              <Button
                variant="secondary"
                icon={controlBusy === 'close_and_reset' ? 'loader-circle' : 'check-check'}
                iconSize={controlBusy === 'close_and_reset' ? 'spinner' : ''}
                loading={controlBusy === 'close_and_reset'}
                disabled={!canControlStation || stationInactive || controlBusy !== null}
                data-testid="box-ctrl-close-reset"
                onClick={() => {
                  void handleControl('close_and_reset');
                }}
              >
                Забрал еду — Закрыть оба и сбросить бокс
              </Button>

              {controlFeedback && (
                <div className="volunteer-box-feedback" role="status" data-testid="volunteer-box-feedback">
                  <strong>{controlFeedback}</strong>
                  {controlResult?.action === 'close_and_reset' && (
                    <div className="caption">
                      Статус станции: {controlResult.station_is_full ? 'Заполнен' : 'Свободен'} ({controlResult.fill_percent}%)
                    </div>
                  )}
                </div>
              )}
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

          {showDonorScanner && station.is_full && station.is_active && (
            <div className="verdict-alert verdict-alert--warning smart-box-full-alert" role="status" data-testid="smart-box-full-warning">
              <Icon name="package" />
              <div>
                <strong>Станция заполнена.</strong> Датчик: {station.fill_percent}%. Приём приостановлен до вывоза волонтёром.
              </div>
            </div>
          )}

          {showDonorScanner && file && !result && !config?.qa_mode && (
            <ConsentCheckbox checked={partyConfirmed} onChange={setPartyConfirmed} disabled={busy}>
              Подтверждаю пригодность этой партии для передачи.
            </ConsentCheckbox>
          )}

          {showDonorScanner && scanError !== null && (
            <RetryBanner
              error={scanError}
              busy={busy}
              onRetry={() => {
                if (file) requestConsent(() => void submitScan(file, description));
              }}
            />
          )}

          {showDonorScanner && result && (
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
                {user && result.points_earned > 0 && (
                  <strong className="smart-box-points">+{result.points_earned} баллов после забора</strong>
                )}
              </div>

              <h2>
                {result.command ? result.box_label : 'Принимается только еда. Отсеки закрыты.'}
              </h2>
              {result.command && <p role="status">{
                deviceState === 'received' ? 'Станция подтвердила приём продуктов.' :
                  deviceState === 'acknowledged' ? 'Контроллер подтвердил команду. Дождитесь сигнала приёма.' :
                    deviceState === 'expired' ? 'Подтверждение от станции не получено.' :
                      'Команда отправлена. Ожидаем подтверждение станции.'
              }</p>}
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

          {showDonorScanner && !result && (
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
                      disabled={scanUnavailable}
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
                      disabled={scanUnavailable}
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
                  disabled={busy || scanUnavailable}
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
                        disabled={busy || scanUnavailable || consentLoading}
                        onClick={() => {
                          requestConsent(() => void handlePresetClick(preset));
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

        {showDonorScanner && !result && (
          <footer className="screen-footer">
            <Button
              icon={busy ? 'loader-circle' : 'sparkles'}
              iconSize={busy ? 'spinner' : ''}
              disabled={busy || !file || scanUnavailable || consentLoading || (!partyConfirmed && !config?.qa_mode)}
              loading={busy}
              data-testid="smart-box-submit"
              onClick={() => {
                if (file) requestConsent(() => void submitScan(file, description));
              }}
            >
              {busy ? 'ИИ анализирует продукт…' : 'Сканировать и открыть бокс'}
            </Button>
          </footer>
        )}
        {consentModal}
      </article>
    </div>
  );
}
