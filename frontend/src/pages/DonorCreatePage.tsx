import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { isAbortError, isSenderLiabilityError } from '../api/client';
import { requestsApi } from '../api/requests.api';
import { LocationPickerMap } from '../components/map/LocationPickerMap';
import { CategoryBadge } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState, SafetyNote } from '../components/ui/EmptyState';
import { useSenderLiability } from '../components/ui/LegalConsent';
import { Icon } from '../components/ui/Icon';
import { QrScannerModal } from '../components/ui/QrScannerModal';
import { RetryBanner } from '../components/ui/RetryBanner';
import { SafetyStrip } from '../components/ui/SafetyStrip';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { TabBar } from '../components/ui/TabBar';
import { useConfig } from '../context/ConfigContext';
import { useDonorDraft } from '../context/DonorDraftContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { FoodFormDraft } from '../types';
import { FOOD_CATEGORY } from '../types';

export function DonorCreatePage() {
  const { config } = useConfig();
  const { name: routeName, go } = useRouter();
  const { showMessage, showError } = useToast();
  const {
    form,
    file,
    photoUrl,
    analysis,
    editId,
    updateField,
    setCoordinates,
    selectPhoto,
    setAnalysis,
    resetDraft,
  } = useDonorDraft();

  const { requestConsent, consentModal, consentLoading } = useSenderLiability(routeName);
  const [busy, setBusy] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [retryError, setRetryError] = useState<unknown>(null);
  const [lastAction, setLastAction] = useState<'analyze' | 'publish' | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      requestAbortRef.current?.abort();
    };
  }, []);

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    requestSeqRef.current += 1;
    requestAbortRef.current?.abort();
    setRetryError(null);
    setBusy(true);
    try {
      await selectPhoto(raw);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const runAnalyze = async (draftForm: FoodFormDraft, draftFile: File | null) => {
    if (!draftFile) {
      showError(new Error('Добавьте фото еды.'));
      return;
    }
    const reqSeq = ++requestSeqRef.current;
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    const isStale = () =>
      !mountedRef.current || requestSeqRef.current !== reqSeq || controller.signal.aborted;

    setBusy(true);
    setRetryError(null);
    setLastAction('analyze');
    const body = new FormData();
    body.set('photo', draftFile);
    body.set('weight_kg', draftForm.weight_kg);
    body.set(
      'description',
      [
        draftForm.title,
        draftForm.description,
        draftForm.expiry_info,
        draftForm.storage_conditions,
      ].join('\n'),
    );
    go('analyzing');
    try {
      const verdictResult = await requestsApi.analyzeFood(body, controller.signal);
      if (isStale()) return;
      setAnalysis(verdictResult);
      setLastAction(null);
      go('verdict');
    } catch (err) {
      if (isStale() || isAbortError(err)) return;
      controller.abort();
      requestSeqRef.current += 1;
      go('create');
      setRetryError(err);
      setBusy(false);
    } finally {
      if (mountedRef.current && requestSeqRef.current === reqSeq) {
        setBusy(false);
      }
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runAnalyze(form, file);
  };

  const handlePublish = async (consentRetry = false) => {
    if (busy) return;
    if (!file || !analysis) {
      showError(new Error('Сначала загрузите фото и выполните анализ.'));
      return;
    }
    if (!analysis.is_food || analysis.ai_category === FOOD_CATEGORY.NOT_FOOD) {
      showError(new Error('На фото не обнаружена еда. Загрузите чёткое фото продукта или блюда.'));
      return;
    }

    const reqSeq = ++requestSeqRef.current;
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    const isStale = () =>
      !mountedRef.current || requestSeqRef.current !== reqSeq || controller.signal.aborted;

    setBusy(true);
    setRetryError(null);
    setLastAction('publish');
    try {
      const body = new FormData();
      (Object.entries(form) as [keyof FoodFormDraft, string][]).forEach(([k, v]) => {
        if (v !== '') body.set(k, v);
      });
      body.set('photo', file);
      if (editId) {
        await requestsApi.update(editId, body, controller.signal);
      } else {
        body.set('sender_liability_accepted', 'true');
        await requestsApi.create(body, controller.signal);
      }
      if (isStale()) return;
      setLastAction(null);
      resetDraft();
      showMessage('Заявка сохранена. Статус — Создана.');
      go('tracker');
    } catch (err) {
      if (isStale() || isAbortError(err)) return;
      controller.abort();
      requestSeqRef.current += 1;
      if (isSenderLiabilityError(err)) {
        if (!consentRetry) requestConsent(() => void handlePublish(true), true);
        else showError(err);
      } else {
        setRetryError(err);
      }
      setBusy(false);
    } finally {
      if (mountedRef.current && requestSeqRef.current === reqSeq) {
        setBusy(false);
      }
    }
  };

  const publish = () => {
    if (editId) void handlePublish();
    else requestConsent(() => void handlePublish());
  };

  if (routeName === 'analyzing') {
    return (
      <div className="shell">
        <article className="screen" data-screen="analyzing" aria-busy="true">
          <ScreenHeader title="Проверка фото" />
          <div className="scroll center">
            <div className="card center full" style={{ maxWidth: 460 }}>
              <div className="vision-scanner">
                <img src={photoUrl} alt="Анализируемое фото" />
                <span className="scan-line" />
              </div>
              <Icon name="loader-circle" size="spinner" />
              <h2>Анализируем фото…</h2>
              <p className="muted">Gemini Vision определяет категорию, свежесть и условия хранения</p>
              <div className="verdict-chip-row" aria-hidden="true">
                <span className="verdict-chip">Съедобно</span>
                <span className="verdict-chip">На переработку</span>
                <span className="verdict-chip">Не еда</span>
                <span className="verdict-chip">На проверке</span>
              </div>
            </div>
          </div>
        </article>
      </div>
    );
  }

  if (routeName === 'verdict') {
    if (!analysis) {
      return (
        <div className="shell">
          <article className="screen" data-screen="verdict">
            <EmptyState
              message="Сначала загрузите фото и выполните анализ."
              action={<Button onClick={() => go('create')}>Отдать еду</Button>}
            />
          </article>
        </div>
      );
    }

    const isNotFood = analysis.is_food === false || analysis.ai_category === FOOD_CATEGORY.NOT_FOOD;
    const mismatch = !isNotFood && analysis.photo_matches_description === false;
    const co2Factor = config?.impact_rates.co2_per_kg ?? 2.5;

    return (
      <div className="shell">
        <article className="screen" data-screen="verdict" aria-busy={busy}>
          <ScreenHeader title="Результат" backRoute="create" />

          <div className="scroll content donor-verdict-layout screen-enter">
            {retryError !== null && lastAction === 'publish' && (
              <RetryBanner
                error={retryError}
                busy={busy}
                onRetry={publish}
              />
            )}
            {photoUrl && (
              <div className="photo-wrap">
                <img className="food-photo" src={photoUrl} alt="Фото еды" />
              </div>
            )}

            {isNotFood && (
              <div
                className="verdict-alert verdict-alert--danger"
                role="alert"
                data-testid="not-food-banner"
              >
                <Icon name="x" />
                <div>
                  <strong>На фото не обнаружена еда.</strong> Загрузите чёткое фото продукта или блюда
                </div>
              </div>
            )}

            {mismatch && (
              <div
                className="verdict-alert verdict-alert--warning"
                role="status"
                data-testid="mismatch-banner"
              >
                <Icon name="sparkles" />
                <div>
                  <strong>Фото не совпадает с описанием.</strong> Проверьте данные перед публикацией.
                </div>
              </div>
            )}

            <div className="card">
              <CategoryBadge
                category={isNotFood ? FOOD_CATEGORY.NOT_FOOD : analysis.ai_category}
              />
              <h3>{analysis.food_type}</h3>

              {!isNotFood && (
                <>
                  <SafetyStrip
                    aiCategory={analysis.ai_category}
                    finalCategory={analysis.ai_category}
                    storageRequirement={analysis.storage_requirement}
                    safeWindowHours={analysis.safe_window_hours}
                    estimatedPortions={analysis.estimated_portions}
                  />
                  {analysis.ai_category === FOOD_CATEGORY.EDIBLE && (
                    <div className="verdict-metrics">
                      <strong>
                        ~{(analysis.co2_saved_kg ?? Number(form.weight_kg) * co2Factor).toFixed(1)} кг CO₂
                      </strong>
                    </div>
                  )}
                </>
              )}

              <p>{analysis.ai_comment}</p>
            </div>

            {!isNotFood && (
              <div className="reward-strip">
                <Icon name="gift" size="large" />
                <div className="column gap4">
                  <strong>+{analysis.points_reward} баллов</strong>
                  <span>после забора</span>
                </div>
              </div>
            )}

            <div className="card">
              <h3>{form.title}</h3>
              <p>{form.address}</p>
              <p>{form.pickup_time_window}</p>
              {form.contact_phone && <p className="caption">{form.contact_phone}</p>}
            </div>

            <SafetyNote text="Волонтёр осмотрит еду при заборе." />
          </div>

          <footer className="screen-footer">
            <Button
              icon="arrow-right"
              disabled={isNotFood || busy || consentLoading}
              onClick={publish}
            >
              Опубликовать заявку
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => go('create')}>
              {isNotFood ? 'Загрузить другое фото' : 'Изменить данные'}
            </Button>
          </footer>
          {consentModal}
        </article>
      </div>
    );
  }

  return (
    <div className="shell">
      <article className="screen" data-screen="create" aria-busy={busy}>
        <ScreenHeader
          title="Отдать еду"
          right={
            <Button
              variant="secondary"
              icon="camera"
              data-testid="create-qr-scan-btn"
              onClick={() => setQrScannerOpen(true)}
            >
              Сканировать QR
            </Button>
          }
        />

        <form
          id="food-form"
          className="scroll content narrow screen-enter"
          onSubmit={e => {
            void handleFormSubmit(e);
          }}
        >
          <div className="donor-photo-column">
            {retryError !== null && lastAction === 'analyze' && (
              <RetryBanner
                error={retryError}
                busy={busy}
                onRetry={() => {
                  void runAnalyze(form, file);
                }}
              />
            )}
            {photoUrl && <img className="food-photo" src={photoUrl} alt="Выбранное фото еды" />}

            <label className="upload">
              <Icon name="camera" size="large" />
              <strong>Загрузить фото еды</strong>
              <span className="caption">JPG, PNG или WebP · до 10 МБ</span>
              <input
                id="food-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Фото еды"
                disabled={busy}
                onChange={e => {
                  void handlePhotoChange(e);
                }}
              />
            </label>

          </div>
          <div className="card donor-form-column">
            <label className="field">
              <span>Название еды</span>
              <input
                className="input"
                name="title"
                type="text"
                value={form.title}
                onChange={e => updateField('title', e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Описание и состав</span>
              <input
                className="input"
                name="description"
                type="text"
                value={form.description}
                onChange={e => updateField('description', e.target.value)}
                required
              />
            </label>

            <div className="form-grid">
              <label className="field">
                <span>Вес, кг</span>
                <input
                  className="input"
                  name="weight_kg"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={form.weight_kg}
                  onChange={e => updateField('weight_kg', e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Количество порций</span>
                <input
                  className="input"
                  name="portions"
                  type="number"
                  inputMode="numeric"
                  step="any"
                  value={form.portions}
                  onChange={e => updateField('portions', e.target.value)}
                />
              </label>
            </div>

            <label className="field">
              <span>Дата приготовления / срок годности</span>
              <input
                className="input"
                name="expiry_info"
                type="text"
                value={form.expiry_info}
                onChange={e => updateField('expiry_info', e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Условия хранения</span>
              <input
                className="input"
                name="storage_conditions"
                type="text"
                value={form.storage_conditions}
                onChange={e => updateField('storage_conditions', e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Контактный телефон</span>
              <input
                className="input"
                name="contact_phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+996 XXX XXX XXX"
                value={form.contact_phone}
                onChange={e => updateField('contact_phone', e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Адрес в {config?.city_prepositional ?? 'городе'}</span>
              <input
                className="input"
                name="address"
                type="text"
                value={form.address}
                onChange={e => updateField('address', e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Время забора</span>
              <input
                className="input"
                name="pickup_time_window"
                type="text"
                value={form.pickup_time_window}
                onChange={e => updateField('pickup_time_window', e.target.value)}
                required
              />
            </label>

            <p className="caption muted">Укажите точку на карте или введите координаты</p>
            <LocationPickerMap
              id="pick-map"
              ariaLabel="Место забора"
              latitude={form.latitude}
              longitude={form.longitude}
              onPick={(lat, lng) => setCoordinates(lat, lng)}
            />

            <div className="form-grid">
              <label className="field">
                <span>Широта</span>
                <input
                  className="input"
                  name="latitude"
                  type="number"
                  step="any"
                  value={form.latitude}
                  onChange={e => updateField('latitude', e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Долгота</span>
                <input
                  className="input"
                  name="longitude"
                  type="number"
                  step="any"
                  value={form.longitude}
                  onChange={e => updateField('longitude', e.target.value)}
                  required
                />
              </label>
            </div>

            <Button type="submit" disabled={busy}>
              Проверить через ИИ
            </Button>
          </div>
        </form>

        <TabBar active="create" />
        <QrScannerModal open={qrScannerOpen} onClose={() => setQrScannerOpen(false)} />
      </article>
    </div>
  );
}
