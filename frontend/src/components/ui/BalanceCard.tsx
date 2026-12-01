import { useAuth } from '../../context/AuthContext';

export function BalanceCard() {
  const { user } = useAuth();
  return (
    <div className="card balance">
      <span>Ваш баланс</span>
      <strong data-testid="balance">{user?.points_balance ?? 0} баллов</strong>
      <small>Баллы начисляются после подтверждения забора</small>
    </div>
  );
}
