import { useState, type FormEvent } from 'react';
import { BadgePill } from '../../components/ui/BadgePill';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import type { AdminReward, AdminRewardPayload } from '../../types';
import { partnerVariant } from '../../utils/format';

interface RewardFormState {
  id: number | null;
  sponsor_name: string;
  title: string;
  description: string;
  points_cost: string;
  stock_quantity: string;
  is_active: boolean;
}

const emptyRewardForm = (): RewardFormState => ({
  id: null,
  sponsor_name: '',
  title: '',
  description: '',
  points_cost: '150',
  stock_quantity: '',
  is_active: true,
});

export interface AdminRewardsTabProps {
  rewards: AdminReward[];
  busy: boolean;
  onSaveReward: (id: number | null, payload: AdminRewardPayload) => Promise<void>;
  onToggleReward: (reward: AdminReward) => Promise<void>;
  onDeleteReward: (id: number) => Promise<void>;
}

export function AdminRewardsTab({
  rewards,
  busy,
  onSaveReward,
  onToggleReward,
  onDeleteReward,
}: AdminRewardsTabProps) {
  const [form, setForm] = useState<RewardFormState>(emptyRewardForm);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const stockRaw = form.stock_quantity.trim();
    const payload: AdminRewardPayload = {
      sponsor_name: form.sponsor_name.trim(),
      title: form.title.trim(),
      description: form.description.trim(),
      points_cost: Number(form.points_cost),
      stock_quantity: stockRaw === '' ? null : Number(stockRaw),
      is_active: form.is_active,
    };
    await onSaveReward(form.id, payload);
    setForm(emptyRewardForm());
  };

  return (
    <>
      <div className="admin-grid-2">
        <section className="card">
          <h3>{form.id ? `Редактировать награду #${form.id}` : 'Новая награда партнёра'}</h3>
          <p className="caption muted">
            Активные награды сразу отображаются в магазине бонусов у всех доноров.
          </p>
          <form
            id="admin-reward-form"
            className="column"
            onSubmit={e => {
              void handleSubmit(e);
            }}
          >
            <div className="form-grid">
              <label className="field">
                <span>Партнёр / спонсор</span>
                <input
                  className="input"
                  name="sponsor_name"
                  value={form.sponsor_name}
                  placeholder="Название партнёра"
                  onChange={e => setForm(prev => ({ ...prev, sponsor_name: e.target.value }))}
                  required
                />
              </label>
              <label className="field">
                <span>Цена в баллах</span>
                <input
                  className="input"
                  name="points_cost"
                  type="number"
                  min={1}
                  step={1}
                  value={form.points_cost}
                  onChange={e => setForm(prev => ({ ...prev, points_cost: e.target.value }))}
                  required
                />
              </label>
            </div>
            <label className="field">
              <span>Название награды</span>
              <input
                className="input"
                name="title"
                value={form.title}
                placeholder="Например: Скидка на эко-товары"
                onChange={e => setForm(prev => ({ ...prev, title: e.target.value }))}
                required
              />
            </label>
            <label className="field">
              <span>Описание</span>
              <input
                className="input"
                name="description"
                value={form.description}
                placeholder="Условия получения и действия купона"
                onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Остаток (пусто = безлимит)</span>
                <input
                  className="input"
                  name="stock_quantity"
                  type="number"
                  min={0}
                  step={1}
                  value={form.stock_quantity}
                  placeholder="Безлимит"
                  onChange={e => setForm(prev => ({ ...prev, stock_quantity: e.target.value }))}
                />
              </label>
              <label className="admin-check-row" style={{ alignSelf: 'end' }}>
                <input
                  type="checkbox"
                  name="is_active"
                  checked={form.is_active}
                  onChange={e => setForm(prev => ({ ...prev, is_active: e.target.checked }))}
                />
                <span>Награда активна</span>
              </label>
            </div>
            <div className="row gap8">
              <Button type="submit" disabled={busy}>
                {form.id ? 'Сохранить награду' : 'Добавить награду'}
              </Button>
              {form.id && (
                <Button variant="ghost" onClick={() => setForm(emptyRewardForm())}>
                  Отмена
                </Button>
              )}
            </div>
          </form>
        </section>

        <section className="card">
          <h3>Сводка каталога</h3>
          <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
            <div className="kpi-card">
              <span className="kpi-label">Всего наград</span>
              <strong className="kpi-value">{rewards.length}</strong>
            </div>
            <div className="kpi-card kpi-card--amber">
              <span className="kpi-label">Активных</span>
              <strong className="kpi-value">{rewards.filter(r => r.is_active).length}</strong>
            </div>
          </div>
          <p className="caption muted">
            Совет: вы можете временно скрыть сезонную награду кнопкой «Скрыть» без удаления
            истории выданных купонов.
          </p>
        </section>
      </div>

      <div className="admin-cards-grid" data-testid="admin-rewards-list">
        {rewards.length > 0 ? (
          rewards.map(r => (
            <article key={r.id} className="card" data-admin-reward-id={r.id}>
              <div className="row between wrap gap8">
                <span
                  className={`partner-strip partner-${partnerVariant(r.sponsor_name)}`}
                  style={{ padding: '6px 12px', fontSize: 12 }}
                >
                  {r.sponsor_name}
                </span>
                <BadgePill tone={r.is_active ? 'green' : 'red'} icon={r.is_active ? 'check' : 'x'}>
                  {r.is_active ? 'Активна' : 'Скрыта'}
                </BadgePill>
              </div>
              <h3>{r.title}</h3>
              <p className="caption muted">{r.description || 'Описание не указано'}</p>
              <div className="row wrap gap8">
                <BadgePill icon="gift">{r.points_cost} баллов</BadgePill>
                <BadgePill tone="neutral" icon="package">
                  {r.stock_quantity === null || r.stock_quantity === undefined
                    ? 'Безлимит'
                    : `Остаток: ${r.stock_quantity}`}
                </BadgePill>
                <BadgePill tone="blue" icon="ticket">
                  Обменов: {r.redemptions_count ?? 0}
                </BadgePill>
              </div>
              <div className="admin-action-row">
                <Button
                  variant="secondary"
                  icon="settings"
                  onClick={() =>
                    setForm({
                      id: r.id,
                      sponsor_name: r.sponsor_name || '',
                      title: r.title || '',
                      description: r.description || '',
                      points_cost: String(r.points_cost ?? 100),
                      stock_quantity: r.stock_quantity !== null ? String(r.stock_quantity) : '',
                      is_active: Boolean(r.is_active),
                    })
                  }
                >
                  Редактировать
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    void onToggleReward(r);
                  }}
                >
                  {r.is_active ? 'Скрыть' : 'Активировать'}
                </Button>
                <Button
                  variant="danger"
                  icon="x"
                  disabled={busy}
                  onClick={() => {
                    if (form.id === r.id) setForm(emptyRewardForm());
                    void onDeleteReward(r.id);
                  }}
                >
                  Удалить
                </Button>
              </div>
            </article>
          ))
        ) : (
          <EmptyState message="Каталог наград пуст." />
        )}
      </div>
    </>
  );
}
