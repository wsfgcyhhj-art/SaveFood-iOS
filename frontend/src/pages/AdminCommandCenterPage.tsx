import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api/admin.api';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type {
  AdminDropoffPoint,
  AdminDropoffPointPayload,
  AdminOrgCreatePayload,
  AdminOverview,
  AdminRequestItem,
  AdminRequestPatch,
  AdminReward,
  AdminRewardPayload,
  AdminTab,
  AdminUser,
  AdminUserCreatePayload,
  AdminUserPatchPayload,
  IconName,
  Organization,
} from '../types';
import { ADMIN_TAB } from '../types';
import { AdminDropoffTab } from './admin/AdminDropoffTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminRequestsTab } from './admin/AdminRequestsTab';
import { AdminRewardsTab } from './admin/AdminRewardsTab';
import { AdminTeamTab } from './admin/AdminTeamTab';

interface AdminTabMeta {
  key: AdminTab;
  icon: IconName;
  label: string;
}

const ADMIN_TABS: AdminTabMeta[] = [
  { key: ADMIN_TAB.OVERVIEW, icon: 'monitor', label: 'Обзор и аналитика' },
  { key: ADMIN_TAB.REQUESTS, icon: 'clipboard-list', label: 'Модерация заявок' },
  { key: ADMIN_TAB.DROPOFF, icon: 'map-pin', label: 'Точки приёма (Карта)' },
  { key: ADMIN_TAB.TEAM, icon: 'users', label: 'Команда и организации' },
  { key: ADMIN_TAB.REWARDS, icon: 'gift', label: 'Магазин бонусов' },
];

