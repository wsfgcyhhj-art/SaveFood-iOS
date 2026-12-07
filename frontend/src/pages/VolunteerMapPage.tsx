import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { isAbortError } from '../api/client';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { EcoMap, type EcoMapCircle, type EcoMapMarker } from '../components/map/EcoMap';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { CategoryBadge } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState, SafetyNote } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { PatronageCard } from '../components/ui/PatronageCard';
import { RequestCard } from '../components/ui/RequestCard';
import { RetryBanner } from '../components/ui/RetryBanner';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type {
  AchievementsResponse,
  DropoffPoint,
  FoodRequest,
  LeaderboardEntry,
  MapFilter,
  PatronageState,
  SuitabilityCategory,
  TelegramLinkState,
} from '../types';
import { FOOD_CATEGORY, MAP_FILTER, REQUEST_STATUS, USER_ROLE } from '../types';
import { celebrate, telHref } from '../utils/format';
import { findNearestPoints, haversineM, osmDirectionsUrl, twoGisRouteUrl } from '../utils/geo';
import { compressPhoto, validateImageFile } from '../utils/media';

interface DeliveryProofState {
  file: File | null;
  photoUrl: string;
  lat: number | null;
  lng: number | null;
  gpsError: string;
}

const emptyProof = (): DeliveryProofState => ({
  file: null,
  photoUrl: '',
  lat: null,
  lng: null,
  gpsError: '',
});

