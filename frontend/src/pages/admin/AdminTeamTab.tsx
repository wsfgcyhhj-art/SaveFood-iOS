import { useState, type FormEvent } from 'react';
import { BadgePill } from '../../components/ui/BadgePill';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useConfig } from '../../context/ConfigContext';
import type {
  AdminOrgCreatePayload,
  AdminUser,
  AdminUserCreatePayload,
  AdminUserPatchPayload,
  Organization,
  UserRole,
} from '../../types';
import { USER_ROLE } from '../../types';
import { formatDateTime } from '../../utils/format';

export interface AdminTeamTabProps {
  currentUserId: number | undefined;
  organizations: Organization[];
  users: AdminUser[];
  busy: boolean;
  onCreateOrg: (payload: AdminOrgCreatePayload) => Promise<void>;
  onPatchOrg: (id: number, payload: { is_verified?: boolean; manager?: number | null }, msg: string) => Promise<void>;
  onCreateUser: (payload: AdminUserCreatePayload) => Promise<void>;
  onPatchUser: (id: number, payload: AdminUserPatchPayload, msg: string) => Promise<void>;
}

function AdminUserCard({
  user,
  isSelf,
  busy,
  onPatchUser,
}: {
  user: AdminUser;
  isSelf: boolean;
  busy: boolean;
  onPatchUser: (id: number, payload: AdminUserPatchPayload, msg: string) => Promise<void>;
}) {
  const { config, getRoleLabel } = useConfig();
  const [roleVal, setRoleVal] = useState<UserRole>(user.role);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');

  const roleEntries = Object.entries(config?.dictionaries.roles ?? {}) as [UserRole, string][];

  const handlePointsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onPatchUser(
      user.id,
      { points_delta: Number(delta), points_reason: reason.trim() },
      'Баланс баллов скорректирован и записан в аудит.',
    );
    setDelta('');
    setReason('');
    setPointsOpen(false);
  };

  return (
    <article className="card admin-user-card" data-admin-user-id={user.id}>
      <div className="row between wrap gap8">
        <div className="column gap4">
          <strong>{user.full_name || 'Без имени'}</strong>
          <span className="caption muted">
            {user.email}
            {user.phone ? ` · ${user.phone}` : ''}
          </span>
        </div>
        <BadgePill tone="blue" icon="gift">
          {user.points_balance} баллов
        </BadgePill>
      </div>

      <div className="row wrap gap8">
        <BadgePill tone="neutral" icon="user">
          {getRoleLabel(user.role)}
        </BadgePill>
        <BadgePill tone={user.is_verified ? 'green' : 'amber'} icon="shield-check">
          {user.is_verified ? 'Верифицирован' : 'Не верифицирован'}
        </BadgePill>
        <BadgePill
          tone={user.is_active ? 'green' : 'red'}
          icon={user.is_active ? 'check' : 'lock-keyhole'}
        >
          {user.is_active ? 'Активен' : 'Заблокирован'}
        </BadgePill>
        {user.organization_name && (
          <BadgePill tone="neutral" icon="users">
            {user.organization_name}
          </BadgePill>
        )}
      </div>

      <p className="caption muted">
        Заявок: {user.donated_count ?? 0} · Доставок: {user.deliveries_count ?? 0} · Telegram:{' '}
        {user.telegram_connected ? 'подключён' : 'не подключён'}
      </p>

      <div className="admin-user-controls">
        <select
          className="input"
          aria-label={`Роль для ${user.email}`}
          value={roleVal}
          disabled={isSelf}
          onChange={e => setRoleVal(e.target.value as UserRole)}
        >
          {roleEntries.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          disabled={busy || isSelf}
          onClick={() => {
            void onPatchUser(user.id, { role: roleVal }, 'Роль пользователя обновлена.');
          }}
        >
          Сменить роль
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            void onPatchUser(
              user.id,
              { is_verified: !user.is_verified },
              `Верификация для ${user.email} обновлена.`,
            );
          }}
        >
          {user.is_verified ? 'Снять вериф.' : 'Верифицировать'}
        </Button>
        <Button
          variant={user.is_active ? 'danger' : 'secondary'}
          disabled={busy || isSelf}
          onClick={() => {
            void onPatchUser(
              user.id,
              { is_active: !user.is_active },
              user.is_active
                ? `Пользователь ${user.email} заблокирован.`
                : `Пользователь ${user.email} разблокирован.`,
            );
          }}
        >
          {user.is_active ? 'Заблокировать' : 'Разблокировать'}
        </Button>
        <Button variant="secondary" onClick={() => setPointsOpen(prev => !prev)}>
          Баллы ±
        </Button>
      </div>

      {pointsOpen && (
        <form
          className="admin-points-box"
          data-admin-points-form={user.id}
          onSubmit={e => {
            void handlePointsSubmit(e);
          }}
        >
          <strong>Корректировка баллов (текущий баланс: {user.points_balance})</strong>
          <div className="form-grid">
            <label className="field">
              <span>Изменение (+ / -)</span>
              <input
                className="input"
                name="points_delta"
                type="number"
                step={1}
                placeholder="+100 или -50"
                value={delta}
                onChange={e => setDelta(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Причина корректировки</span>
              <input
                className="input"
                name="points_reason"
                placeholder="Например: премия волонтёру"
                value={reason}
                onChange={e => setReason(e.target.value)}
                required
              />
            </label>
          </div>
          <Button type="submit" variant="compact" disabled={busy}>
            Применить корректировку
          </Button>
          {user.recent_adjustments.length > 0 && (
            <div className="admin-adj-list">
              <strong>История корректировок:</strong>
              {user.recent_adjustments.map(a => (
                <span key={a.id}>
                  {a.delta > 0 ? '+' : ''}
                  {a.delta} б. ({a.balance_before}→{a.balance_after}) · {a.reason} ·{' '}
                  {formatDateTime(a.created_at)}
                </span>
              ))}
            </div>
          )}
        </form>
      )}
    </article>
  );
}