export function AdminCommandCenterPage() {
  const { user, logout } = useAuth();
  const { config } = useConfig();
  const { id: subTab, go } = useRouter();
  const { showMessage, showError } = useToast();

  const [tab, setTab] = useState<AdminTab>(() => {
    const matched = ADMIN_TABS.find(t => t.key === subTab);
    return matched ? matched.key : ADMIN_TAB.OVERVIEW;
  });

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [requests, setRequests] = useState<AdminRequestItem[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [dropoffPoints, setDropoffPoints] = useState<AdminDropoffPoint[]>([]);
  const [rewards, setRewards] = useState<AdminReward[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (subTab && ADMIN_TABS.some(t => t.key === subTab)) {
      setTab(subTab as AdminTab);
    }
  }, [subTab]);

  const loadData = useCallback(async () => {
    try {
      const [ov, reqs, orgs, usrs, pts, rews] = await Promise.all([
        adminApi.getOverview(),
        adminApi.listRequests(),
        adminApi.listOrganizations(),
        adminApi.listUsers(),
        adminApi.listDropoffPoints(),
        adminApi.listRewards(),
      ]);
      setOverview(ov);
      setRequests(reqs);
      setOrganizations(orgs);
      setUsers(usrs);
      setDropoffPoints(pts);
      setRewards(rews);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    try {
      await fn();
      await loadData();
      showMessage(successMessage);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  const counts: Record<AdminTab, string | number> = {
    overview: '',
    requests: requests.length,
    dropoff: dropoffPoints.length,
    team: users.length,
    rewards: rewards.length,
  };
  const currentTabMeta = ADMIN_TABS.find(t => t.key === tab) ?? ADMIN_TABS[0];

  return (
    <div className="shell">
      <article className="screen" data-screen="admin" aria-busy={busy}>
        <div className="admin-shell">
          <aside className="admin-sidebar" aria-label="Навигация администратора">
            <div className="admin-brand">
              <BrandLogo variant="light" />
              <span className="admin-eyebrow">
                <Icon name="shield-check" size="small" />
                <span>Command Center</span>
              </span>
            </div>

            <nav className="admin-nav">
              {ADMIN_TABS.map(item => (
                <button
                  key={item.key}
                  type="button"
                  className={`admin-nav-btn ${tab === item.key ? 'active' : ''}`}
                  data-testid={`admin-tab-${item.key}`}
                  aria-current={tab === item.key ? 'page' : undefined}
                  onClick={() => setTab(item.key)}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {counts[item.key] !== '' && (
                    <span className="admin-nav-count">{counts[item.key]}</span>
                  )}
                </button>
              ))}
            </nav>

            <div className="admin-sidebar-footer">
              <div className="admin-operator">
                <strong>{user?.full_name || 'Администратор'}</strong>
                <span>{user?.email || ''}</span>
              </div>
              <a className="admin-backup-link" href="/admin/" target="_blank" rel="noopener noreferrer">
                <Icon name="settings" size="small" />
                <span>Django Admin (резерв) ↗</span>
              </a>
              <div className="admin-sidebar-actions">
                <Button variant="ghost" icon="user" onClick={() => go('profile')}>
                  Профиль
                </Button>
                <Button variant="ghost" icon="log-out" onClick={logout}>
                  Выйти
                </Button>
              </div>
            </div>
          </aside>

          <div className="admin-mobile-bar">
            <div className="admin-mobile-head">
              <BrandLogo variant="light" />
              <div className="admin-mobile-actions">
                <a href="/admin/" target="_blank" rel="noopener noreferrer" aria-label="Django Admin">
                  Django ↗
                </a>
                <button
                  type="button"
                  className="button"
                  aria-label="Профиль"
                  onClick={() => go('profile')}
                >
                  <Icon name="user" size="small" />
                </button>
                <button type="button" className="button" aria-label="Выйти" onClick={logout}>
                  <Icon name="log-out" size="small" />
                </button>
              </div>
            </div>

            <nav className="admin-mobile-tabs" aria-label="Вкладки Command Center">
              {ADMIN_TABS.map(item => (
                <button
                  key={item.key}
                  type="button"
                  className={`admin-mobile-tab ${tab === item.key ? 'active' : ''}`}
                  data-testid={`admin-mobile-tab-${item.key}`}
                  onClick={() => setTab(item.key)}
                >
                  <Icon name={item.icon} size="small" />
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="admin-workspace">
            <header className="admin-topbar">
              <div>
                <h1>{currentTabMeta.label}</h1>
                <p className="caption muted">
                  {config?.app_name ?? 'SaveFood'} Command Center · {config?.city ?? 'город'}
                </p>
              </div>
              <div className="admin-topbar-actions">
                <Button
                  variant="secondary"
                  icon="loader-circle"
                  disabled={busy}
                  onClick={() => {
                    void runAction(async () => {}, 'Данные Command Center обновлены.');
                  }}
                >
                  Обновить
                </Button>
              </div>
            </header>

            <div className="admin-scroll scroll screen-enter">
              {tab === ADMIN_TAB.OVERVIEW && (
                <AdminOverviewTab
                  overview={overview}
                  busy={busy}
                  onRefresh={() => {
                    void runAction(async () => {}, 'Данные Command Center обновлены.');
                  }}
                />
              )}

              {tab === ADMIN_TAB.REQUESTS && (
                <AdminRequestsTab
                  requests={requests}
                  busy={busy}
                  onPatchRequest={(reqId: number, payload: AdminRequestPatch, msg: string) =>
                    runAction(async () => {
                      await adminApi.patchRequest(reqId, payload);
                    }, msg)
                  }
                  onDeleteRequest={(reqId: number) =>
                    runAction(async () => {
                      await adminApi.deleteRequest(reqId);
                    }, `Заявка #${reqId} удалена.`)
                  }
                />
              )}

              {tab === ADMIN_TAB.DROPOFF && (
                <AdminDropoffTab
                  points={dropoffPoints}
                  busy={busy}
                  onSavePoint={(pointId: number | null, payload: AdminDropoffPointPayload) =>
                    runAction(
                      async () => {
                        if (pointId) {
                          await adminApi.patchDropoffPoint(pointId, payload);
                        } else {
                          await adminApi.createDropoffPoint(payload);
                        }
                      },
                      pointId ? 'Точка приёма обновлена.' : 'Точка приёма добавлена на карту.',
                    )
                  }
                  onTogglePoint={(p: AdminDropoffPoint) =>
                    runAction(async () => {
                      await adminApi.patchDropoffPoint(p.id, { is_active: !p.is_active });
                    }, `Статус точки «${p.name}» обновлён.`)
                  }
                  onDeletePoint={(pointId: number) =>
                    runAction(async () => {
                      await adminApi.deleteDropoffPoint(pointId);
                    }, 'Точка приёма удалена.')
                  }
                />
              )}

              {tab === ADMIN_TAB.TEAM && (
                <AdminTeamTab
                  currentUserId={user?.id}
                  organizations={organizations}
                  users={users}
                  busy={busy}
                  onCreateOrg={(payload: AdminOrgCreatePayload) =>
                    runAction(async () => {
                      await adminApi.createOrganization(payload);
                    }, `Организация «${payload.name}» создана.`)
                  }
                  onPatchOrg={(orgId, payload, msg) =>
                    runAction(async () => {
                      await adminApi.patchOrganization(orgId, payload);
                    }, msg)
                  }
                  onCreateUser={(payload: AdminUserCreatePayload) =>
                    runAction(async () => {
                      await adminApi.createUser(payload);
                    }, `Пользователь ${payload.email} создан.`)
                  }
                  onPatchUser={(userId: number, payload: AdminUserPatchPayload, msg: string) =>
                    runAction(async () => {
                      await adminApi.patchUser(userId, payload);
                    }, msg)
                  }
                />
              )}

              {tab === ADMIN_TAB.REWARDS && (
                <AdminRewardsTab
                  rewards={rewards}
                  busy={busy}
                  onSaveReward={(rewardId: number | null, payload: AdminRewardPayload) =>
                    runAction(
                      async () => {
                        if (rewardId) {
                          await adminApi.patchReward(rewardId, payload);
                        } else {
                          await adminApi.createReward(payload);
                        }
                      },
                      rewardId ? 'Награда обновлена.' : 'Награда добавлена в магазин бонусов.',
                    )
                  }
                  onToggleReward={(r: AdminReward) =>
                    runAction(
                      async () => {
                        await adminApi.patchReward(r.id, { is_active: !r.is_active });
                      },
                      `Награда «${r.title}» ${r.is_active ? 'скрыта' : 'активирована'}.`,
                    )
                  }
                  onDeleteReward={(rewardId: number) =>
                    runAction(async () => {
                      await adminApi.deleteReward(rewardId);
                    }, 'Награда удалена.')
                  }
                />
              )}
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
