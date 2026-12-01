import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import type { AchievementsResponse, LeaderboardEntry } from '../../types';
import { buildImpactStoryCanvas, shareImpactStory, type StoryResult } from '../../utils/stories';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { StoryModal } from './StoryModal';

export interface AchievementsSectionProps {
  achievements: AchievementsResponse | null;
  leaders: LeaderboardEntry[];
}

export function AchievementsSection({ achievements, leaders }: AchievementsSectionProps) {
  const { user } = useAuth();
  const { config, getRoleLabel } = useConfig();
  const { showError } = useToast();
  const [story, setStory] = useState<StoryResult | null>(null);
  const [shareHint, setShareHint] = useState('');
  const [generating, setGenerating] = useState(false);

  const badges = achievements?.badges ?? [];

  const handleOpenStory = async () => {
    if (!config) return;
    setGenerating(true);
    try {
      const result = await buildImpactStoryCanvas({
        user,
        metrics: achievements?.metrics ?? {},
        badges,
        roleLabel: getRoleLabel(user?.role),
        config,
      });
      setShareHint('');
      setStory(result);
    } catch (err) {
      showError(err);
    } finally {
      setGenerating(false);
    }
  };

  const handleShare = async () => {
    if (!story || !config) return;
    const hint = await shareImpactStory(story.blob, config.app_name);
    setShareHint(hint);
  };

  return (
    <>
      <section className="card">
        <div className="row between wrap gap8">
          <h3>Мои достижения (Бейджи)</h3>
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
        <Button
          variant="secondary"
          icon="sparkles"
          loading={generating}
          data-testid="open-story-btn"
          onClick={() => {
            void handleOpenStory();
          }}
        >
          Поделиться в Instagram Stories
        </Button>
      </section>

      <section className="card">
        <h3>Топ спасателей еды ({config?.city ?? 'город'})</h3>
        <p className="caption muted">
          Личный вклад отправителей и волонтёров, кг съедобной еды после забора.
        </p>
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

      <StoryModal
        open={Boolean(story)}
        story={story}
        shareHint={shareHint}
        onShare={() => {
          void handleShare();
        }}
        onClose={() => setStory(null)}
      />
    </>
  );
}
