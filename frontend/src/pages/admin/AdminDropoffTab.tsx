import { useState, type FormEvent } from 'react';
import { LocationPickerMap } from '../../components/map/LocationPickerMap';
import { BadgePill, FacilityBadge } from '../../components/ui/BadgePill';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useConfig } from '../../context/ConfigContext';
import type { AdminDropoffPoint, AdminDropoffPointPayload, FacilityKind } from '../../types';
import { FACILITY_KIND, FOOD_CATEGORY } from '../../types';

interface DropoffFormState {
  id: number | null;
  name: string;
  facility_kind: FacilityKind;
  address: string;
  latitude: string;
  longitude: string;
  daily_limit_kg: string;
  contact_phone: string;
  working_hours: string;
  is_active: boolean;
}

export interface AdminDropoffTabProps {
  points: AdminDropoffPoint[];
  busy: boolean;
  onSavePoint: (id: number | null, payload: AdminDropoffPointPayload) => Promise<void>;
  onTogglePoint: (point: AdminDropoffPoint) => Promise<void>;
  onDeletePoint: (id: number) => Promise<void>;
}

export function AdminDropoffTab({
  points,
  busy,
  onSavePoint,
  onTogglePoint,
  onDeletePoint,
}: AdminDropoffTabProps) {
  const { config } = useConfig();
  const defaultLat = config ? config.map_default_center.lat.toFixed(6) : '';
  const defaultLng = config ? config.map_default_center.lng.toFixed(6) : '';

  const emptyForm = (): DropoffFormState => ({
    id: null,
    name: '',
    facility_kind: FACILITY_KIND.SHELTER,
    address: '',
    latitude: defaultLat,
    longitude: defaultLng,
    daily_limit_kg: '',
    contact_phone: '',
    working_hours: '09:00–21:00',
    is_active: true,
  });

  const [form, setForm] = useState<DropoffFormState>(emptyForm);

  const loadPointToForm = (p: AdminDropoffPoint) => {
    setForm({
      id: p.id,
      name: p.name || '',
      facility_kind:
        p.facility_kind ||
        (p.type === FOOD_CATEGORY.EDIBLE ? FACILITY_KIND.SHELTER : FACILITY_KIND.FARM),
      address: p.address || '',
      latitude: String(p.latitude),
      longitude: String(p.longitude),
      daily_limit_kg: p.daily_limit_kg ?? '',
      contact_phone: p.contact_phone || '',
      working_hours: p.working_hours || '',
      is_active: Boolean(p.is_active),
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload: AdminDropoffPointPayload = {
      name: form.name.trim(),
      facility_kind: form.facility_kind,
      address: form.address.trim(),
      latitude: form.latitude.trim(),
      longitude: form.longitude.trim(),
      daily_limit_kg: form.daily_limit_kg.trim() || null,
      contact_phone: form.contact_phone.trim(),
      working_hours: form.working_hours.trim(),
      is_active: form.is_active,
    };
    await onSavePoint(form.id, payload);
    setForm(emptyForm());
  };

  return (
    <>
      <div className="admin-grid-map">
        <section className="card">
          <div className="row between wrap">
            <div>
              <h3>Интерактивная карта ({config?.city ?? 'город'})</h3>
              <p className="caption muted">
                Нажмите на любую точку карты, чтобы подставить координаты lat / lng в форму.
              </p>
            </div>
            <BadgePill tone="blue" icon="map-pin">
              {points.length} точек
            </BadgePill>
          </div>
          <LocationPickerMap
            id="admin-dropoff-map"
            ariaLabel="Карта точек приёма"
            className=""
            latitude={form.latitude}
            longitude={form.longitude}
            zoom={12}
            points={points}
            onPick={(lat, lng) => setForm(prev => ({ ...prev, latitude: lat, longitude: lng }))}
            onPointClick={p => loadPointToForm(p as AdminDropoffPoint)}
          />
        </section>

        <section className="card">
          <h3>{form.id ? `Редактировать точку #${form.id}` : 'Новая точка приёма'}</h3>
          <form
            id="admin-dropoff-form"
            className="column"
            onSubmit={e => {
              void handleSubmit(e);
            }}
          >
            <label className="field">
              <span>Название точки</span>
              <input
                className="input"
                name="name"
                value={form.name}
                placeholder="Например: Приют «Мээрим»"
                onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
                required
              />
            </label>
            <label className="field">
              <span>Тип точки</span>
              <select
                className="input"
                name="facility_kind"
                value={form.facility_kind}
                onChange={e =>
                  setForm(prev => ({ ...prev, facility_kind: e.target.value as FacilityKind }))
                }
              >
                <option value={FACILITY_KIND.SHELTER}>Приют / столовая (Съедобно)</option>
                <option value={FACILITY_KIND.FARM}>Эко-ферма (Переработка)</option>
                <option value={FACILITY_KIND.COMPOST}>Компост / биогаз (Переработка)</option>
                <option value={FACILITY_KIND.SMART_BOX}>Умный эко-бокс (Physical AI)</option>
              </select>
            </label>
            <label className="field">
              <span>Адрес в {config?.city_prepositional ?? 'городе'}</span>
              <input
                className="input"
                name="address"
                value={form.address}
                placeholder="Адрес улицы и дома"
                onChange={e => setForm(prev => ({ ...prev, address: e.target.value }))}
                required
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Широта (lat)</span>
                <input
                  className="input"
                  name="latitude"
                  type="number"
                  step="0.000001"
                  value={form.latitude}
                  onChange={e => setForm(prev => ({ ...prev, latitude: e.target.value }))}
                  required
                />
              </label>
              <label className="field">
                <span>Долгота (lng)</span>
                <input
                  className="input"
                  name="longitude"
                  type="number"
                  step="0.000001"
                  value={form.longitude}
                  onChange={e => setForm(prev => ({ ...prev, longitude: e.target.value }))}
                  required
                />
              </label>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>Лимит приёма (кг/день)</span>
                <input
                  className="input"
                  name="daily_limit_kg"
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.daily_limit_kg}
                  placeholder="100"
                  onChange={e => setForm(prev => ({ ...prev, daily_limit_kg: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Часы работы</span>
                <input
                  className="input"
                  name="working_hours"
                  value={form.working_hours}
                  placeholder="09:00–21:00"
                  onChange={e => setForm(prev => ({ ...prev, working_hours: e.target.value }))}
                />
              </label>
            </div>
            <label className="field">
              <span>Контактный телефон</span>
              <input
                className="input"
                name="contact_phone"
                value={form.contact_phone}
                placeholder="+996 XXX XXX XXX"
                onChange={e => setForm(prev => ({ ...prev, contact_phone: e.target.value }))}
              />
            </label>
            <label className="admin-check-row">
              <input
                type="checkbox"
                name="is_active"
                checked={form.is_active}
                onChange={e => setForm(prev => ({ ...prev, is_active: e.target.checked }))}
              />
              <span>Точка активна и отображается на карте</span>
            </label>
            <div className="row gap8">
              <Button type="submit" disabled={busy}>
                {form.id ? 'Сохранить точку' : 'Создать точку приёма'}
              </Button>
              {form.id && (
                <Button variant="ghost" onClick={() => setForm(emptyForm())}>
                  Отмена
                </Button>
              )}
            </div>
          </form>
        </section>
      </div>

      <section className="column">
        <h3>Существующие точки приёма ({points.length})</h3>
        <div className="admin-points-grid" data-testid="admin-dropoff-list">
          {points.length > 0 ? (
            points.map(p => (
              <article key={p.id} className="card" data-admin-point-id={p.id}>
                <div className="row between wrap gap8">
                  <strong>{p.name}</strong>
                  <div className="row wrap gap8">
                    <FacilityBadge
                      kind={
                        p.facility_kind ||
                        (p.type === FOOD_CATEGORY.EDIBLE
                          ? FACILITY_KIND.SHELTER
                          : FACILITY_KIND.FARM)
                      }
                    />
                    <BadgePill
                      tone={p.is_active ? 'green' : 'red'}
                      icon={p.is_active ? 'check' : 'x'}
                    >
                      {p.is_active ? 'Активна' : 'Отключена'}
                    </BadgePill>
                  </div>
                </div>
                <p className="caption">{p.address}</p>
                <p className="caption muted">
                  Координаты: {p.latitude}, {p.longitude}
                  {p.daily_limit_kg ? ` · Лимит: ${p.daily_limit_kg} кг/день` : ''}
                  {p.working_hours ? ` · ${p.working_hours}` : ''}
                </p>
                <div className="admin-action-row">
                  <Button variant="secondary" icon="settings" onClick={() => loadPointToForm(p)}>
                    Редактировать
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      void onTogglePoint(p);
                    }}
                  >
                    {p.is_active ? 'Отключить' : 'Включить'}
                  </Button>
                  <Button
                    variant="danger"
                    icon="x"
                    disabled={busy}
                    onClick={() => {
                      if (form.id === p.id) setForm(emptyForm());
                      void onDeletePoint(p.id);
                    }}
                  >
                    Удалить
                  </Button>
                </div>
              </article>
            ))
          ) : (
            <EmptyState message="Точек приёма пока нет." />
          )}
        </div>
      </section>
    </>
  );
}