export function AdminTeamTab({
  currentUserId,
  organizations,
  users,
  busy,
  onCreateOrg,
  onPatchOrg,
  onCreateUser,
  onPatchUser,
}: AdminTeamTabProps) {
  const { config } = useConfig();
  const roleEntries = Object.entries(config?.dictionaries.roles ?? {}) as [UserRole, string][];

  const [orgName, setOrgName] = useState('');
  const [orgPhone, setOrgPhone] = useState('');
  const [orgManager, setOrgManager] = useState('');
  const [orgDesc, setOrgDesc] = useState('');
  const [orgVerified, setOrgVerified] = useState(true);
  const [orgManagerDraft, setOrgManagerDraft] = useState<Record<number, string>>({});

  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>(USER_ROLE.DONOR);

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');

  const managerCandidates = users.filter(u => u.is_active);
  const q = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter(u => {
    if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
    if (q) {
      const hay = `${u.full_name} ${u.email} ${u.phone} ${u.organization_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleOrgSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateOrg({
      name: orgName.trim(),
      contact_phone: orgPhone.trim(),
      description: orgDesc.trim(),
      manager: orgManager ? Number(orgManager) : null,
      is_verified: orgVerified,
    });
    setOrgName('');
    setOrgPhone('');
    setOrgManager('');
    setOrgDesc('');
    setOrgVerified(true);
  };

  const handleUserSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateUser({
      full_name: newFullName.trim(),
      email: newEmail.trim(),
      password: newPassword,
      role: newRole,
    });
    setNewFullName('');
    setNewEmail('');
    setNewPassword('');
    setNewRole(USER_ROLE.DONOR);
  };

  return (
    <>
      <div className="admin-grid-2">
        <section className="card">
          <h3>Новая волонтёрская организация</h3>
          <form
            id="admin-org-form"
            className="column"
            onSubmit={e => {
              void handleOrgSubmit(e);
            }}
          >
            <label className="field">
              <span>Название организации</span>
              <input
                className="input"
                name="name"
                placeholder="Например: Эко-волонтёры"
                value={orgName}
                onChange={e => setOrgName(e.target.value)}
                required
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Контактный телефон</span>
                <input
                  className="input"
                  name="contact_phone"
                  placeholder="+996 XXX XXX XXX"
                  value={orgPhone}
                  onChange={e => setOrgPhone(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Назначить менеджера</span>
                <select
                  className="input"
                  name="manager"
                  value={orgManager}
                  onChange={e => setOrgManager(e.target.value)}
                >
                  <option value="">— Без менеджера —</option>
                  {managerCandidates.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.full_name || u.email} ({u.email})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>Описание</span>
              <input
                className="input"
                name="description"
                placeholder="Краткое описание деятельности"
                value={orgDesc}
                onChange={e => setOrgDesc(e.target.value)}
              />
            </label>
            <label className="admin-check-row">
              <input
                type="checkbox"
                name="is_verified"
                checked={orgVerified}
                onChange={e => setOrgVerified(e.target.checked)}
              />
              <span>Организация верифицирована</span>
            </label>
            <Button type="submit" disabled={busy}>
              Создать организацию
            </Button>
          </form>
        </section>

        <section className="card">
          <h3>Волонтёрские организации ({organizations.length})</h3>
          <div className="column" data-testid="admin-orgs-list">
            {organizations.length > 0 ? (
              organizations.map(org => {
                const selectedMgr =
                  orgManagerDraft[org.id] ?? (org.manager !== null ? String(org.manager) : '');
                return (
                  <div key={org.id} className="tg-feed-item" data-admin-org-id={org.id}>
                    <div className="row between wrap gap8">
                      <strong>{org.name}</strong>
                      <div className="row wrap gap8">
                        <BadgePill
                          tone={org.is_verified ? 'green' : 'amber'}
                          icon="shield-check"
                        >
                          {org.is_verified ? 'Верифицирована' : 'На проверке'}
                        </BadgePill>
                        <BadgePill tone="neutral" icon="users">
                          {org.volunteers_count ?? 0} волонт.
                        </BadgePill>
                      </div>
                    </div>
                    <p className="caption muted">
                      Менеджер: {org.manager_name || org.manager_email || 'Не назначен'}{' '}
                      {org.contact_phone ? `· ${org.contact_phone}` : ''}
                    </p>
                    <div className="admin-user-controls">
                      <select
                        className="input"
                        aria-label={`Менеджер организации ${org.name}`}
                        value={selectedMgr}
                        onChange={e =>
                          setOrgManagerDraft(prev => ({ ...prev, [org.id]: e.target.value }))
                        }
                      >
                        <option value="">— Без менеджера —</option>
                        {managerCandidates.map(u => (
                          <option key={u.id} value={u.id}>
                            {u.full_name || u.email}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          void onPatchOrg(
                            org.id,
                            { manager: selectedMgr ? Number(selectedMgr) : null },
                            'Менеджер организации обновлён.',
                          );
                        }}
                      >
                        Назначить
                      </Button>
                      <Button
                        variant={org.is_verified ? 'ghost' : 'primary'}
                        disabled={busy}
                        onClick={() => {
                          void onPatchOrg(
                            org.id,
                            { is_verified: !org.is_verified },
                            `Верификация организации «${org.name}» обновлена.`,
                          );
                        }}
                      >
                        {org.is_verified ? 'Снять верификацию' : 'Верифицировать'}
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="muted">Организаций пока нет.</p>
            )}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="row between wrap gap8">
          <h3 id="admin-users-heading">Пользователи и волонтёры ({filteredUsers.length})</h3>
        </div>
        <form
          id="admin-user-create-form"
          className="admin-inline-edit"
          style={{ borderTop: 0, paddingTop: 0 }}
          onSubmit={e => {
            void handleUserSubmit(e);
          }}
        >
          <label className="field">
            <span>Имя и фамилия</span>
            <input
              className="input"
              name="full_name"
              placeholder="Новый участник"
              value={newFullName}
              onChange={e => setNewFullName(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Email</span>
            <input
              className="input"
              name="email"
              type="email"
              placeholder="name@example.com"
              value={newEmail}
              onChange={e => setNewEmail(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Пароль</span>
            <input
              className="input"
              name="password"
              type="password"
              minLength={8}
              placeholder="Мин. 8 симв."
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Роль</span>
            <select
              className="input"
              name="role"
              value={newRole}
              onChange={e => setNewRole(e.target.value as UserRole)}
            >
              {roleEntries.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={busy}>
            Создать пользователя
          </Button>
        </form>

        <div className="admin-toolbar">
          <div className="admin-search-wrap">
            <input
              className="input"
              id="admin-user-search"
              type="search"
              value={userSearch}
              placeholder="Быстрый поиск по имени, email или телефону…"
              aria-label="Поиск пользователей"
              onChange={e => setUserSearch(e.target.value)}
            />
          </div>
          <select
            className="input"
            id="admin-user-role"
            aria-label="Фильтр по роли"
            style={{ width: 'auto', minWidth: 170 }}
            value={userRoleFilter}
            onChange={e => setUserRoleFilter(e.target.value as 'all' | UserRole)}
          >
            <option value="all">Все роли</option>
            {roleEntries.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </section>

      <div className="admin-cards-grid" data-testid="admin-users-list">
        {filteredUsers.length > 0 ? (
          filteredUsers.map(u => (
            <AdminUserCard
              key={u.id}
              user={u}
              isSelf={u.id === currentUserId}
              busy={busy}
              onPatchUser={onPatchUser}
            />
          ))
        ) : (
          <EmptyState message="Пользователи не найдены." />
        )}
      </div>
    </>
  );
}
