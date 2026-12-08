import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import type { FoodRequest } from '../../types';
import { REQUEST_STATUS, USER_ROLE } from '../../types';
import { CategoryBadge, StatusBadge } from './BadgePill';
import { Button } from './Button';
import { Icon } from './Icon';
import { StatusLine } from './StatusLine';

export interface RequestCardProps {
  food: FoodRequest;
  showOwnerActions?: boolean;
  busy?: boolean;
  onShowRoute?: (id: number) => void;
  onAccept?: (id: number) => void;
  onEdit?: (id: number) => void;
  onCancel?: (id: number) => void;
}

export function RequestCard({
  food,
  showOwnerActions = false,
  busy = false,
  onShowRoute,
  onAccept,
  onEdit,
  onCancel,
}: RequestCardProps) {
  const { user } = useAuth();
  const { go } = useRouter();
  const isVolunteer = user?.role === USER_ROLE.VOLUNTEER;
  const isMine = Boolean(user && food.volunteer === user.id);

  const isRecycle = food.final_category === 'RECYCLING';

  return (
    <div className="card request request-card" data-request-id={food.id}>
      {food.photo ? (
        <img className="food-photo" src={food.photo} alt={food.title || 'Фото еды'} loading="lazy" decoding="async" />
      ) : (
        <div className={`request-thumb ${isRecycle ? 'recycle' : ''}`.trim()}>
          <Icon name={isRecycle ? 'recycle' : 'package'} />
        </div>
      )}
      <div className="row between wrap gap8">
        <div className="row wrap gap8">
          <CategoryBadge category={food.final_category} />
          <StatusBadge status={food.status} neutral />
        </div>
        <strong className="number request-weight">{food.weight_kg} кг</strong>
      </div>
      <h3>{food.title || `Заявка #${food.id}`}</h3>
      <StatusLine status={food.status} />
      {food.description && <p className="muted">{food.description}</p>}
      <p className="caption muted">
        {food.address} · {food.pickup_time_window}
      </p>
      <p className="caption green number">
        {food.points_awarded ? 'Начислено' : 'За забор'}: {food.points_reward} баллов
      </p>

      <Button variant="ghost" icon="chevron-right" onClick={() => go('request', food.id)}>
        Подробнее
      </Button>

      {isVolunteer &&
        food.donor !== user?.id &&
        (food.status === REQUEST_STATUS.CREATED || food.status === REQUEST_STATUS.READY_FOR_PICKUP) && (
        <>
          {onShowRoute && (
            <Button variant="secondary" disabled={busy} onClick={() => onShowRoute(food.id)}>
              Показать маршрут
            </Button>
          )}
          {onAccept && (
            <Button icon="arrow-right" disabled={busy} onClick={() => onAccept(food.id)}>
              Взять заявку
            </Button>
          )}
        </>
      )}

      {isVolunteer && isMine && (food.status === REQUEST_STATUS.ACCEPTED || food.status === REQUEST_STATUS.PICKED_UP) && (
        <Button
          icon="route"
          disabled={busy}
          onClick={() => go(food.status === REQUEST_STATUS.ACCEPTED ? 'inspection' : 'delivery', food.id)}
        >
          {food.status === REQUEST_STATUS.ACCEPTED ? 'Осмотр и забор' : 'Продолжить доставку'}
        </Button>
      )}

      {showOwnerActions && user && food.donor === user.id && food.status === REQUEST_STATUS.CREATED && (
        <div className="row">
          {onEdit && (
            <Button variant="secondary" disabled={busy} onClick={() => onEdit(food.id)}>
              Редактировать
            </Button>
          )}
          {onCancel && (
            <Button variant="danger" disabled={busy} onClick={() => onCancel(food.id)}>
              Отменить заявку
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
