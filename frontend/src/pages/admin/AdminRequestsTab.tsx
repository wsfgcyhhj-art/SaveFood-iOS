import { useState, type FormEvent } from 'react';
import { BadgePill, CategoryBadge, StatusBadge } from '../../components/ui/BadgePill';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Icon } from '../../components/ui/Icon';
import { useConfig } from '../../context/ConfigContext';
import type { AdminRequestItem, AdminRequestPatch, FoodCategory, RequestStatus } from '../../types';
import { FOOD_CATEGORY, REQUEST_STATUS } from '../../types';
import { formatDateTime, telHref } from '../../utils/format';

export interface AdminRequestsTabProps {
  requests: AdminRequestItem[];
  busy: boolean;
  onPatchRequest: (id: number, payload: AdminRequestPatch, message: string) => Promise<void>;
  onDeleteRequest: (id: number) => Promise<void>;
}

function AdminRequestInlineForm({
  request,
  busy,
  onSave,
  onDelete,
}: {
  request: AdminRequestItem;
  busy: boolean;
  onSave: (weightKg: string, status: RequestStatus) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const { config } = useConfig();
  const [weight, setWeight] = useState(String(request.weight_kg));
  const [status, setStatus] = useState<RequestStatus>(request.status);

  const statusEntries = Object.entries(config?.dictionaries.statuses ?? {}) as [
    RequestStatus,
    string,
  ][];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave(weight.trim(), status);
  };

  return (
    <form
      className="admin-inline-edit"
      data-admin-req-form={request.id}
      onSubmit={e => {
        void handleSubmit(e);
      }}
    >
      <label className="field">
        <span>Вес (кг)</span>
        <input
          className="input"
          name="weight_kg"
          type="number"
          step="0.01"
          min="0.01"
          value={weight}
          onChange={e => setWeight(e.target.value)}
          required
        />
      </label>
      <label className="field">
        <span>Статус</span>
        <select
          className="input"
          name="status"
          value={status}
          onChange={e => setStatus(e.target.value as RequestStatus)}
        >
          {statusEntries.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="secondary" disabled={busy}>
        Сохранить
      </Button>
      <Button
        variant="danger"
        disabled={busy}
        onClick={() => {
          void onDelete();
        }}
      >
        Удалить
      </Button>
    </form>
  );
}

export function AdminRequestsTab({
  requests,
  busy,
  onPatchRequest,
  onDeleteRequest,
}: AdminRequestsTabProps) {
  const { config } = useConfig();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FoodCategory>('all');

  const statusEntries = Object.entries(config?.dictionaries.statuses ?? {}) as [
    RequestStatus,
    string,
  ][];

  const q = search.trim().toLowerCase();
  const filtered = requests.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (categoryFilter === FOOD_CATEGORY.NOT_FOOD) {
      if (r.final_category !== FOOD_CATEGORY.NOT_FOOD && r.ai_category !== FOOD_CATEGORY.NOT_FOOD) {
        return false;
      }
    } else if (categoryFilter !== 'all' && r.final_category !== categoryFilter) {
      return false;
    }
    if (q) {
      const hay = `${r.id} ${r.title} ${r.description} ${r.address} ${r.contact_phone} ${
        r.donor_detail?.full_name || ''
      } ${r.donor_detail?.email || ''} ${r.food_type || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const catButtons: ['all' | FoodCategory, string][] = [
    ['all', 'Все'],
    [FOOD_CATEGORY.EDIBLE, 'Съедобно'],
    [FOOD_CATEGORY.RECYCLING, 'Переработка'],
    [FOOD_CATEGORY.NOT_FOOD, 'Не еда'],
  ];

  return (
    <>
      <section className="card">
        <div className="admin-toolbar">
          <div className="admin-search-wrap">
            <input
              className="input"
              id="admin-req-search"
              type="search"
              value={search}
              placeholder="Поиск по названию, адресу, телефону или донору…"
              aria-label="Поиск заявок"
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <select
            className="input"
            id="admin-req-status"
            aria-label="Фильтр по статусу"
            style={{ width: 'auto', minWidth: 160 }}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="all">Все статусы</option>
            {statusEntries.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className="filters">
            {catButtons.map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`filter ${categoryFilter === k ? 'active' : ''}`}
                onClick={() => setCategoryFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="caption muted" id="admin-req-count">
          Найдено заявок: {filtered.length} из {requests.length}
        </p>
      </section>

      <div className="admin-request-list" data-testid="admin-requests-list">
        {filtered.length > 0 ? (
          filtered.map(r => {
            const phone = (r.contact_phone || r.donor_detail?.phone || '').trim();
            return (
              <article key={r.id} className="card admin-req-card" data-admin-request-id={r.id}>
                <div className="admin-req-head">
                  {r.photo ? (
                    <img
                      className="admin-req-thumb"
                      src={r.photo}
                      alt={r.title || 'Фото еды'}
                    />
                  ) : (
                    <div className="request-thumb">
                      <Icon name="package" />
                    </div>
                  )}
                  <div className="column gap4 fill">
                    <div className="row wrap gap8">
                      <strong>
                        #{r.id} · {r.title || 'Без названия'}
                      </strong>
                    </div>
                    <div className="row wrap gap8">
                      <CategoryBadge category={r.final_category} />
                      <StatusBadge status={r.status} />
                      <BadgePill tone="neutral" icon="package">
                        {r.weight_kg} кг
                      </BadgePill>
                    </div>
                    <span className="caption muted">
                      {r.address} · {formatDateTime(r.created_at)}
                    </span>
                  </div>
                </div>

                <div className="admin-verdict-box">
                  <strong>Gemini Vision:</strong> {r.food_type || 'Продукты'} ({r.ai_category})
                  {r.safe_window_hours ? ` · Окно: ${r.safe_window_hours}ч` : ''}
                  {r.storage_requirement ? ` · ${r.storage_requirement}` : ''}
                  <br />
                  <span>{r.ai_comment || 'Комментарий ИИ отсутствует.'}</span>
                </div>

                {(r.delivery_photo ||
                  (r.delivery_distance_m !== null && r.delivery_distance_m !== undefined)) && (
                  <div className="admin-verdict-box" data-testid={`admin-delivery-proof-${r.id}`}>
                    <div className="row wrap gap8">
                      <strong>Антифрод доставки:</strong>
                      {r.delivery_distance_m !== null && r.delivery_distance_m !== undefined && (
                        <BadgePill tone={r.gps_verified ? 'green' : 'red'} icon="map-pin">
                          {r.gps_verified
                            ? `GPS подтверждён · ${r.delivery_distance_m} м`
                            : `GPS расхождение · ${r.delivery_distance_m} м`}
                        </BadgePill>
                      )}
                    </div>
                    {r.delivery_photo && (
                      <img
                        className="delivery-proof-preview"
                        style={{ marginTop: 8, maxHeight: 120 }}
                        src={r.delivery_photo}
                        alt={`Фото подтверждения доставки #${r.id}`}
                      />
                    )}
                  </div>
                )}

                <div className="row between wrap gap8">
                  <span className="caption">
                    Отправитель:{' '}
                    <strong>{r.donor_detail?.full_name || r.donor_detail?.email || '—'}</strong>
                  </span>
                  {phone ? (
                    <a className="phone-link" href={`tel:${telHref(phone)}`}>
                      <Icon name="phone" size="small" />
                      <span>{phone}</span>
                    </a>
                  ) : (
                    <span className="caption muted">Телефон не указан</span>
                  )}
                </div>

                <div className="admin-action-row">
                  <Button
                    variant={r.final_category === FOOD_CATEGORY.EDIBLE ? 'secondary' : 'primary'}
                    icon="leaf"
                    disabled={busy}
                    onClick={() => {
                      void onPatchRequest(
                        r.id,
                        { final_category: FOOD_CATEGORY.EDIBLE },
                        `Заявка #${r.id} подтверждена как съедобная.`,
                      );
                    }}
                  >
                    Подтвердить съедобность
                  </Button>
                  <Button
                    variant="secondary"
                    icon="recycle"
                    disabled={busy}
                    onClick={() => {
                      void onPatchRequest(
                        r.id,
                        { final_category: FOOD_CATEGORY.RECYCLING },
                        `Заявка #${r.id} переведена в переработку.`,
                      );
                    }}
                  >
                    Перевести в переработку
                  </Button>
                  {r.status !== REQUEST_STATUS.CANCELLED && (
                    <Button
                      variant="danger"
                      icon="x"
                      disabled={busy}
                      onClick={() => {
                        void onPatchRequest(
                          r.id,
                          { status: REQUEST_STATUS.CANCELLED },
                          `Заявка #${r.id} отменена.`,
                        );
                      }}
                    >
                      Отменить заявку
                    </Button>
                  )}
                </div>

                <AdminRequestInlineForm
                  key={`${r.id}-${r.weight_kg}-${r.status}`}
                  request={r}
                  busy={busy}
                  onSave={(weightKg, nextStatus) =>
                    onPatchRequest(
                      r.id,
                      { weight_kg: weightKg, status: nextStatus },
                      `Заявка #${r.id} обновлена.`,
                    )
                  }
                  onDelete={() => onDeleteRequest(r.id)}
                />
              </article>
            );
          })
        ) : (
          <EmptyState message="Заявок по выбранным фильтрам нет." />
        )}
      </div>
    </>
  );
}
