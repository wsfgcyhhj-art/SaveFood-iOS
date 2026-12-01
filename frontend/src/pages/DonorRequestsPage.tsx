import { useCallback, useEffect, useRef, useState } from 'react';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { BalanceCard } from '../components/ui/BalanceCard';
import { EmptyState } from '../components/ui/EmptyState';
import { RequestCard } from '../components/ui/RequestCard';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useAuth } from '../context/AuthContext';
import { useDonorDraft } from '../context/DonorDraftContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { AchievementsResponse, FoodRequest, LeaderboardEntry, TelegramLinkState } from '../types';
import { celebrate } from '../utils/format';

export function DonorRequestsPage() {
  const { user, refreshUser } = useAuth();
  const { go } = useRouter();
  const { loadForEdit } = useDonorDraft();
  const { showMessage, showError } = useToast();

  const [requests, setRequests] = useState<FoodRequest[]>([]);
  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);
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

  return (
    <div className="shell">
      <article className="screen" data-screen="tracker" aria-busy={busy}>
        <ScreenHeader title="Мои заявки" subtitle="Статусы обновляются автоматически" />

        <div className="scroll screen-enter">
          <BalanceCard />
          <AchievementsSection achievements={achievements} leaders={leaders} />
          <TelegramSection telegram={telegram} onChange={setTelegram} />

          <div className="request-list">
            {requests.length > 0 ? (
              requests.map(r => (
                <RequestCard
                  key={r.id}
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
              ))
            ) : (
              <EmptyState message="Заявок пока нет." />
            )}
          </div>
        </div>

        <TabBar active="tracker" />
      </article>
    </div>
  );
}