export function VolunteerMapPage() {
  const { user, refreshUser } = useAuth();
  const { config } = useConfig();
  const { name: routeName, id, go } = useRouter();
  const { showMessage, showError } = useToast();

  const [requests, setRequests] = useState<FoodRequest[]>([]);
  const [mine, setMine] = useState<FoodRequest[]>([]);
  const [points, setPoints] = useState<DropoffPoint[]>([]);
  const [food, setFood] = useState<FoodRequest | null>(null);
  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);
  const [patronage, setPatronage] = useState<PatronageState | null>(null);

  const [filter, setFilter] = useState<MapFilter>(MAP_FILTER.ALL);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [inspectCategory, setInspectCategory] = useState<SuitabilityCategory>(FOOD_CATEGORY.EDIBLE);
  const [selectedPointId, setSelectedPointId] = useState<number | null>(null);
  const [proof, setProof] = useState<DeliveryProofState>(emptyProof);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deliveryError, setDeliveryError] = useState<unknown>(null);

  const proofUrlRef = useRef(proof.photoUrl);
  proofUrlRef.current = proof.photoUrl;
  const mapScrollRef = useRef<HTMLDivElement>(null);
  const earnedIdsRef = useRef<Set<number>>(new Set());
  const prevDeliveryFoodIdRef = useRef<number | null>(null);
  const deliverAbortRef = useRef<AbortController | null>(null);

  const clearProof = useCallback(() => {
    if (proofUrlRef.current) URL.revokeObjectURL(proofUrlRef.current);
    setProof(emptyProof());
    setDeliveryError(null);
  }, []);

  useEffect(() => {
    return () => {
      deliverAbortRef.current?.abort();
      if (proofUrlRef.current) URL.revokeObjectURL(proofUrlRef.current);
    };
  }, []);

  const isVolunteerDeliveriesList = routeName === 'delivery' && !id;
  const isDetailAction = (routeName === 'inspection' || routeName === 'delivery') && Boolean(id);

  const loadScreen = useCallback(async () => {
    try {
      if (isDetailAction) {
        const reqId = Number(id);
        const [reqData, pts] = await Promise.all([
          requestsApi.getById(reqId),
          requestsApi.listDropoffPoints(),
        ]);
        setFood(reqData);
        setPoints(pts);
        setInspectCategory(
          reqData.final_category === FOOD_CATEGORY.RECYCLING
            ? FOOD_CATEGORY.RECYCLING
            : FOOD_CATEGORY.EDIBLE,
        );
        if (routeName === 'delivery' && prevDeliveryFoodIdRef.current !== reqId) {
          prevDeliveryFoodIdRef.current = reqId;
          clearProof();
          setSelectedPointId(null);
        }
      } else if (isVolunteerDeliveriesList) {
        const [myList, ach, leads, tg, pat] = await Promise.all([
          requestsApi.listMine(),
          rewardsApi.getAchievements(),
          rewardsApi.getLeaderboard(),
          rewardsApi.getTelegramLink(),
          user?.role === USER_ROLE.VOLUNTEER ? requestsApi.getPatronage() : Promise.resolve(null),
          refreshUser(),
        ]);
        const nextEarned = new Set(ach.badges.filter(b => b.earned).map(b => b.id));
        if (
          earnedIdsRef.current.size > 0 &&
          Array.from(nextEarned).some(bid => !earnedIdsRef.current.has(bid))
        ) {
          celebrate();
        }
        earnedIdsRef.current = nextEarned;
        setMine(myList);
        setAchievements(ach);
        setLeaders(leads);
        setTelegram(tg);
        setPatronage(pat);
      } else {
        const [allReqs, pts] = await Promise.all([
          requestsApi.listAll(),
          requestsApi.listDropoffPoints(),
        ]);
        setRequests(allReqs);
        setPoints(pts);
      }
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [clearProof, id, isDetailAction, isVolunteerDeliveriesList, refreshUser, routeName, showError, user?.role]);

  useEffect(() => {
    setLoading(true);
    void loadScreen();
    if (isDetailAction) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadScreen();
      }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [isDetailAction, loadScreen]);

  const handleAccept = async (reqId: number) => {
    setBusy(true);
    try {
      await requestsApi.accept(reqId);
      go('inspection', reqId);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePickup = async (reqId: number) => {
    setBusy(true);
    try {
      await requestsApi.pickup(reqId, inspectCategory);
      go('delivery', reqId);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDeliveryPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    deliverAbortRef.current?.abort();
    setDeliveryError(null);
    setBusy(true);
    try {
      const valid = validateImageFile(raw);
      const compressed = await compressPhoto(valid);
      if (proofUrlRef.current) URL.revokeObjectURL(proofUrlRef.current);
      const url = URL.createObjectURL(compressed);
      setProof(prev => ({ ...prev, file: compressed, photoUrl: url }));
      showMessage('Фото передачи готово к отправке.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      setProof(prev => ({ ...prev, gpsError: 'Браузер не поддерживает геолокацию.' }));
      return;
    }
    setProof(prev => ({ ...prev, gpsError: '' }));
    navigator.geolocation.getCurrentPosition(
      pos => {
        setProof(prev => ({
          ...prev,
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          gpsError: '',
        }));
        showMessage('Геолокация получена.');
      },
      () => {
        setProof(prev => ({
          ...prev,
          gpsError: 'Не удалось получить координаты GPS. Проверьте разрешение геолокации.',
        }));
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
    );
  };

  const handleFinishDelivery = async (reqId: number, dropoffPointId: number) => {
    deliverAbortRef.current?.abort();
    const controller = new AbortController();
    deliverAbortRef.current = controller;

    setBusy(true);
    setDeliveryError(null);
    try {
      const delivered = await requestsApi.deliver(
        reqId,
        {
          dropoff_point_id: dropoffPointId,
          delivery_photo: proof.file,
          delivery_lat: proof.lat,
          delivery_lng: proof.lng,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      clearProof();
      showMessage(
        delivered.gps_verified && delivered.delivery_distance_m !== null
          ? `Доставка завершена · GPS подтверждён (${delivered.delivery_distance_m} м)!`
          : 'Доставка завершена. Спасибо за помощь!',
      );
      go('delivery');
    } catch (err) {
      if (!isAbortError(err)) {
        setDeliveryError(err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  if (routeName === 'inspection') {
    if (!food) {
      return (
        <div className="shell">
          <article className="screen" data-screen="inspection">
            <EmptyState message="Заявка не найдена." />
          </article>
        </div>
      );
    }
    const phone = (food.contact_phone || '').trim();
    return (
      <div className="shell">
        <article className="screen" data-screen="inspection" aria-busy={busy}>
          <ScreenHeader title="Проверка при заборе" subtitle={`Заявка #${food.id}`} backRoute="delivery" />

          <div className="scroll content narrow screen-enter">
            {food.photo ? (
              <img className="food-photo" src={food.photo} alt={food.title || 'Фото еды'} />
            ) : (
              <div className="request-thumb">
                <Icon name="package" />
              </div>
            )}
            <h2>{food.title}</h2>
            <p>{food.description}</p>
            <p>{food.address}</p>
            {phone && (
              <a className="phone-link" href={`tel:${telHref(phone)}`}>
                <Icon name="phone" size="small" />
                <span>{phone}</span>
              </a>
            )}
            <div className="card">
              <CategoryBadge category={food.final_category} />
              <p>{food.ai_comment}</p>
              <p>
                Вес: {food.weight_kg} кг · {food.storage_conditions}
              </p>
              <p>{food.expiry_info}</p>
            </div>

            <label className="field">
              <span>Категория после осмотра</span>
              <select
                id="final-category"
                className="input"
                value={inspectCategory}
                onChange={e => setInspectCategory(e.target.value as SuitabilityCategory)}
              >
                <option value={FOOD_CATEGORY.EDIBLE}>Съедобно</option>
                <option value={FOOD_CATEGORY.RECYCLING}>На переработку</option>
              </select>
            </label>

            <SafetyNote text="Подтверждайте забор только после осмотра и фактической передачи еды." />
          </div>

          <footer className="screen-footer">
            <Button
              icon="check"
              disabled={busy}
              onClick={() => {
                void handlePickup(food.id);
              }}
            >
              Подтвердить забор
            </Button>
          </footer>
        </article>
      </div>
    );
  }

  if (routeName === 'delivery' && id) {
    if (!food) {
      return (
        <div className="shell">
          <article className="screen" data-screen="delivery">
            <ScreenHeader title="Загружаем доставку…" backRoute="delivery" />
            <EmptyState message="Получаем актуальные данные заявки." />
          </article>
        </div>
      );
    }

    const deliverable = findNearestPoints(food, points, true);
    const chosenPoint = deliverable.find(p => p.id === selectedPointId) ?? deliverable[0] ?? null;
    const speedKmh = config?.impact_rates.avg_speed_kmh ?? 15;
    const gpsRadius = config?.gps_verified_radius_m ?? 500;
    const distM =
      proof.lat !== null && proof.lng !== null && chosenPoint
        ? haversineM(proof.lat, proof.lng, Number(chosenPoint.latitude), Number(chosenPoint.longitude))
        : null;
    const gpsOk = distM !== null && distM <= gpsRadius;

    const deliveryCircles: EcoMapCircle[] = [
      {
        key: 'pickup-origin',
        lat: Number(food.latitude),
        lng: Number(food.longitude),
        color: '#16A34A',
        tooltip: 'Место забора',
      },
      ...deliverable.map(p => ({
        key: `pt-${p.id}`,
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        color: '#0284C7',
        tooltip: p.name,
      })),
    ];
    const deliveryRoute: [[number, number], [number, number]] | null = chosenPoint
      ? [
          [Number(food.latitude), Number(food.longitude)],
          [Number(chosenPoint.latitude), Number(chosenPoint.longitude)],
        ]
      : null;

    return (
      <div className="shell">
        <article className="screen" data-screen="delivery" aria-busy={busy}>
          <ScreenHeader title="Доставка" subtitle={`Заявка #${food.id}`} backRoute="delivery" />

          <div className="scroll content narrow screen-enter">
            {food.photo ? (
              <img className="food-photo" src={food.photo} alt={food.title || 'Фото еды'} />
            ) : (
              <div className="request-thumb">
                <Icon name="package" />
              </div>
            )}
            <h2>{food.title}</h2>
            <CategoryBadge category={food.final_category} />
            <p>Еда забрана. Отправителю начислено {food.points_reward} баллов.</p>

            <EcoMap
              id="delivery-map"
              ariaLabel="Точки доставки"
              center={[Number(food.latitude), Number(food.longitude)]}
              circles={deliveryCircles}
              routeLine={deliveryRoute}
            />

            {chosenPoint ? (
              <>
                <label className="field">
                  <span>Профильная точка приёма</span>
                  <select
                    id="dropoff-point"
                    className="input"
                    value={chosenPoint.id}
                    onChange={e => setSelectedPointId(Number(e.target.value))}
                  >
                    {deliverable.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.distance.toFixed(1)} км
                      </option>
                    ))}
                  </select>
                </label>
                <p id="route-estimate">
                  ~{chosenPoint.distance.toFixed(1)} км · ~
                  {Math.max(1, Math.ceil((chosenPoint.distance / speedKmh) * 60))} мин
                </p>
                <a
                  id="two-gis"
                  className="inline-link"
                  href={twoGisRouteUrl(food, chosenPoint)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Открыть маршрут в 2GIS ↗
                </a>
                <a
                  id="directions"
                  className="inline-link"
                  href={osmDirectionsUrl(food, chosenPoint)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Открыть маршрут в OpenStreetMap ↗
                </a>
              </>
            ) : (
              <EmptyState message="Нет профильных точек приёма. Обратитесь к администратору." />
            )}

            <section className="card antifraud-card" data-testid="delivery-antifraud-card">
              <h3>Фото и GPS</h3>
              <p className="caption muted">Сделайте фото передачи на точке.</p>
              {proof.photoUrl && (
                <img
                  className="delivery-proof-preview"
                  data-testid="delivery-photo-preview"
                  src={proof.photoUrl}
                  alt="Фото подтверждения доставки"
                />
              )}
              <label className="upload upload--compact">
                <Icon name="camera" />
                <strong>
                  {proof.photoUrl ? 'Заменить фото передачи' : 'Загрузить фото передачи'}
                </strong>
                <span className="caption">Сжимается автоматически на устройстве</span>
                <input
                  id="delivery-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Фото подтверждения доставки"
                  onChange={e => {
                    void handleDeliveryPhoto(e);
                  }}
                />
              </label>
              <Button
                variant="secondary"
                icon="navigation"
                data-testid="delivery-gps-btn"
                onClick={handleDetectGps}
              >
                {proof.lat !== null
                  ? 'Обновить GPS'
                  : 'Определить GPS'}
              </Button>
              {distM !== null && (
                <div
                  className={`badge ${gpsOk ? 'gps-pill-ok' : 'gps-pill-warn'}`}
                  data-testid="gps-status-badge"
                >
                  <Icon name={gpsOk ? 'shield-check' : 'map-pin'} size="small" />
                  <span>
                    {gpsOk
                      ? `GPS подтверждён рядом с точкой приёма (${distM} м)`
                      : `Расстояние до точки: ${distM} м (> ${gpsRadius} м) — будет отмечено в админке`}
                  </span>
                </div>
              )}
              {proof.gpsError && <p className="error-message">{proof.gpsError}</p>}
            </section>
            {deliveryError !== null && chosenPoint && (
              <RetryBanner
                error={deliveryError}
                busy={busy}
                preserveHint="Фото и GPS-координаты сохранены — нажмите «Повторить»."
                onRetry={() => {
                  void handleFinishDelivery(food.id, chosenPoint.id);
                }}
              />
            )}
          </div>

          <footer className="screen-footer">
            <Button
              icon="check-check"
              disabled={busy || !chosenPoint}
              onClick={() => {
                if (chosenPoint) void handleFinishDelivery(food.id, chosenPoint.id);
              }}
            >
              Завершить доставку
            </Button>
          </footer>
        </article>
      </div>
    );
  }

  if (isVolunteerDeliveriesList) {
    const myDeliveries = mine.filter(r => r.volunteer === user?.id);
    return (
      <div className="shell">
        <article className="screen" data-screen="delivery" aria-busy={busy}>
          <ScreenHeader title="Мои доставки" />

          <div className="scroll screen-enter">
            <PatronageCard patronage={patronage} onChange={setPatronage} />
            <AchievementsSection achievements={achievements} leaders={leaders} />
            <TelegramSection telegram={telegram} onChange={setTelegram} />

            <div className="request-list">
              {myDeliveries.length > 0 ? (
                myDeliveries.map(r => (
                  <RequestCard key={r.id} food={r} showOwnerActions={false} busy={busy} />
                ))
              ) : (
                <EmptyState
                  message="Пока нет доставок."
                  action={
                    <Button icon="map" onClick={() => go('map')}>
                      Смотреть заявки
                    </Button>
                  }
                />
              )}
            </div>
          </div>

          <TabBar active="delivery" />
        </article>
      </div>
    );
  }

  const visibleRequests = requests.filter(
    r =>
      (r.status === REQUEST_STATUS.CREATED || r.status === REQUEST_STATUS.READY_FOR_PICKUP) &&
      filter !== MAP_FILTER.POINTS &&
      (filter === MAP_FILTER.ALL || r.final_category === filter) &&
      (!appliedQuery || `${r.title} ${r.address}`.toLowerCase().includes(appliedQuery.toLowerCase())),
  );

  const chosen = visibleRequests.find(r => r.id === selectedRequestId) ?? null;
  const target = chosen ? findNearestPoints(chosen, points)[0] ?? null : null;
  const speedKmh = config?.impact_rates.avg_speed_kmh ?? 15;

  const mapMarkers: EcoMapMarker[] = [
    ...visibleRequests.map(f => ({
      key: `req-${f.id}`,
      lat: Number(f.latitude),
      lng: Number(f.longitude),
      kind: (f.final_category === FOOD_CATEGORY.RECYCLING ? 'RECYCLING' : 'EDIBLE') as
        | 'RECYCLING'
        | 'EDIBLE',
      fresh: Date.now() - new Date(f.created_at).getTime() < 15 * 60000,
      popup: (
        <div>
          <strong>{f.title || `Заявка #${f.id}`}</strong>
          <p>{f.address}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setSelectedRequestId(f.id);
              mapScrollRef.current?.scrollIntoView({ block: 'center' });
            }}
          >
            Показать маршрут
          </Button>
          {user?.role === USER_ROLE.VOLUNTEER && (
            <Button
              variant="compact"
              onClick={() => {
                void handleAccept(f.id);
              }}
            >
              Взять заявку
            </Button>
          )}
        </div>
      ),
    })),
    ...points
      .filter(p => filter === MAP_FILTER.ALL || filter === MAP_FILTER.POINTS || p.type === filter)
      .map(p => ({
        key: `pt-${p.id}`,
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        kind: 'POINT' as const,
        popup: (
          <span>
            {`${p.name}: ${p.address}`}
            {p.type === 'smart_box' &&
              ` (${p.is_full ? 'Заполнен' : 'Свободен'}, ${p.fill_percent ?? 0}%)`}
          </span>
        ),
      })),
  ];

  const routeLine: [[number, number], [number, number]] | null =
    chosen && target
      ? [
          [Number(chosen.latitude), Number(chosen.longitude)],
          [Number(target.latitude), Number(target.longitude)],
        ]
      : null;

  const filterButtons: [MapFilter, string][] = [
    [MAP_FILTER.ALL, 'Все'],
    [MAP_FILTER.EDIBLE, 'Съедобно'],
    [MAP_FILTER.RECYCLING, 'На переработку'],
    [MAP_FILTER.POINTS, 'Точки приёма'],
  ];

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  return (
    <div className="shell">
      <article className="screen" data-screen={routeName} aria-busy={busy}>
        <ScreenHeader title="Заявки рядом" />

        <div className="scroll screen-enter">
          <div className="map-controls">
            <div className="filters">
              {filterButtons.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`filter ${filter === key ? 'active' : ''}`}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <form id="search-form" className="row" onSubmit={handleSearchSubmit}>
              <input
                className="input"
                name="query"
                aria-label="Поиск по адресу"
                placeholder="Название или адрес"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
              />
              <button type="submit" className="icon-button" aria-label="Найти">
                <Icon name="search" />
              </button>
            </form>
          </div>

          <div className="map-viewport" ref={mapScrollRef}>
            <EcoMap
              id="requests-map"
              ariaLabel="Карта заявок"
              markers={mapMarkers}
              routeLine={routeLine}
            />
          </div>

          <div className="map-results">
            <div className="route-summary" aria-live="polite">
              {chosen && target && (
                <section className="card" aria-label="Маршрут доставки">
                  <button type="button" className="icon-button route-summary-close" aria-label="Закрыть маршрут" onClick={() => setSelectedRequestId(null)}>
                    <Icon name="x" />
                  </button>
                  <strong>
                    ~{target.distance.toFixed(1)} км по прямой · ~
                    {Math.max(1, Math.ceil((target.distance / speedKmh) * 60))} мин при {speedKmh}{' '}
                    км/ч
                  </strong>
                  <p>{target.name} · уточните приём заранее</p>
                  <a
                    className="inline-link"
                    href={twoGisRouteUrl(chosen, target)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть маршрут в 2GIS ↗
                  </a>
                </section>
              )}
            </div>

            <div className="request-list">
              {filter === MAP_FILTER.POINTS ? (
                points.length > 0 ? (
                  points.map(p => (
                    <div key={p.id} className="card">
                      <div className="row between wrap gap8">
                        <h3>{p.name}</h3>
                        {p.type === 'smart_box' && (
                          <span className={`badge ${p.is_full ? 'red' : ''}`}>
                            {p.is_full ? `Заполнен (${p.fill_percent ?? 0}%)` : `Свободен (${p.fill_percent ?? 0}%)`}
                          </span>
                        )}
                      </div>
                      {p.type === 'smart_box' ? (
                        <span className="badge blue">Умный эко-бокс</span>
                      ) : (
                        <CategoryBadge category={p.type} />
                      )}
                      <p>{p.address}</p>
                    </div>
                  ))
                ) : (
                  <EmptyState message="Точек приёма пока нет." />
                )
              ) : visibleRequests.length > 0 ? (
                visibleRequests.map(r => (
                  <RequestCard
                    key={r.id}
                    food={r}
                    busy={busy}
                    onShowRoute={reqId => {
                      setSelectedRequestId(reqId);
                      mapScrollRef.current?.scrollIntoView({ block: 'center' });
                    }}
                    onAccept={reqId => {
                      void handleAccept(reqId);
                    }}
                  />
                ))
              ) : (
                <EmptyState
                  message="Активных заявок нет."
                  action={
                    filter !== MAP_FILTER.ALL || appliedQuery ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setFilter(MAP_FILTER.ALL);
                          setSearchInput('');
                          setAppliedQuery('');
                        }}
                      >
                        Сбросить фильтры
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          void loadScreen();
                        }}
                      >
                        Обновить
                      </Button>
                    )
                  }
                />
              )}
            </div>
          </div>
        </div>

        <TabBar active="map" />
      </article>
    </div>
  );
}
