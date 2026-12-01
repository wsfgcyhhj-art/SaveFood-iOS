import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { managerApi } from '../api/manager.api';
import { BadgePill } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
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

  return (
    <div className="shell">
      <article className="screen" data-screen={routeName} aria-busy={busy}>
        <ScreenHeader title="Моя организация" subtitle={org?.name || 'Команда'} />

        <div className="scroll screen-enter">
          <div className="card">
            <h2>{org?.name || ''}</h2>
            <p>Волонтёров: {team.length}</p>
          </div>

          <Button icon="plus" disabled={busy} onClick={() => go('invite')}>
            Добавить волонтёра
          </Button>

          <div className="request-list">
            {team.length > 0 ? (
              team.map(v => (
                <div key={v.id} className="card volunteer">
                  <h3>{v.full_name}</h3>
                  <p>{[v.email, v.phone].filter(Boolean).join(' · ')}</p>
                  <div className="row wrap">
                    <BadgePill tone={v.is_active ? 'green' : 'red'} icon="shield-check">
                      {v.is_active && v.is_verified ? 'Верифицирован' : 'Доступ отозван'}
                    </BadgePill>
                    <span>{v.delivered_count} доставок</span>
                  </div>
                  <Button
                    variant={v.is_active ? 'danger' : 'secondary'}
                    disabled={busy}
                    onClick={() => {
                      void handleToggleVolunteer(v);
                    }}
                  >
                    {v.is_active ? 'Отозвать доступ' : 'Вернуть доступ'}
                  </Button>
                </div>
              ))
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
