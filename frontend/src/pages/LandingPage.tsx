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
            <div className="home-hero">
              <h1>
                <span className="hero-accent">Спасаем</span> еду в {config.city_prepositional}
              </h1>
            </div>

            <div className="hero-card">
              <div className="hero-card-top">
                <div className="hero-card-copy">
                  <p>Отдайте лишнюю еду курьеру за пару минут</p>
                </div>
                <img className="hero-card-photo" src="/assets/plov.jpg" alt="Домашний плов" />
              </div>
              <Button icon="plus" onClick={() => go('create')}>
                Отдать еду
              </Button>
            </div>

            <Button
              variant="secondary"
              icon="camera"
              data-testid="home-qr-scan-btn"
              onClick={() => setQrScannerOpen(true)}
            >
              Сканировать QR
            </Button>

            <Button variant="secondary" icon="map" onClick={() => go('map')}>
              Карта заявок
            </Button>

            <div className="card home-stats">
              <h3>Статистика</h3>
              <div className="metrics">
                <div className="metric">
                  <strong>{stats?.saved_edible_weight_kg ?? 0} кг</strong>
                  <p>еды спасено</p>
                </div>
                <div className="metric">
                  <strong>{stats?.recycled_weight_kg ?? 0} кг</strong>
                  <p>на переработку</p>
                </div>
                <div className="metric">
                  <strong>{stats?.total_requests ?? 0}</strong>
                  <p>заявок</p>
                </div>
              </div>
            </div>

          </div>

          <div className="home-impact">
            <section className="card impact-calculator">
              <h3>Калькулятор пользы</h3>
              <label>
                <strong id="weekly-value">{weeklyKg} кг</strong>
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
                <div className="metrics">
                  <div>
                    <strong>{impact.portions}</strong>
                    <p>порций в год</p>
                  </div>
                  <div>
                    <strong>{impact.co2} кг</strong>
                    <p>CO₂ в год</p>
                  </div>
                  <div>
                    <strong>~{impact.points}</strong>
                    <p>баллов в год</p>
                  </div>
                </div>
              </div>
              <small>Оценка за год при еженедельной передаче</small>
            </section>

            <section>
              <h3>Последние заявки</h3>
              <div className="rescue-feed">
                {recent.length > 0 ? (
                  recent.map(r => (
                    <div key={r.id} className="card">
                      <strong>
                        {r.title || 'Партия еды'} · {r.weight_kg} кг
                      </strong>
                      <p>{r.address}</p>
                      <small>
                        {formatMinutesAgo(r.updated_at)} мин назад · {getStatusLabel(r.status)}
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
