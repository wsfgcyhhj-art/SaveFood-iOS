import { useConfig } from '../../context/ConfigContext';
import type { AdminFoodDistribution, AdminOverview, IconName } from '../../types';
import { formatDateTime } from '../../utils/format';
import { BadgePill } from '../../components/ui/BadgePill';
import { Button } from '../../components/ui/Button';

function FoodDistributionChart({ dist }: { dist: AdminFoodDistribution | undefined }) {
  const shelters = Number(dist?.shelters_kg ?? 0);
  const recycling = Number(dist?.recycling_kg ?? 0);
  const b2b = Number(dist?.b2b_kg ?? 0);
  const total = shelters + recycling + b2b;
  const r = 64;
  const c = 2 * Math.PI * r;
  const slices = [
    { key: 'shelters', label: 'В приюты', kg: shelters, count: dist?.shelters_count ?? 0, color: '#16A34A' },
    { key: 'recycling', label: 'Фермерам на переработку', kg: recycling, count: dist?.recycling_count ?? 0, color: '#F59E0B' },
    { key: 'b2b', label: 'B2B-партии', kg: b2b, count: dist?.b2b_count ?? 0, color: '#0284C7' },
  ];

  let offset = 0;

  return (
    <div className="dist-layout">
      <div className="dist-donut" role="img" aria-label="Распределение еды по потокам">
        <svg viewBox="0 0 180 180">
          <circle cx={90} cy={90} r={r} fill="none" stroke="#EDF3EF" strokeWidth={22} />
          {total > 0 ? (
            slices.map(s => {
              const len = (s.kg / total) * c;
              const dashOffset = -offset;
              offset += len;
              return (
                <circle
                  key={s.key}
                  cx={90}
                  cy={90}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={22}
                  strokeDasharray={`${len.toFixed(2)} ${(c - len).toFixed(2)}`}
                  strokeDashoffset={dashOffset.toFixed(2)}
                />
              );
            })
          ) : (
            <circle cx={90} cy={90} r={r} fill="none" stroke="#E2ECE6" strokeWidth={22} />
          )}
        </svg>
        <div className="dist-donut-center">
          <strong>{total.toFixed(1)} кг</strong>
          <span>всего потоков</span>
        </div>
      </div>

      <div className="dist-bars">
        {slices.map(s => {
          const pct = total > 0 ? Math.round((s.kg / total) * 100) : 0;
          return (
            <div key={s.key} className="dist-row">
              <div className="dist-row-head">
                <span>
                  <i className="dist-dot" style={{ background: s.color }} />
                  {s.label}
                </span>
                <strong>
                  {s.kg.toFixed(1)} кг · {pct}% ({s.count})
                </strong>
              </div>
              <div className="dist-track">
                <div className="dist-fill" style={{ width: `${pct}%`, background: s.color }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface AdminOverviewTabProps {
  overview: AdminOverview | null;
  busy: boolean;
  onRefresh: () => void;
}

export function AdminOverviewTab({ overview, busy, onRefresh }: AdminOverviewTabProps) {
  const { config, botHandle, getRoleLabel } = useConfig();
  const byRole = overview?.users_by_role ?? {};
  const vols = overview?.top_volunteers ?? [];
  const logs = overview?.recent_notifications ?? [];
  const co2PerKg = config?.impact_rates.co2_per_kg ?? 2.5;

  return (
    <>
      <section className="kpi-grid" aria-label="Ключевые показатели">
        <div className="kpi-card">
          <span className="kpi-label">Спасённая еда</span>
          <strong className="kpi-value" data-testid="kpi-saved-kg">
            {overview?.saved_edible_kg ?? 0} кг
          </strong>
          <span className="kpi-sub">Подтверждено забором и доставкой</span>
        </div>
        <div className="kpi-card kpi-card--amber">
          <span className="kpi-label">Переработанная органика</span>
          <strong className="kpi-value" data-testid="kpi-recycled-kg">
            {overview?.recycled_kg ?? 0} кг
          </strong>
          <span className="kpi-sub">На эко-фермы и в компост</span>
        </div>
        <div className="kpi-card kpi-card--blue">
          <span className="kpi-label">Предотвращённый CO₂</span>
          <strong className="kpi-value" data-testid="kpi-co2-kg">
            {overview?.co2_prevented_kg ?? 0} кг
          </strong>
          <span className="kpi-sub">Оценка {co2PerKg} кг CO₂ на 1 кг еды</span>
        </div>
        <div className="kpi-card kpi-card--dark">
          <span className="kpi-label">Пользователи</span>
          <strong className="kpi-value" data-testid="kpi-users-total">
            {overview?.users_total ?? 0}
          </strong>
          <div className="role-pills">
            <span className="role-pill">Доноры: {byRole.donor ?? 0}</span>
            <span className="role-pill">Волонтёры: {byRole.volunteer ?? 0}</span>
            <span className="role-pill">Менеджеры: {byRole.manager ?? 0}</span>
            <span className="role-pill">B2B: {byRole.business ?? byRole.b2b ?? 0}</span>
            <span className="role-pill">Фермеры: {byRole.farmer ?? 0}</span>
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Заявки платформы</span>
          <strong className="kpi-value" data-testid="kpi-requests">
            {overview?.requests_active ?? 0} / {overview?.requests_completed ?? 0}
          </strong>
          <span className="kpi-sub">
            Активных: {overview?.requests_active ?? 0} · Завершено:{' '}
            {overview?.requests_completed ?? 0} · Всего: {overview?.requests_total ?? 0}
          </span>
        </div>
        <div className="kpi-card kpi-card--amber">
          <span className="kpi-label">Выданные купоны</span>
          <strong className="kpi-value" data-testid="kpi-coupons">
            {overview?.coupons_issued ?? 0}
          </strong>
          <span className="kpi-sub">
            Активных наград: {overview?.active_rewards_count ?? 0} · Точек приёма:{' '}
            {overview?.dropoff_points_count ?? 0}
          </span>
        </div>
      </section>

      <div className="admin-grid-2">
        <section className="card">
          <h3>Распределение еды по потокам</h3>
          <p className="caption muted">
            Соотношение объёма: приюты, переработка на фермах и B2B-партии HoReCa.
          </p>
          <FoodDistributionChart dist={overview?.food_distribution} />
        </section>

        <section className="card">
          <h3>Топ-волонтёры ({config?.city ?? 'город'})</h3>
          <p className="caption muted">Лидеры по доставленным партиям и спасённым килограммам.</p>
          <div className="volunteer-rank-list">
            {vols.length > 0 ? (
              vols.map((v, idx) => (
                <div key={v.id} className="volunteer-rank-row">
                  <span className={`rank-num ${idx < 3 ? `top-${idx + 1}` : ''}`}>#{idx + 1}</span>
                  <div className="column gap4 fill">
                    <strong>{v.full_name}</strong>
                    <span className="caption muted">
                      {v.organization_name || 'Без организации'} · {v.deliveries_count} доставок
                    </span>
                  </div>
                  <strong>{v.saved_kg} кг</strong>
                </div>
              ))
            ) : (
              <p className="muted">Пока нет завершённых доставок.</p>
            )}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="row between wrap">
          <div>
            <h3>Живая лента логов Telegram-бота {botHandle}</h3>
            <p className="caption muted">Последние 15 записей NotificationLog по событиям платформы.</p>
          </div>
          <Button
            variant="secondary"
            icon="loader-circle"
            disabled={busy}
            style={{ width: 'auto', height: 38, minHeight: 38, fontSize: 12 }}
            onClick={onRefresh}
          >
            Обновить ленту
          </Button>
        </div>
        <div className="tg-feed" data-testid="admin-tg-feed">
          {logs.length > 0 ? (
            logs.map(log => {
              const stTone =
                log.status === 'sent'
                  ? 'green'
                  : log.status === 'failed'
                    ? 'red'
                    : log.status === 'pending'
                      ? 'amber'
                      : 'blue';
              const stIcon: IconName = log.status === 'failed' ? 'x' : 'check';
              return (
                <div key={log.id} className="tg-feed-item">
                  <div className="tg-feed-meta">
                    <BadgePill tone="neutral" icon="mail">
                      {log.event}
                    </BadgePill>
                    <BadgePill tone={stTone} icon={stIcon}>
                      {log.status}
                    </BadgePill>
                    <strong>{log.user_name}</strong>
                    <span>({getRoleLabel(log.user_role)})</span>
                    <span>{formatDateTime(log.created_at)}</span>
                    {log.error && <span className="error-message">{log.error}</span>}
                  </div>
                  <div className="tg-feed-text">{log.text}</div>
                </div>
              );
            })
          ) : (
            <p className="muted">Событий в журнале Telegram пока нет.</p>
          )}
        </div>
      </section>
    </>
  );
}
