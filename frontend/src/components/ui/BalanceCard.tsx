import { useAuth } from '../../context/AuthContext';
import { Icon } from './Icon';

export function BalanceCard() {
  const { user } = useAuth();
  return (
    <div className="card balance">
      <span>Ваш эко-баланс</span>
      <strong className="big-number" data-testid="balance">
        {user?.points_balance ?? 0} баллов
      </strong>
      <small>1 спасение ≈ 150–250 баллов · начисляются после забора</small>
      <span className="balance-icon" aria-hidden="true">
        <Icon name="leaf" />
      </span>
    </div>
  );
}
