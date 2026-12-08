import { useCallback, useEffect, useRef, useState } from 'react';
import { configApi } from '../api/config.api';
import { requestsApi } from '../api/requests.api';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { QrScannerModal } from '../components/ui/QrScannerModal';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { FoodRequest, StatsSummary } from '../types';
import { formatMinutesAgo } from '../utils/format';
import { computeAnnualImpact } from '../utils/impact';

export function LandingPage() {
  const { user } = useAuth();
  const { config, getRoleLabel, getStatusLabel } = useConfig();
  const { go } = useRouter();
  const { showError } = useToast();

  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [recent, setRecent] = useState<FoodRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [weeklyKg, setWeeklyKg] = useState(5);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const sliderActiveRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const [summary, recentList] = await Promise.all([
        configApi.getStatsSummary(),
        requestsApi.listRecent(4),
      ]);
      setStats(summary);
      setRecent(recentList);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => {
      if (!sliderActiveRef.current) {
        void loadData();
      }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  if (loading || !config) {
    return <Skeleton />;
  }

  const impact = computeAnnualImpact(weeklyKg, config.impact_rates);

  return (
    <div className="shell">
      <article className="screen" data-screen="home">
        <header className="screen-header">
          <BrandLogo />
          <div className="header-actions">
            <button
              type="button"
              className="button secondary app-download-pill"
              data-testid="header-qr-scan-btn"
              aria-label="Сканировать QR"
              onClick={() => setQrScannerOpen(true)}
            >
              <Icon name="camera" size="small" />
              <span>
                <span className="hide-xs">Сканировать </span>QR
              </span>
            </button>
            <Button
              variant="ghost"
              className="home-account-shortcut"
              icon="user"
              onClick={() => go(user ? 'profile' : 'auth')}
            >
              {user ? getRoleLabel(user.role) : 'Войти'}
            </Button>
          </div>
        </header>

        <div className="scroll screen-enter">
          <div className="home-intro">
            <div className="hero-card">
              <h1>
                Спасаем еду в {config.city_prepositional}
              </h1>
              <p className="muted">
                Отдайте лишнюю еду курьеру за пару минут. Пригодные продукты попадут к тем, кому они нужны, а органика — на переработку.
              </p>
              <div className="hero-actions">
                <Button icon="plus" onClick={() => go('create')}>
                  Отдать еду
                </Button>
                <Button variant="secondary" icon="map" onClick={() => go('map')}>
                  Заявки рядом
                </Button>
              </div>
              <img className="hero-photo-wide" src="/assets/plov.jpg" alt="Домашний плов" />
              <Button
                variant="ghost"
                icon="camera"
                data-testid="home-qr-scan-btn"
                onClick={() => setQrScannerOpen(true)}
              >
                Сканировать QR эко-бокса
              </Button>
            </div>

            <div className="card home-stats">
              <h3>Статистика</h3>
              <div className="metric-tiles">
                <div className="metric-tile">
                  <strong>{stats?.saved_edible_weight_kg ?? 0} кг</strong>
                  <span>еды спасено</span>
                </div>
                <div className="metric-tile">
                  <strong>{stats?.recycled_weight_kg ?? 0} кг</strong>
                  <span>на переработку</span>
                </div>
                <div className="metric-tile">
                  <strong>{stats?.total_requests ?? 0}</strong>
                  <span>заявок</span>
                </div>
              </div>
            </div>

          </div>

          <div className="home-impact">
            <section className="card impact-calculator">
              <h3>Калькулятор пользы</h3>
              <p className="caption muted">Сколько еды вы можете передавать каждую неделю?</p>
              <label className="column gap4">
                <span className="row between">
                  <span className="caption muted">Килограммы в неделю</span>
                  <strong id="weekly-value" className="number">{weeklyKg} кг</strong>
                </span>
                <input
                  id="impact-slider"
                  type="range"
                  min={2}
                  max={100}
                  value={weeklyKg}
                  aria-label="Килограммы в неделю"
                  onFocus={() => {
                    sliderActiveRef.current = true;
                  }}
                  onBlur={() => {
                    sliderActiveRef.current = false;
                  }}
                  onChange={e => setWeeklyKg(Number(e.target.value))}
                />
              </label>
              <div id="impact-result">
                <div className="metric-tiles">
                  <div className="metric-tile">
                    <strong>{impact.portions}</strong>
                    <span>порций в год</span>
                  </div>
                  <div className="metric-tile">
                    <strong>{impact.co2} кг</strong>
                    <span>CO₂ в год</span>
                  </div>
                  <div className="metric-tile">
                    <strong>~{impact.points}</strong>
                    <span>баллов в год</span>
                  </div>
                </div>
              </div>
              <small className="muted">Оценка за год при еженедельной передаче</small>
            </section>

            <section className="card">
              <h3>Последние заявки</h3>
              <div className="rescue-feed">
                {recent.length > 0 ? (
                  recent.map(r => (
                    <div key={r.id} className="metric-tile">
                      <div className="row between gap8">
                        <strong className="number">{r.weight_kg} кг</strong>
                        <span className="caption muted">{getStatusLabel(r.status)}</span>
                      </div>
                      <strong>{r.title || 'Партия еды'}</strong>
                      <p className="caption muted">{r.address}</p>
                      <small className="muted">
                        {formatMinutesAgo(r.updated_at)} мин назад
                      </small>
                    </div>
                  ))
                ) : (
                  <EmptyState
                    message="Заявок пока нет."
                    action={
                      <Button variant="secondary" icon="plus" onClick={() => go('create')}>
                        Отдать еду
                      </Button>
                    }
                  />
                )}
              </div>
            </section>
          </div>

          <ol className="home-steps" aria-label="Как передать еду">
            <li className="card"><Icon name="camera" /><strong>Сфотографируйте продукты</strong></li>
            <li className="card"><Icon name="clipboard-list" /><strong>Опубликуйте заявку</strong></li>
            <li className="card"><Icon name="truck" /><strong>Передайте еду волонтёру</strong></li>
          </ol>
        </div>

        <TabBar active="home" />
        <QrScannerModal open={qrScannerOpen} onClose={() => setQrScannerOpen(false)} />
      </article>
    </div>
  );
}
