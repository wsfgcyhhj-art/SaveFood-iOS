import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { managerApi } from '../api/manager.api';
import { BadgePill } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { Modal } from '../components/ui/Modal';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { Organization, VolunteerMember } from '../types';

export function ManagerPage() {
  const { name: routeName, go } = useRouter();
  const { showMessage, showError } = useToast();

  const [org, setOrg] = useState<Organization | null>(null);
  const [team, setTeam] = useState<VolunteerMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const loadTeam = useCallback(async () => {
    try {
      const [volunteers, myOrg] = await Promise.all([
        managerApi.listVolunteers(),
        managerApi.getMyOrganization(),
      ]);
      setTeam(volunteers);
      setOrg(myOrg);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleToggleVolunteer = async (v: VolunteerMember) => {
    setBusy(true);
    try {
      if (v.is_active) {
        await managerApi.revokeVolunteer(v.id);
      } else {
        await managerApi.activateVolunteer(v.id);
      }
      await loadTeam();
      showMessage('Готово. Данные обновлены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await managerApi.createVolunteer({ full_name: fullName, email, phone, password });
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      showMessage('Волонтёр добавлен в организацию.');
      await loadTeam();
      go('manager');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  const totalDeliveries = team.reduce((acc, v) => acc + (v.delivered_count || 0), 0);

  return (
    <div className="shell">
      <article className="screen" data-screen={routeName} aria-busy={busy}>
        <ScreenHeader title="Моя организация" subtitle="Команда, с которой меняется город" />

        <div className="scroll screen-enter">
          <div className="card">
            <div className="row">
              <div className="icon-box">
                <Icon name="users" />
              </div>
              <span className="org-eyebrow">Волонтёрское движение</span>
            </div>
            <h2>{org?.name || ''}</h2>
            <BadgePill icon="shield-check">Верифицированная организация</BadgePill>
            <div className="org-stat">
              <div>
                <strong className="number">{team.length}</strong>
                <p className="caption muted">волонтёров</p>
              </div>
              <div>
                <strong className="number">{totalDeliveries}</strong>
                <p className="caption muted">доставок</p>
              </div>
            </div>
          </div>

          <Button icon="plus" disabled={busy} onClick={() => go('invite')}>
            Добавить волонтёра
          </Button>

          <div className="row between">
            <h3>Ваша команда</h3>
            <span className="caption muted">{team.length} чел.</span>
          </div>

          <div className="request-list">
            {team.length > 0 ? (
              team.map((v, idx) => {
                const initials =
                  v.full_name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map(p => p.charAt(0).toUpperCase())
                    .join('') || 'В';
                const avatarTone = idx % 3 === 1 ? ' pink' : idx % 3 === 2 ? ' blue' : '';
                return (
                  <div key={v.id} className="card volunteer">
                    <div className="row">
                      <span className={`avatar${avatarTone}`}>{initials}</span>
                      <div className="column gap4 fill">
                        <h3>{v.full_name}</h3>
                        <p className="caption muted">
                          {[v.email, v.phone].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </div>
                    <div className="row between wrap">
                      <span className="caption muted">{v.delivered_count} доставок</span>
                      <BadgePill
                        tone={v.is_active ? 'green' : 'red'}
                        icon={v.is_active ? 'circle-check' : 'x'}
                      >
                        {v.is_active ? 'Активен' : 'Доступ отозван'}
                      </BadgePill>
                    </div>
                    <div className="row between wrap">
                      <span className="caption muted">
                        {v.is_verified ? 'Верифицирован' : 'На проверке'}
                      </span>
                      <Button
                        variant={v.is_active ? 'danger' : 'secondary'}
                        disabled={busy}
                        style={{ width: 'auto', minHeight: 36, height: 36, padding: '0 12px', fontSize: 12 }}
                        onClick={() => {
                          void handleToggleVolunteer(v);
                        }}
                      >
                        {v.is_active ? 'Отозвать доступ' : 'Вернуть доступ'}
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <EmptyState message="Добавьте первого волонтёра." />
            )}
          </div>
        </div>

        <TabBar active="manager" />

        <Modal
          open={routeName === 'invite'}
          onClose={() => go('manager')}
          ariaLabel="Новый волонтёр"
          showCloseButton={false}
        >
          <form
            id="invite-form"
            className="column"
            onSubmit={e => {
              void handleInviteSubmit(e);
            }}
          >
            <h2>Новый волонтёр</h2>
            <label className="field">
              <span>Имя и фамилия</span>
              <input
                className="input"
                name="full_name"
                type="text"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input
                className="input"
                name="email"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Телефон</span>
              <input
                className="input"
                name="phone"
                type="text"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Временный пароль</span>
              <input
                className="input"
                name="password"
                type="password"
                minLength={6}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </label>
            <p className="caption">Минимум 8 символов. Аккаунт будет привязан к вашей организации.</p>
            <Button type="submit" disabled={busy}>
              Выдать доступ
            </Button>
            <Button variant="ghost" onClick={() => go('manager')}>
              Отмена
            </Button>
          </form>
        </Modal>
      </article>
    </div>
  );
}
