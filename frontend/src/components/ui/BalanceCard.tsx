import { useAuth } from '../../context/AuthContext';
import { Icon } from './Icon';

export function BalanceCard() {
  const { user } = useAuth();
  return (
    <div className="card forest-card balance">
      <span className="forest-badge-icon" aria-hidden="true">
        <Icon name="gift" />
      </span>
      <strong className="big-number number" data-testid="balance">
        {(user?.points_balance ?? 0).toLocaleString('ru-RU')} баллов
      </strong>
      <small>Баланс эко-баллов · начисляются после забора</small>
      <span className="balance-icon" aria-hidden="true">
        <Icon name="leaf" />
      </span>
    </div>
  );
}
