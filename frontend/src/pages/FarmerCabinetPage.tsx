import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { farmerApi } from '../api/farmer.api';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { EcoMap, type EcoMapMarker } from '../components/map/EcoMap';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useConfig } from '../context/ConfigContext';
import { useToast } from '../context/ToastContext';
import type {
  AchievementsResponse,
  DropoffPoint,
  FarmerProfile,
  FoodRequest,
  FractionKey,
  LeaderboardEntry,
  TelegramLinkState,
} from '../types';
import { REQUEST_STATUS } from '../types';
import { findNearestPoints, twoGisRouteUrl } from '../utils/geo';

export function FarmerCabinetPage() {
  const { config, getStatusLabel } = useConfig();
  const { showMessage, showError } = useToast();

  const [farmer, setFarmer] = useState<FarmerProfile | null>(null);
  const [incoming, setIncoming] = useState<FoodRequest[]>([]);
  const [points, setPoints] = useState<DropoffPoint[]>([]);
  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);

  const [dailyLimit, setDailyLimit] = useState('100');
  const [isActive, setIsActive] = useState(true);
  const [selectedFractions, setSelectedFractions] = useState<FractionKey[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [fractionByRequest, setFractionByRequest] = useState<Record<number, FractionKey>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const mapBoxRef = useRef<HTMLDivElement>(null);

  const loadFarmer = useCallback(async () => {
    try {
      const [prof, inc, pts, ach, leads, tg] = await Promise.all([
        farmerApi.getProfile(),
        farmerApi.listIncoming(),
        requestsApi.listDropoffPoints(),
        rewardsApi.getAchievements(),
        rewardsApi.getLeaderboard(),
        rewardsApi.getTelegramLink(),
      ]);
      setFarmer(prof);
      setIncoming(inc);
      setPoints(pts);
      setAchievements(ach);
      setLeaders(leads);
      setTelegram(tg);

      setDailyLimit(String(prof.daily_limit_kg ?? 100));
      setIsActive(Boolean(prof.is_active));
      setSelectedFractions(prof.fractions ?? []);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadFarmer();
  }, [loadFarmer]);

  const toggleFraction = (key: FractionKey) => {
    setSelectedFractions(prev =>
      prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key],
    );
  };

  const handleSavePoint = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await farmerApi.updateProfile({
        daily_limit_kg: dailyLimit,
        is_active: isActive,
        fractions: selectedFractions,
      });
      setFarmer(updated);
      showMessage('Настройки точки сохранены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleReceive = async (reqId: number) => {
    const defaultFrac = selectedFractions[0] ?? farmer?.fractions[0];
    const frac = fractionByRequest[reqId] ?? defaultFrac;
    if (!frac) {
      showError(new Error('Выберите хотя бы одну фракцию в настройках точки.'));
      return;
    }
    setBusy(true);
    try {
      await farmerApi.receiveBatch(reqId, frac);
      await loadFarmer();
      showMessage('Приёмка подтверждена. Партия доставлена.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  const fractionDict = config?.dictionaries.fractions;
  const fractionEntries = Object.entries(fractionDict ?? {}) as [FractionKey, string][];
  const speedKmh = config?.impact_rates.avg_speed_kmh ?? 15;

  const myPoint = points.find(p => p.id === farmer?.point_id) ?? null;
  const focusFood =
    incoming.find(f => f.id === selectedRequestId) ??
    incoming.find(f => f.status !== REQUEST_STATUS.DELIVERED) ??
    null;

  const mapMarkers: EcoMapMarker[] = [
    ...(myPoint && focusFood
      ? [
          {
            key: `my-pt-${myPoint.id}`,
            lat: Number(myPoint.latitude),
            lng: Number(myPoint.longitude),
            kind: 'POINT' as const,
            tooltip: myPoint.name,
          },
        ]
      : []),
    ...incoming
      .filter(f => f.status !== REQUEST_STATUS.DELIVERED)
      .map(f => ({
        key: `inc-${f.id}`,
        lat: Number(f.latitude),
        lng: Number(f.longitude),
        kind: 'RECYCLING' as const,
        tooltip: f.title || 'Партия',
      })),
  ];

  const routeLine: [[number, number], [number, number]] | null =
    myPoint && focusFood
      ? [
          [Number(focusFood.latitude), Number(focusFood.longitude)],
          [Number(myPoint.latitude), Number(myPoint.longitude)],
        ]
      : null;

  return (
    <div className="shell">
      <article className="screen" data-screen="farmer" aria-busy={busy}>
        <ScreenHeader title="Кабинет фермера" subtitle={farmer?.name || ''} />

        <div className="scroll content narrow screen-enter">
          <section className="card forest-card">
            <span className="forest-badge-icon" aria-hidden="true">
              <Icon name="wheat" />
            </span>
            <h2>{farmer?.name || 'Эко-ферма'}</h2>
            <p className="caption muted">{farmer?.address || 'Точка приёма'}</p>
            <div className="forest-tiles">
              <div className="forest-tile">
                <strong>{farmer?.received_today_kg ?? 0} кг</strong>
                <span>принято</span>
              </div>
              <div className="forest-tile">
                <strong>{farmer?.daily_limit_kg ?? 0} кг</strong>
                <span>лимит в день</span>
              </div>
              <div className="forest-tile">
                <strong>{farmer?.remaining_kg ?? 0} кг</strong>
                <span>остаток лимита</span>
              </div>
              <div className="forest-tile">
                <strong>{incoming.length}</strong>
                <span>партии ожидают</span>
              </div>
            </div>
          </section>

          <section className="card">
            <h3>Моя точка приёма</h3>
            <p>{farmer?.address || ''}</p>
            <p>
              Сегодня принято: <strong>{farmer?.received_today_kg ?? 0} кг</strong> · Доступно:{' '}
              {farmer?.remaining_kg ?? 0} кг
            </p>
            <form
              id="farmer-form"
              className="column"
              onSubmit={e => {
                void handleSavePoint(e);
              }}
            >
              <label className="field">
                <span>Лимит приёма на сегодня, кг</span>
                <input
                  className="input"
                  name="daily_limit_kg"
                  type="number"
                  min={0}
                  max={10000}
                  step="0.01"
                  value={dailyLimit}
                  onChange={e => setDailyLimit(e.target.value)}
                  required
                />
              </label>
              <label>
                <input
                  name="is_active"
                  type="checkbox"
                  checked={isActive}
                  onChange={e => setIsActive(e.target.checked)}
                />{' '}
                Точка открыта
              </label>
              <fieldset>
                <legend>Принимаемые фракции</legend>
                {fractionEntries.map(([key, label]) => (
                  <label key={key} className="fraction">
                    <input
                      name="fractions"
                      type="checkbox"
                      value={key}
                      checked={selectedFractions.includes(key)}
                      onChange={() => toggleFraction(key)}
                    />{' '}
                    {label}
                  </label>
                ))}
              </fieldset>
              <Button type="submit" disabled={busy}>
                Сохранить точку
              </Button>
            </form>
          </section>

          <h3>Входящие партии · На переработку</h3>
          <p className="caption muted">Пунктир — прямая до вашей точки, не дорожный маршрут.</p>

          <div ref={mapBoxRef}>
            <EcoMap
              id="farmer-map"
              ariaLabel="Карта партий на переработку"
              markers={mapMarkers}
              routeLine={routeLine}
            />
          </div>

          {incoming.length > 0 ? (
            incoming.map(r => {
              const target = farmer
                ? findNearestPoints(r, points).find(p => p.id === farmer.point_id)
                : undefined;
              const availableFracs = farmer?.fractions ?? [];
              const selectedFrac = fractionByRequest[r.id] ?? availableFracs[0] ?? 'compost';
              return (
                <div key={r.id} className="card" data-farmer-request={r.id}>
                  <h3>
                    {r.title || `Партия #${r.id}`} · {r.weight_kg} кг
                  </h3>
                  <p>
                    {r.address} · {getStatusLabel(r.status)}
                  </p>
                  <p>{r.description}</p>
                  {target && (
                    <>
                      <p className="caption">
                        ~{target.distance.toFixed(1)} км по прямой · ~
                        {Math.max(1, Math.ceil((target.distance / speedKmh) * 60))} мин при{' '}
                        {speedKmh} км/ч
                      </p>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSelectedRequestId(r.id);
                          mapBoxRef.current?.scrollIntoView({ block: 'center' });
                        }}
                      >
                        Показать маршрут
                      </Button>
                      <a
                        className="inline-link"
                        href={twoGisRouteUrl(r, target)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Открыть маршрут в 2GIS ↗
                      </a>
                    </>
                  )}
                  {r.status === REQUEST_STATUS.PICKED_UP && (
                    <>
                      <label className="field">
                        <span>Фракция приёмки</span>
                        <select
                          className="input"
                          id={`fraction-${r.id}`}
                          value={selectedFrac}
                          onChange={e =>
                            setFractionByRequest(prev => ({
                              ...prev,
                              [r.id]: e.target.value as FractionKey,
                            }))
                          }
                        >
                          {availableFracs.map(k => (
                            <option key={k} value={k}>
                              {fractionDict?.[k] || k}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        disabled={busy}
                        onClick={() => {
                          void handleReceive(r.id);
                        }}
                      >
                        Подтвердить приёмку партии
                      </Button>
                    </>
                  )}
                </div>
              );
            })
          ) : (
            <EmptyState message="Подходящих партий пока нет." />
          )}

          <TelegramSection telegram={telegram} onChange={setTelegram} />
          <AchievementsSection achievements={achievements} leaders={leaders} />
        </div>

        <TabBar active="farmer" />
      </article>
    </div>
  );
}
