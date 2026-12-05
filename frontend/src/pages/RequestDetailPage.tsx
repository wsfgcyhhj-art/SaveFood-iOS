import { useCallback, useEffect, useState } from 'react';
import { requestsApi } from '../api/requests.api';
import { EcoMap, type EcoMapMarker } from '../components/map/EcoMap';
import { BadgePill, CategoryBadge, StatusBadge } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState, SafetyNote } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { SafetyStrip } from '../components/ui/SafetyStrip';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { StatusLine } from '../components/ui/StatusLine';
import { TabBar } from '../components/ui/TabBar';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useDonorDraft } from '../context/DonorDraftContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { DropoffPoint, FoodRequest } from '../types';
import { REQUEST_STATUS, USER_ROLE } from '../types';
import { telHref } from '../utils/format';
import { findNearestPoints, osmPointUrl, twoGisPointUrl, twoGisRouteUrl } from '../utils/geo';

export function RequestDetailPage() {
  const { user } = useAuth();
  const { getStatusLabel } = useConfig();
  const { id, go, setReturnHash } = useRouter();
  const { loadForEdit } = useDonorDraft();
  const { showMessage, showError } = useToast();

  const [food, setFood] = useState<FoodRequest | null>(null);
  const [points, setPoints] = useState<DropoffPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const requestId = Number(id);
  const backRoute = user?.role === USER_ROLE.DONOR ? 'tracker' : 'map';

  const loadDetail = useCallback(async () => {
    if (!requestId) {
      setFood(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [reqData, pts] = await Promise.all([
        requestsApi.getById(requestId).catch(() => null),
        requestsApi.listDropoffPoints(),
      ]);
      setFood(reqData);
      setPoints(pts);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [requestId, showError]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (loading) {
    return <Skeleton />;
  }

  if (!food) {
    return (
      <div className="shell">
        <article className="screen" data-screen="request">
          <ScreenHeader title="Заявка" backRoute={backRoute} />
          <div className="scroll content narrow">
            <EmptyState
              message="Заявка не найдена или была удалена."
              action={
                <Button variant="secondary" onClick={() => go('map')}>
                  На карту заявок
                </Button>
              }
            />
          </div>
          <TabBar active={backRoute} />
        </article>
      </div>
    );
  }

  const isVolunteer = user?.role === USER_ROLE.VOLUNTEER;
  const mine = Boolean(user && food.volunteer === user.id);
  const target = findNearestPoints(food, points)[0];
  const phone = (food.contact_phone || '').trim();

  const handleAccept = async () => {
    setBusy(true);
    try {
      await requestsApi.accept(food.id);
      go('inspection', food.id);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async () => {
    setBusy(true);
    try {
      await loadForEdit(food.id);
      go('create');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await requestsApi.remove(food.id);
      showMessage('Заявка отменена.');
      go('tracker');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const pos: [number, number] = [Number(food.latitude), Number(food.longitude)];
  const markers: EcoMapMarker[] = [
    {
      key: `food-${food.id}`,
      lat: pos[0],
      lng: pos[1],
      kind: food.final_category === 'RECYCLING' ? 'RECYCLING' : 'EDIBLE',
      tooltip: food.title || 'Место забора',
    },
  ];
  let routeLine: [[number, number], [number, number]] | null = null;
  if (target) {
    const dst: [number, number] = [Number(target.latitude), Number(target.longitude)];
    markers.push({
      key: `pt-${target.id}`,
      lat: dst[0],
      lng: dst[1],
      kind: 'POINT',
      tooltip: target.name,
    });
    routeLine = [pos, dst];
  }

  let footerContent: JSX.Element | null = null;
  const canAccept =
    food.status === REQUEST_STATUS.CREATED || food.status === REQUEST_STATUS.READY_FOR_PICKUP;
  if (isVolunteer && canAccept && food.donor !== user?.id) {
    footerContent = (
      <Button
        icon="arrow-right"
        disabled={busy}
        onClick={() => {
          void handleAccept();
        }}
      >
        Взять заявку
      </Button>
    );
  } else if (isVolunteer && mine && food.status === REQUEST_STATUS.ACCEPTED) {
    footerContent = (
      <Button icon="check" disabled={busy} onClick={() => go('inspection', food.id)}>
        Осмотр и забор
      </Button>
    );
  } else if (isVolunteer && mine && food.status === REQUEST_STATUS.PICKED_UP) {
    footerContent = (
      <Button icon="route" disabled={busy} onClick={() => go('delivery', food.id)}>
        Перейти к доставке
      </Button>
    );
  } else if (!user && canAccept) {
    footerContent = (
      <Button
        icon="user"
        onClick={() => {
          setReturnHash(`request/${food.id}`);
          go('auth');
        }}
      >
        Войти, чтобы взять заявку
      </Button>
    );
  } else if (user && user.id === food.donor && food.status === REQUEST_STATUS.CREATED) {
    footerContent = (
      <div className="row">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            void handleEdit();
          }}
        >
          Редактировать
        </Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            void handleCancel();
          }}
        >
          Отменить заявку
        </Button>
      </div>
    );
  }

  return (
    <div className="shell">
      <article className="screen" data-screen="request" aria-busy={busy}>
        <ScreenHeader
          title={`Заявка #${food.id}`}
          subtitle={getStatusLabel(food.status)}
          backRoute={backRoute}
        />

        <div className="scroll content narrow screen-enter">
          {food.photo ? (
            <img
              className="food-photo food-photo--detail"
              src={food.photo}
              alt={food.title || 'Фото еды'}
            />
          ) : (
            <div className="request-thumb request-thumb--detail">
              <Icon name="package" size="large" />
            </div>
          )}

          <div className="card">
            <h2>{food.title || `Заявка #${food.id}`}</h2>
            <div className="row wrap">
              <CategoryBadge category={food.final_category} />
              <StatusBadge status={food.status} neutral />
              <BadgePill tone="blue" icon="package">
                {food.weight_kg} кг
              </BadgePill>
            </div>
            <StatusLine status={food.status} />
            <div className="liability-note">
              <Icon name="shield-check" size="small" />
              <p>Ответственность за качество и свежесть продуктов несёт отправитель. Осмотрите партию перед передачей.</p>
            </div>
            <p>{food.description}</p>
            <div className="detail-meta">
              <div className="detail-meta-row">
                <span>Вес</span>
                <strong>
                  {food.weight_kg} кг{food.portions ? ` · ${food.portions} порц.` : ''}
                </strong>
              </div>
              <div className="detail-meta-row">
                <span>Адрес</span>
                <strong>{food.address}</strong>
              </div>
              <div className="detail-meta-row">
                <span>Окно забора</span>
                <strong>{food.pickup_time_window || 'По договорённости'}</strong>
              </div>
              {food.expiry_info && (
                <div className="detail-meta-row">
                  <span>Срок / дата</span>
                  <strong>{food.expiry_info}</strong>
                </div>
              )}
              {food.storage_conditions && (
                <div className="detail-meta-row">
                  <span>Хранение</span>
                  <strong>{food.storage_conditions}</strong>
                </div>
              )}
              <div className="detail-meta-row">
                <span>Телефон отправителя</span>
                <strong>
                  {phone ? (
                    <a className="phone-link" href={`tel:${telHref(phone)}`}>
                      <Icon name="phone" size="small" />
                      <span>{phone}</span>
                    </a>
                  ) : (
                    'Откроется после принятия'
                  )}
                </strong>
              </div>
            </div>
          </div>

          <div className="card">
            <h3>Оценка еды</h3>
            <div className="row wrap">
              <CategoryBadge category={food.final_category} />
              <strong>{food.food_type || 'Продукты питания'}</strong>
            </div>
            <SafetyStrip
              aiCategory={food.ai_category}
              finalCategory={food.final_category}
              storageRequirement={food.storage_requirement}
              safeWindowHours={food.safe_window_hours}
              estimatedPortions={food.estimated_portions}
            />
            <p>{food.ai_comment || 'Оценка ИИ предварительная. Нужен осмотр волонтёра.'}</p>
            <p className="caption">
              {food.points_awarded ? 'Начислено' : 'Награда за забор'}: {food.points_reward} баллов
            </p>
          </div>

          {food.status === REQUEST_STATUS.DELIVERED &&
            (food.delivery_photo ||
              (food.delivery_distance_m !== null && food.delivery_distance_m !== undefined)) && (
              <div className="card antifraud-card" data-testid="request-delivery-proof">
                <h3>Подтверждение доставки</h3>
                {food.delivery_photo && (
                  <img
                    className="delivery-proof-preview"
                    src={food.delivery_photo}
                    alt="Фото подтверждения доставки"
                  />
                )}
                {food.delivery_distance_m !== null && food.delivery_distance_m !== undefined && (
                  <BadgePill tone={food.gps_verified ? 'green' : 'amber'} icon="map-pin">
                    {food.gps_verified
                      ? `GPS подтверждён (${food.delivery_distance_m} м от точки)`
                      : `GPS расхождение (${food.delivery_distance_m} м от точки)`}
                  </BadgePill>
                )}
              </div>
            )}

          <div className="card">
            <h3>На карте</h3>
            <EcoMap
              id="detail-map"
              ariaLabel="Карта точки забора"
              center={pos}
              zoom={15}
              markers={markers}
              routeLine={routeLine}
            />
            {target && (
              <p className="caption muted">
                Ближайшая точка приёма: {target.name} (~{target.distance.toFixed(1)} км по прямой)
              </p>
            )}
            <div className="detail-links">
              <a
                className="inline-link"
                href={target ? twoGisRouteUrl(food, target) : twoGisPointUrl(food)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {target ? 'Построить маршрут в 2GIS ↗' : 'Открыть точку в 2GIS ↗'}
              </a>
              <a
                className="inline-link"
                href={osmPointUrl(food)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Открыть в OpenStreetMap ↗
              </a>
            </div>
          </div>

          <SafetyNote text="Волонтёр проверит еду при заборе." />
        </div>

        {footerContent ? (
          <footer className="screen-footer">{footerContent}</footer>
        ) : (
          <TabBar active={backRoute} />
        )}
      </article>
    </div>
  );
}
