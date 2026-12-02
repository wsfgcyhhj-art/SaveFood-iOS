import { useCallback, useEffect, useState } from 'react';
import { requestsApi } from '../api/requests.api';
import { rewardsApi } from '../api/rewards.api';
import { AchievementsSection } from '../components/ui/AchievementsSection';
import { BadgePill } from '../components/ui/BadgePill';
import { BalanceCard } from '../components/ui/BalanceCard';
import { Button } from '../components/ui/Button';
import { PatronageCard } from '../components/ui/PatronageCard';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { TelegramSection } from '../components/ui/TelegramModal';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useInstall } from '../context/InstallContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { AchievementsResponse, LeaderboardEntry, PatronageState, TelegramLinkState } from '../types';
import { USER_ROLE } from '../types';

export function ProfilePage() {
  const { user, isAdmin, logout } = useAuth();
  const { getRoleLabel } = useConfig();
  const { canShowInstall, openInstall } = useInstall();
  const { go } = useRouter();
  const { showError } = useToast();

  const [achievements, setAchievements] = useState<AchievementsResponse | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkState | null>(null);
  const [patronage, setPatronage] = useState<PatronageState | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    try {
      const [ach, leads, tg, pat] = await Promise.all([
        rewardsApi.getAchievements(),
        rewardsApi.getLeaderboard(),
        rewardsApi.getTelegramLink(),
        user?.role === USER_ROLE.VOLUNTEER ? requestsApi.getPatronage() : Promise.resolve(null),
      ]);
      setAchievements(ach);
      setLeaders(leads);
      setTelegram(tg);
      setPatronage(pat);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError, user?.role]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  if (loading || !user) {
    return <Skeleton />;
  }

  return (
    <div className="shell">
      <article className="screen" data-screen="profile">
        <ScreenHeader title="Профиль" subtitle={getRoleLabel(user.role)} />

        <div className="scroll content narrow screen-enter">
          <div className="card">
            <h2>{user.full_name}</h2>
            <p>{user.email}</p>
            {user.phone && <p>{user.phone}</p>}
            {user.organization_name && <p>{user.organization_name}</p>}
            {user.is_verified && <BadgePill icon="shield-check">Верифицирован</BadgePill>}
          </div>

          <BalanceCard />
          <PatronageCard patronage={patronage} onChange={setPatronage} />
          <AchievementsSection achievements={achievements} leaders={leaders} />
          <TelegramSection telegram={telegram} onChange={setTelegram} />

          {isAdmin && (
            <Button variant="secondary" icon="shield-check" onClick={() => go('admin')}>
              Открыть Command Center
            </Button>
          )}
          {(user.role === USER_ROLE.BUSINESS || user.role === USER_ROLE.FARMER) && (
            <Button variant="secondary" onClick={() => go(user.role)}>
              Открыть кабинет
            </Button>
          )}
          {canShowInstall && (
            <Button
              variant="ghost"
              icon="smartphone"
              data-testid="profile-install-btn"
              onClick={openInstall}
            >
              Установить приложение
            </Button>
          )}
          <Button variant="secondary" icon="log-out" onClick={logout}>
            Выйти
          </Button>
        </div>

        <TabBar active="profile" />
      </article>
    </div>
  );
}
