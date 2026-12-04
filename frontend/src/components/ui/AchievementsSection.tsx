import { useConfig } from '../../context/ConfigContext';
import type { AchievementsResponse, LeaderboardEntry } from '../../types';
import { EmptyState } from './EmptyState';

export interface AchievementsSectionProps {
  achievements: AchievementsResponse | null;
  leaders: LeaderboardEntry[];
}

export function AchievementsSection({ achievements, leaders }: AchievementsSectionProps) {
  const { config } = useConfig();
  const badges = achievements?.badges ?? [];

  return (
    <>
      <section className="card">
        <div className="row between wrap gap8">
          <h3>Достижения</h3>
        </div>
        {badges.length > 0 ? (
          <div className="achievement-grid">
            {badges.map(b => (
              <div key={b.id} className={`achievement ${b.earned ? 'earned' : 'locked'}`}>
                <span className="achievement-icon">{b.icon}</span>
                <strong>{b.name}</strong>
                <p className="caption">{b.description}</p>
                <progress max={100} value={b.progress} aria-label={b.name} />
                <small>{b.earned ? 'Получен ✓' : `${b.current} / ${b.target}`}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="caption muted">Бейджи появятся после загрузки статистики.</p>
        )}
      </section>

      <section className="card">
        <h3>Рейтинг ({config?.city ?? 'город'})</h3>
        {leaders.length > 0 ? (
          <ol className="leaderboard">
            {leaders.map((leader, idx) => (
              <li key={`${leader.name}-${idx}`}>
                <span>{leader.name}</span>
                <strong>{leader.saved_kg} кг</strong>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState message="Рейтинг пока пуст." />
        )}
      </section>

    </>
  );
}
