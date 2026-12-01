import { useState } from 'react';
import { requestsApi } from '../../api/requests.api';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import type { PatronageState } from '../../types';
import { USER_ROLE } from '../../types';
import { Button } from './Button';

export interface PatronageCardProps {
  patronage: PatronageState | null;
  onChange: (next: PatronageState) => void;
}

export function PatronageCard({ patronage, onChange }: PatronageCardProps) {
  const { user } = useAuth();
  const { config, botHandle } = useConfig();
  const { showMessage, showError } = useToast();
  const [busy, setBusy] = useState(false);

  if (user?.role !== USER_ROLE.VOLUNTEER || !patronage) return null;

  const toggle = async (body: { business_id?: number; district?: string }) => {
    setBusy(true);
    try {
      const next = await requestsApi.togglePatronage(body);
      onChange(next);
      showMessage('Настройки шефства сохранены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" data-testid="volunteer-patronage-card">
      <span className="eyebrow">Шефство волонтёра · OLIO</span>
      <h3>Приоритетные уведомления {botHandle}</h3>
      <p className="caption muted">
        Возьмите шефство над любимыми заведениями или районами ({config?.city ?? 'город'}) — бот
        пришлёт их партии вам в первую очередь.
      </p>

      {patronage.businesses.length > 0 && (
        <div className="patronage-list">
          {patronage.businesses.map(biz => (
            <div key={biz.id} className="patronage-row" data-patron-biz={biz.id}>
              <div className="column gap4 fill">
                <strong>{biz.name}</strong>
                <span className="caption muted">
                  {biz.address} · окно {biz.pickup_time}
                </span>
              </div>
              <Button
                variant={biz.subscribed ? 'primary' : 'secondary'}
                disabled={busy}
                onClick={() => {
                  void toggle({ business_id: biz.id });
                }}
              >
                {biz.subscribed ? 'Подписан ★' : 'Взять шефство'}
              </Button>
            </div>
          ))}
        </div>
      )}

      {patronage.districts.length > 0 && (
        <div className="column gap8">
          <span className="caption">Районы ({config?.city ?? 'город'}):</span>
          <div className="patronage-chips">
            {patronage.districts.map(d => (
              <button
                key={d.name}
                type="button"
                disabled={busy}
                className={`patronage-chip ${d.subscribed ? 'active' : ''}`}
                data-patron-dist={d.name}
                onClick={() => {
                  void toggle({ district: d.name });
                }}
              >
                {d.subscribed ? '★ ' : '+ '}
                {d.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
