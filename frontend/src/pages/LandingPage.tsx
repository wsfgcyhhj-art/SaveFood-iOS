import { useCallback, useEffect, useRef, useState } from 'react';
import { configApi } from '../api/config.api';
import { requestsApi } from '../api/requests.api';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { EmptyState, SafetyNote } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { FoodRequest, StatsSummary } from '../types';
import { formatMinutesAgo } from '../utils/format';
import { computeAnnualImpact } from '../utils/impact';

export interface LandingPageProps {
  onOpenInstall: () => void;
}

export function LandingPage({ onOpenInstall }: LandingPageProps) {
  const { user } = useAuth();
  const { config, getRoleLabel, getStatusLabel } = useConfig();
  const { go } = useRouter();
  const { showError } = useToast();

  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [recent, setRecent] = useState<FoodRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [weeklyKg, setWeeklyKg] = useState(5);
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
  const portionGrams = Math.round(config.impact_rates.portion_weight_kg * 1000);

  return (
    <div className="shell">
      <article className="screen" data-screen="home">
        <header className="screen-header">
          <BrandLogo />
          <div className="header-actions">
            <button
              type="button"
              className="button secondary app-download-pill"
              data-testid="header-install-btn"
              aria-label="Скачать приложение"
              onClick={onOpenInstall}
            >
              <Icon name="download" size="small" />
              <span>
                <span className="hide-xs">Скачать </span>приложение
              </span>
            </button>
            <Button
              variant="ghost"
              icon="user"
              onClick={() => go(user ? 'profile' : 'auth')}
            >
              {user ? getRoleLabel(user.role) : 'Войти'}
            </Button>
          </div>
        </header>

        <div className="scroll screen-enter">
          <div className="home-hero">
            <h1>
              <span className="hero-accent">Спасаем</span> еду в {config.city_prepositional} —
              кормим людей и <span className="hero-accent">помогаем</span> фермерам
            </h1>
            <p className="muted">
              Передавайте еду людям и на переработку — давайте дадим ей вторую жизнь и получим
              бонусы от партнёров.
            </p>
          </div>

          <div className="hero-card">
            <div className="hero-card-top">
              <div className="hero-card-copy">
                <span className="hero-card-eyebrow">ПОДЕЛИТЕСЬ ТЕПЛОМ</span>
                <p>Хорошая еда нужна кому-то</p>
              </div>
              <img className="hero-card-photo" src="/assets/plov.jpg" alt="Домашний плов" />
            </div>
            <Button icon="plus" onClick={() => go('create')}>
              Отдать еду
            </Button>
          </div>

          <Button variant="secondary" icon="map" onClick={() => go('map')}>
            Карта заявок
          </Button>

          <div className="card install-banner">
            <div className="column gap4">
              <h3>Мобильное приложение {config.app_name}</h3>
              <p>
                Скачайте Android-приложение (APK) или пользуйтесь мобильной веб-версией прямо в
                браузере.
              </p>
            </div>
            <Button icon="smartphone" data-testid="home-install-btn" onClick={onOpenInstall}>
              Скачать приложение
            </Button>
          </div>

          <div className="card">
            <h3>Живой импакт платформы</h3>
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

          <section className="card impact-calculator">
            <span className="eyebrow">Ваш маленький шаг — большой эффект</span>
            <h3>Сколько кг еды в неделю спасает ваш дом или заведение?</h3>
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
            <small>
              Оценка за {config.impact_rates.weeks_per_year} недели: порция {portionGrams} г, CO₂ ×
              {config.impact_rates.co2_per_kg}, баллы ~{config.impact_rates.points_per_kg_estimate}
              /кг. Фактическую награду определяет сервер.
            </small>
          </section>

          <section>
            <h3>{config.city} спасает еду прямо сейчас</h3>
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
                <EmptyState message="Здесь появятся первые спасённые партии." />
              )}
            </div>
          </section>

          <SafetyNote text="Оценка ИИ предварительная. Волонтёр осматривает еду перед забором." />
        </div>

        <TabBar active="home" />
      </article>
    </div>
  );
}
