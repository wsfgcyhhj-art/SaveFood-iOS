import { useAuth } from '../../context/AuthContext';
import { Icon } from './Icon';

export function BalanceCard() {
  const { user } = useAuth();
  return (
    <div className="card balance">
      <span>Баланс</span>
      <strong className="big-number" data-testid="balance">
        {user?.points_balance ?? 0} баллов
      </strong>
      <small>Начисляются после забора</small>
      <span className="balance-icon" aria-hidden="true">
        <Icon name="leaf" />
      </span>
    </div>
  );
}
