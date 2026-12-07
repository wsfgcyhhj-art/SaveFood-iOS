import { useCallback, useEffect, useRef, useState } from 'react';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { BalanceCard } from '../components/ui/BalanceCard';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { RequestCard } from '../components/ui/RequestCard';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useAuth } from '../context/AuthContext';
import { useDonorDraft } from '../context/DonorDraftContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { AchievementsResponse, FoodRequest, LeaderboardEntry, TelegramLinkState } from '../types';
import { downloadRescueStory } from '../utils/story';
import { celebrate } from '../utils/format';
import { REQUEST_STATUS } from '../types';

type RequestFilterTab = 'all' | 'active' | 'done';

export function DonorRequestsPage() {
  const { user, refreshUser } = useAuth();
  const { config } = useConfig();
  const { go } = useRouter();
  const { loadForEdit } = useDonorDraft();
  const { showMessage, showError } = useToast();

  const [requests, setRequests] = useState<FoodRequest[]>([]);
  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);
  const [filterTab, setFilterTab] = useState<RequestFilterTab>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const badgeOwnerRef = useRef<number | null>(null);
  const earnedIdsRef = useRef<Set<number>>(new Set());

  const loadAll = useCallback(async () => {
    try {
      const [mine, ach, leads, tg] = await Promise.all([
        requestsApi.listMine(),
        rewardsApi.getAchievements(),
        rewardsApi.getLeaderboard(),
        rewardsApi.getTelegramLink(),
        refreshUser(),
      ]);
      const nextEarned = new Set(ach.badges.filter(b => b.earned).map(b => b.id));
      if (
        badgeOwnerRef.current === (user?.id ?? null) &&
        Array.from(nextEarned).some(id => !earnedIdsRef.current.has(id))
      ) {
        celebrate();
      }
      badgeOwnerRef.current = user?.id ?? null;
      earnedIdsRef.current = nextEarned;

      setRequests(mine);
      setAchievements(ach);
      setLeaders(leads);
      setTelegram(tg);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [refreshUser, showError, user?.id]);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => {
      void loadAll();
    }, 7000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  const handleEdit = async (id: number) => {
    setBusy(true);
    try {
      await loadForEdit(id);
      go('create');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: number) => {
    setBusy(true);
    try {
      await requestsApi.remove(id);
      showMessage('Заявка отменена.');
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  const activeRequests = requests.filter(
    r => r.status !== REQUEST_STATUS.DELIVERED && r.status !== REQUEST_STATUS.CANCELLED,
  );
  const doneRequests = requests.filter(
    r => r.status === REQUEST_STATUS.DELIVERED || r.status === REQUEST_STATUS.CANCELLED,
  );
  const visibleRequests =
    filterTab === 'active'
      ? activeRequests
      : filterTab === 'done'
        ? doneRequests
        : requests;

  return (
    <div className="shell">
      <article className="screen" data-screen="tracker" aria-busy={busy}>
        <ScreenHeader title="Мои заявки" />

        <div className="scroll screen-enter">
          <BalanceCard />
          <AchievementsSection achievements={achievements} leaders={leaders} />
          <TelegramSection telegram={telegram} onChange={setTelegram} />

          <div className="tabs" role="tablist" aria-label="Фильтр заявок">
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'all'}
              className={`tab ${filterTab === 'all' ? 'active' : ''}`}
              onClick={() => setFilterTab('all')}
            >
              Все ({requests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'active'}
              className={`tab ${filterTab === 'active' ? 'active' : ''}`}
              onClick={() => setFilterTab('active')}
            >
              Активные ({activeRequests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'done'}
              className={`tab ${filterTab === 'done' ? 'active' : ''}`}
              onClick={() => setFilterTab('done')}
            >
              Завершённые ({doneRequests.length})
            </button>
          </div>

          <div className="request-list">
            {visibleRequests.length > 0 ? (
              visibleRequests.map(r => (
                <div key={r.id} className="request-with-actions">
                  <RequestCard
                    food={r}
                    showOwnerActions
                    busy={busy}
                    onEdit={id => {
                      void handleEdit(id);
                    }}
                    onCancel={id => {
                      void handleCancel(id);
                    }}
                  />
                  {config && r.status === REQUEST_STATUS.DELIVERED && (
                    <Button
                      variant="secondary"
                      icon="download"
                      onClick={() => {
                        try {
                          downloadRescueStory(r, config.impact_rates);
                        } catch (error) {
                          showError(error);
                        }
                      }}
                    >
                      Скачать Stories
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <EmptyState
                message="Пока нет заявок."
                action={
                  <Button icon="plus" onClick={() => go('create')}>
                    Отдать еду
                  </Button>
                }
              />
            )}
          </div>
        </div>

        <TabBar active="tracker" />
      </article>
    </div>
  );
}
