import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { b2bApi } from '../api/b2b.api';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { BadgePill } from '../components/ui/BadgePill';
import { BrandLogo } from '../components/ui/BrandLogo';
import { SenderLiabilityConsent } from '../components/ui/LegalConsent';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { RequestCard } from '../components/ui/RequestCard';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type {
  AchievementsResponse,
  BusinessAnalytics,
  BusinessProfile,
  FoodKind,
  FoodRequest,
  LeaderboardEntry,
  TelegramLinkState,
} from '../types';
import { FOOD_KIND } from '../types';
import { formatSom } from '../utils/format';

export function B2BCabinetPage() {
  const { config } = useConfig();
  const { name: routeName, go } = useRouter();
  const { showMessage, showError } = useToast();

  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [analytics, setAnalytics] = useState<BusinessAnalytics | null>(null);
  const [mine, setMine] = useState<FoodRequest[]>([]);
  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);
  const [posKey, setPosKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [batchAccepted, setBatchAccepted] = useState(false);
  const [quickBoxAccepted, setQuickBoxAccepted] = useState(false);
  const [posAccepted, setPosAccepted] = useState(false);
  const [batchTitle, setBatchTitle] = useState('');
  const [batchDesc, setBatchDesc] = useState('');
  const [batchWeight, setBatchWeight] = useState('20');
  const [batchKind, setBatchKind] = useState<FoodKind>(FOOD_KIND.HOT_MEALS);
  const [batchExpiry, setBatchExpiry] = useState('');
  const [batchStorage, setBatchStorage] = useState('');

  const [bizName, setBizName] = useState('');
  const [bizAddress, setBizAddress] = useState('');
  const [bizLat, setBizLat] = useState('');
  const [bizLng, setBizLng] = useState('');
  const [pickupTime, setPickupTime] = useState('22:30');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);

  const loadB2B = useCallback(async () => {
    try {
      const [prof, anal, myReqs, ach, leads, tg] = await Promise.all([
        b2bApi.getProfile(),
        b2bApi.getAnalytics(),
        requestsApi.listMine(),
        rewardsApi.getAchievements(),
        rewardsApi.getLeaderboard(),
        rewardsApi.getTelegramLink(),
      ]);
      setProfile(prof);
      setAnalytics(anal);
      setMine(myReqs);
      setAchievements(ach);
      setLeaders(leads);
      setTelegram(tg);

      setBizName(prof.name);
      setBizAddress(prof.address);
      setBizLat(String(prof.latitude));
      setBizLng(String(prof.longitude));
      setPickupTime(prof.pickup_time ? prof.pickup_time.slice(0, 5) : '22:30');
      setScheduleEnabled(Boolean(prof.schedule_enabled));
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadB2B();
  }, [loadB2B]);

  const handleQuickBox = async (presetKey: string) => {
    if (busy || !quickBoxAccepted) return;
    setBusy(true);
    try {
      const created = await b2bApi.createQuickBox(presetKey, quickBoxAccepted);
      setQuickBoxAccepted(false);
      await loadB2B();
      showMessage(`Бокс конца смены #${created.id} (${created.weight_kg} кг) опубликован на карте!`);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleBatchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !batchAccepted) return;
    setBusy(true);
    try {
      await b2bApi.createBatch({
        sender_liability_accepted: batchAccepted,
        title: batchTitle,
        description: batchDesc,
        weight_kg: batchWeight,
        food_kind: batchKind,
        expiry_info: batchExpiry,
        storage_conditions: batchStorage,
      });
      setBatchAccepted(false);
      setBatchTitle('');
      setBatchDesc('');
      setBatchWeight('20');
      setBatchExpiry('');
      setBatchStorage('');
      await loadB2B();
      showMessage('Партия опубликована на карте.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleBusinessSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await b2bApi.updateProfile({
        name: bizName,
        address: bizAddress,
        latitude: bizLat,
        longitude: bizLng,
        pickup_time: pickupTime,
        schedule_enabled: scheduleEnabled,
      });
      setProfile(updated);
      showMessage('Расписание сохранено.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePosGenerate = async () => {
    setBusy(true);
    try {
      const res = await b2bApi.generatePosKey();
      setPosKey(res.key);
      setProfile(prev => (prev ? { ...prev, pos_key_hint: res.hint } : prev));
      showMessage('Готово. Данные обновлены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePosRevoke = async () => {
    setBusy(true);
    try {
      await b2bApi.revokePosKey();
      setPosKey('');
      setProfile(prev => (prev ? { ...prev, pos_key_hint: '' } : prev));
      showMessage('Готово. Данные обновлены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePosSimulate = async () => {
    if (busy || !posAccepted) return;
    setBusy(true);
    try {
      const res = await b2bApi.syncPosLeftovers(posKey, {
        reference: `demo-shift-${crypto.randomUUID()}`,
        sender_liability_accepted: posAccepted,
        items: [
          {
            name: 'POS: свежая выпечка',
            weight_kg: 12,
            expiry_info: 'Приготовлено сегодня, проверить при заборе',
            storage_conditions: 'Закрытая тара',
          },
          {
            name: 'POS: овощные очистки',
            weight_kg: 10,
            expiry_info: 'Сегодня',
            storage_conditions: 'Отдельный контейнер для компоста',
          },
        ],
      });
      setPosAccepted(false);
      await loadB2B();
      showMessage(`POS: созданы реальные заявки #${res.request_ids.join(', ')}. Они доступны на карте.`);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  if (routeName === 'certificate') {
    return (
      <div className="shell">
        <article className="screen" data-screen="certificate">
          <ScreenHeader
            title={`ESG-сертификат партнёра ${config?.app_name ?? 'SaveFood'}`}
            backRoute="business"
          />
          <div className="scroll content narrow screen-enter">
            <section className="esg-certificate">
              <BrandLogo />
              <span className="eyebrow">
                {config?.city ?? 'Город'} · Партнёр {config?.app_name ?? 'SaveFood'}
              </span>
              <h1>
                Сертификат
                <br />
                эко-вклада
              </h1>
              <p>Партнёр {config?.app_name ?? 'SaveFood'}</p>
              <h2>{analytics?.name || ''}</h2>
              <div className="certificate-total">
                {analytics?.saved_kg ?? 0}
                <small> кг еды спасено</small>
              </div>
              <p>
                Предотвращено ориентировочно <strong>{analytics?.co2_kg ?? 0} кг CO₂</strong>
              </p>
              <p>
                Передано на переработку {analytics?.recycled_kg ?? 0} кг · Отгрузок{' '}
                {analytics?.shipments ?? 0}
              </p>
              <p>Спасибо за вклад в устойчивый {config?.city ?? 'город'}!</p>
              <hr />
              <small>
                {analytics?.certificate_id || ''} · {analytics?.issued_on || ''}
                <br />
                {analytics?.co2_factor || ''}
                <br />
                Учебный стенд. Сертификат платформы, не независимый ESG-аудит.
              </small>
            </section>
            <Button onClick={() => window.print()}>Печать / Сохранить PDF</Button>
          </div>
        </article>
      </div>
    );
  }

  const quickBoxes = config?.dictionaries.quick_box_presets ?? [];
  const foodKinds = config?.dictionaries.food_kinds ?? [];
  const breakdown = analytics?.category_breakdown ?? [];
  const maxBreakKg = Math.max(1, ...breakdown.map(item => Number(item.kg || 0)));

  const curlSamplePayload = {
    reference: 'shift-2026-001',
    sender_liability_accepted: true,
    items: [
      {
        name: 'Свежая выпечка',
        weight_kg: 12,
        expiry_info: 'Приготовлено сегодня',
        storage_conditions: 'В закрытой таре',
      },
    ],
  };
  const curlSnippet = `curl -X POST '${window.location.origin}/api/v1/pos/sync-leftovers/' -H 'Content-Type: application/json' -H 'X-POS-API-Key: ${posKey || '<POS_API_KEY>'}' -d '${JSON.stringify(curlSamplePayload)}'`;

  return (
    <div className="shell">
      <article className="screen" data-screen="business" aria-busy={busy}>
        <ScreenHeader title="B2B-кабинет (Рестораны и Тойканы)" subtitle={profile?.name || ''} />

        <div className="scroll content narrow screen-enter">
          <section className="card forest-card">
            <span className="forest-badge-icon" aria-hidden="true">
              <Icon name="wheat" />
            </span>
            <h2>{profile?.name || analytics?.name || 'B2B-партнёр'}</h2>
            <p className="caption muted">B2B-кабинет · {config?.city ?? 'Бишкек'}</p>
            <div className="forest-tiles">
              <div className="forest-tile">
                <strong>{formatSom(analytics?.total_savings_kgs)}</strong>
                <span>сэкономлено</span>
              </div>
              <div className="forest-tile">
                <strong>{analytics?.saved_kg ?? 0} кг</strong>
                <span>спасено еды</span>
              </div>
              <div className="forest-tile">
                <strong>{analytics?.co2_kg ?? 0} кг</strong>
                <span>CO₂ предотвращено</span>
              </div>
              <div className="forest-tile">
                <strong>{analytics?.recycled_kg ?? 0} кг</strong>
                <span>на переработку</span>
              </div>
            </div>
          </section>

          <section className="card" data-testid="b2b-quick-box">
            <span className="eyebrow">Too Good To Go · 1 тап</span>
            <h3>Бокс конца смены в 1 клик</h3>
            <p className="caption muted">
              Мгновенная публикация остатков смены на карту без заполнения анкеты.
            </p>
            <SenderLiabilityConsent checked={quickBoxAccepted} onChange={setQuickBoxAccepted} disabled={busy} />
            {quickBoxes.length > 0 ? (
              <div className="quick-box-grid">
                {quickBoxes.map(preset => (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={busy || !quickBoxAccepted}
                    className={`quick-box-btn ${preset.tone === 'amber' ? 'quick-box-btn--amber' : ''}`}
                    data-testid={preset.test_id}
                    onClick={() => {
                      void handleQuickBox(preset.key);
                    }}
                  >
                    <BadgePill tone={preset.tone} icon={preset.icon}>
                      {preset.badge}
                    </BadgePill>
                    <strong>{preset.label}</strong>
                    <span>{preset.subtitle}</span>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState message="Пресеты не настроены." />
            )}
          </section>

          <section className="card winnow-card" data-testid="winnow-savings-card">
            <span className="eyebrow" style={{ color: '#86EFAC' }}>
              Winnow · Финансовая аналитика
            </span>
            <h3>Сэкономлено заведением</h3>
            <div className="winnow-total" data-testid="winnow-total-kgs">
              {formatSom(analytics?.total_savings_kgs)}
            </div>
            <div className="winnow-metrics">
              <div className="winnow-metric">
                <span className="caption">Стоимость спасённой еды</span>
                <strong>{formatSom(analytics?.food_value_saved_kgs)}</strong>
              </div>
              <div className="winnow-metric">
                <span className="caption">Экономия на вывозе ТБО</span>
                <strong>{formatSom(analytics?.waste_disposal_saved_kgs)}</strong>
              </div>
            </div>
            {breakdown.length > 0 && (
              <div className="winnow-breakdown">
                <span className="caption">Структура списаний по категориям:</span>
                {breakdown.map(item => (
                  <div key={item.key} className="winnow-bar-row">
                    <div className="row between">
                      <span>{item.label}</span>
                      <strong>
                        {item.kg} кг · {formatSom(item.value_kgs)}
                      </strong>
                    </div>
                    <div className="winnow-bar-track">
                      <div
                        className="winnow-bar-fill"
                        style={{
                          width: `${Math.max(8, Math.round((Number(item.kg || 0) / maxBreakKg) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="caption">{analytics?.savings_formula || ''}</p>
          </section>

          <section className="card">
            <h3>ESG-аналитика</h3>
            <div className="metrics">
              <div>
                <strong>{analytics?.saved_kg ?? 0} кг</strong>
                <p>спасено еды</p>
              </div>
              <div>
                <strong>{analytics?.co2_kg ?? 0} кг</strong>
                <p>CO₂ предотвращено</p>
              </div>
              <div>
                <strong>{analytics?.recycled_kg ?? 0} кг</strong>
                <p>на переработку</p>
              </div>
            </div>
            <p className="caption muted">{analytics?.co2_factor || ''}</p>
            <Button variant="secondary" onClick={() => go('certificate')}>
              ESG-сертификат · Печать / PDF
            </Button>
          </section>

          <section className="card">
            <h3>Массовая отгрузка партий</h3>
            <form
              id="batch-form"
              className="column"
              onSubmit={e => {
                void handleBatchSubmit(e);
              }}
            >
              <label className="field">
                <span>Название партии</span>
                <input
                  className="input"
                  name="title"
                  value={batchTitle}
                  onChange={e => setBatchTitle(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Описание и состав партии</span>
                <input
                  className="input"
                  name="description"
                  value={batchDesc}
                  onChange={e => setBatchDesc(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Вес партии, кг (10–100)</span>
                <input
                  className="input"
                  name="weight_kg"
                  type="number"
                  min={10}
                  max={100}
                  step="0.01"
                  value={batchWeight}
                  onChange={e => setBatchWeight(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Тип партии</span>
                <select
                  className="input"
                  name="food_kind"
                  value={batchKind}
                  onChange={e => setBatchKind(e.target.value as FoodKind)}
                >
                  {foodKinds.map(k => (
                    <option key={k.key} value={k.key}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Приготовлено / годен до</span>
                <input
                  className="input"
                  name="expiry_info"
                  value={batchExpiry}
                  onChange={e => setBatchExpiry(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Хранение партии</span>
                <input
                  className="input"
                  name="storage_conditions"
                  value={batchStorage}
                  onChange={e => setBatchStorage(e.target.value)}
                  required
                />
              </label>
              <SenderLiabilityConsent checked={batchAccepted} onChange={setBatchAccepted} disabled={busy} />
              <Button type="submit" disabled={busy || !batchAccepted}>
                Опубликовать партию
              </Button>
            </form>
          </section>

          <section className="card">
            <h3>Регулярное расписание списаний</h3>
            <form
              id="business-form"
              className="column"
              onSubmit={e => {
                void handleBusinessSubmit(e);
              }}
            >
              <label className="field">
                <span>Название заведения</span>
                <input
                  className="input"
                  name="name"
                  value={bizName}
                  onChange={e => setBizName(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Адрес заведения</span>
                <input
                  className="input"
                  name="address"
                  value={bizAddress}
                  onChange={e => setBizAddress(e.target.value)}
                  required
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Широта заведения</span>
                  <input
                    className="input"
                    name="latitude"
                    type="number"
                    step="0.000001"
                    min={42}
                    max={44}
                    value={bizLat}
                    onChange={e => setBizLat(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Долгота заведения</span>
                  <input
                    className="input"
                    name="longitude"
                    type="number"
                    step="0.000001"
                    min={73}
                    max={76}
                    value={bizLng}
                    onChange={e => setBizLng(e.target.value)}
                    required
                  />
                </label>
              </div>
              <label className="field">
                <span>Окно забора ежедневно ({config?.city ?? 'город'})</span>
                <input
                  className="input"
                  name="pickup_time"
                  type="time"
                  value={pickupTime}
                  onChange={e => setPickupTime(e.target.value)}
                  required
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  name="schedule_enabled"
                  checked={scheduleEnabled}
                  onChange={e => setScheduleEnabled(e.target.checked)}
                />{' '}
                Включить ежедневное напоминание
              </label>
              <p className="caption muted">
                В назначенное время откроется окно забора и появится уведомление. Публикуйте
                фактические остатки через форму или POS.
              </p>
              <Button type="submit" disabled={busy}>
                Сохранить расписание
              </Button>
            </form>
          </section>

          <section className="card">
            <h3>Интеграция с кассой (POS API)</h3>
            <p>iiko / R-Keeper / Poster → {config?.app_name ?? 'SaveFood'} POS API v1</p>
            <p className="code" data-testid="pos-key">
              {posKey || profile?.pos_key_hint || 'Ключ не создан'}
            </p>
            <p className="caption muted">
              Полный ключ показывается только при генерации. Новый ключ сразу отзывает предыдущий.
            </p>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void handlePosGenerate();
              }}
            >
              Сгенерировать POS API Key
            </Button>
            <Button
              variant="danger"
              disabled={busy || !profile?.pos_key_hint}
              onClick={() => {
                void handlePosRevoke();
              }}
            >
              Отозвать ключ
            </Button>
            <pre className="code curl-example">{curlSnippet}</pre>
            <SenderLiabilityConsent checked={posAccepted} onChange={setPosAccepted} disabled={busy} />
            <Button
              icon="upload"
              disabled={busy || !posKey || !posAccepted}
              onClick={() => {
                void handlePosSimulate();
              }}
            >
              Симулировать выгрузку с кассы (iiko / Poster)
            </Button>
            <p className="caption muted">
              Для симуляции сначала сгенерируйте ключ. Повтор одного reference не создаёт дублей.
            </p>
          </section>

          <TelegramSection telegram={telegram} onChange={setTelegram} />
          <AchievementsSection achievements={achievements} leaders={leaders} />

          <h3>История и активные отгрузки</h3>
          {mine.length > 0 ? (
            mine.map(r => <RequestCard key={r.id} food={r} busy={busy} />)
          ) : (
            <EmptyState message="Отгрузок пока нет." />
          )}
        </div>

        <TabBar active="business" />
      </article>
    </div>
  );
}
