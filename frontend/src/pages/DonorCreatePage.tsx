import { useState, type ChangeEvent, type FormEvent } from 'react';
import { requestsApi } from '../api/requests.api';
import { LocationPickerMap } from '../components/map/LocationPickerMap';
import { BadgePill, CategoryBadge } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState, SafetyNote } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { SafetyStrip } from '../components/ui/SafetyStrip';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { TabBar } from '../components/ui/TabBar';
import { useConfig } from '../context/ConfigContext';
import { useDonorDraft } from '../context/DonorDraftContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { DonorSamplePreset, FoodFormDraft } from '../types';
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
    applyPreset,
    setAnalysis,
    resetDraft,
  } = useDonorDraft();

  const [busy, setBusy] = useState(false);

  const presets = config?.dictionaries.donor_sample_presets ?? [];

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    setBusy(true);
    try {
      await selectPhoto(raw);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoPhoto = async () => {
    const first = presets[0];
    const url = first?.image_url ?? '/assets/plov.jpg';
    setBusy(true);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Фото недоступно.');
      const blob = await response.blob();
      await selectPhoto(new File([blob], 'demo-food.jpg', { type: blob.type || 'image/jpeg' }));
      showMessage('Готово. Данные обновлены.');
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
    setBusy(true);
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
      const verdictResult = await requestsApi.analyzeFood(body);
      setAnalysis(verdictResult);
      go('verdict');
    } catch (err) {
      go('create');
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePresetClick = async (preset: DonorSamplePreset) => {
    setBusy(true);
    try {
      const { nextForm, nextFile } = await applyPreset(preset);
      showMessage('Демо-образец выбран. Проверьте адрес и условия перед публикацией.');
      await runAnalyze(nextForm, nextFile);
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runAnalyze(form, file);
  };

  const handlePublish = async () => {
    if (!file || !analysis) {
      showError(new Error('Сначала загрузите фото и выполните анализ.'));
      return;
    }
    if (!analysis.is_food || analysis.ai_category === FOOD_CATEGORY.NOT_FOOD) {
      showError(new Error('На фото не обнаружена еда. Загрузите чёткое фото продукта или блюда.'));
      return;
    }

    setBusy(true);
    try {
      const body = new FormData();
      (Object.entries(form) as [keyof FoodFormDraft, string][]).forEach(([k, v]) => {
        if (v !== '') body.set(k, v);
      });
      body.set('photo', file);
      if (editId) {
        await requestsApi.update(editId, body);
      } else {
        await requestsApi.create(body);
      }
      resetDraft();
      showMessage('Заявка сохранена. Статус — Создана.');
      go('tracker');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (routeName === 'analyzing') {
    return (
      <div className="shell">
        <article className="screen" data-screen="analyzing" aria-busy="true">
          <ScreenHeader title="Проверяем еду" />
          <div className="scroll center">
            <div className="vision-scanner">
              <img src={photoUrl} alt="Анализируемое фото" />
              <span className="scan-line" />
            </div>
            <Icon name="loader-circle" size="spinner" />
            <h2>Анализируем фото и описание…</h2>
            <p>Gemini Vision анализирует свежесть, состав и упаковку…</p>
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
              action={<Button onClick={() => go('create')}>Создать заявку</Button>}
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
          <ScreenHeader
            title="Проверьте результат"
            subtitle={isNotFood ? 'Шаг 3 из 3 · Проверьте фото' : 'Шаг 3 из 3 · Еда готова к спасению'}
            backRoute="create"
          />

          <div className="scroll content narrow screen-enter">
            {photoUrl && (
              <div className="photo-wrap">
                <img className="food-photo" src={photoUrl} alt="Фото еды" />
                <BadgePill icon="sparkles">Предварительная оценка ИИ</BadgePill>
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
                  <strong>Фото не совпадает с описанием.</strong> ИИ оценил реальный объект на
                  снимке — проверьте данные перед публикацией.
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
                  <div className="verdict-metrics">
                    <strong>
                      {analysis.ai_category === FOOD_CATEGORY.EDIBLE
                        ? `~${(analysis.co2_saved_kg ?? Number(form.weight_kg) * co2Factor).toFixed(1)} кг CO₂`
                        : 'Эффект переработки не рассчитан'}
                    </strong>
                    <small>
                      Ориентировочный эффект для съедобной еды. Не оценка безопасности.
                    </small>
                  </div>
                  <p className="caption muted">
                    Уверенность: API не передаёт численную оценку. Нужен осмотр волонтёра.
                  </p>
                </>
              )}

              <p>{analysis.ai_comment}</p>
              <p className="caption muted">
                {analysis.source === 'gemini'
                  ? 'Gemini Vision: фото и описание'
                  : 'Локальный fallback: анализ описания'}
              </p>
            </div>

            {!isNotFood && (
              <div className="reward-strip">
                <Icon name="gift" size="large" />
                <div className="column gap4">
                  <strong>+{analysis.points_reward} баллов</strong>
                  <span>после подтверждения забора</span>
                </div>
              </div>
            )}

            <div className="card">
              <h3>{form.title}</h3>
              <p>{form.address}</p>
              <p>{form.pickup_time_window}</p>
              {form.contact_phone && <p className="caption">{form.contact_phone}</p>}
            </div>

            <SafetyNote text="Окончательная категория и баллы определяются сервером. Волонтёр проверяет состояние еды." />
          </div>

          <footer className="screen-footer">
            <Button
              icon="arrow-right"
              disabled={isNotFood || busy}
              onClick={() => {
                void handlePublish();
              }}
            >
              Опубликовать заявку
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => go('create')}>
              {isNotFood ? 'Загрузить другое фото' : 'Изменить данные'}
            </Button>
          </footer>
        </article>
      </div>
    );
  }

  return (
    <div className="shell">
      <article className="screen" data-screen="create" aria-busy={busy}>
        <ScreenHeader title="Отдать еду" subtitle="Фото, описание и место забора" />

        <form
          id="food-form"
          className="scroll content narrow screen-enter"
          onSubmit={e => {
            void handleFormSubmit(e);
          }}
        >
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

          <Button
            variant="ghost"
            icon="camera"
            disabled={busy}
            onClick={() => {
              void handleDemoPhoto();
            }}
          >
            Использовать фото для демо
          </Button>

          {presets.length > 0 && (
            <>
              <div className="presets">
                {presets.map(preset => (
                  <button
                    key={preset.key}
                    type="button"
                    className="preset"
                    disabled={busy}
                    onClick={() => {
                      void handlePresetClick(preset);
                    }}
                  >
                    <img src={preset.image_url} alt="" />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
              <small>
                Фото образцов: ProjectManhattan (CC0); Nick Saltmarsh (
                <a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener noreferrer">
                  CC BY 2.0
                </a>
                ), Wikimedia Commons, уменьшены для веба.
              </small>
            </>
          )}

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
        </form>

        <TabBar active="create" />
      </article>
    </div>
  );
}
