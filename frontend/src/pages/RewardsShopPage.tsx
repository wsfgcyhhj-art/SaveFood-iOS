import { useCallback, useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { rewardsApi } from '../api/rewards.api';
import { BadgePill } from '../components/ui/BadgePill';
import { BalanceCard } from '../components/ui/BalanceCard';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Reward, UserCoupon } from '../types';
import { celebrate, partnerVariant } from '../utils/format';

export function RewardsShopPage() {
  const { user, refreshUser } = useAuth();
  const { showMessage, showError } = useToast();

  const [rewards, setRewards] = useState<Reward[]>([]);
  const [coupons, setCoupons] = useState<UserCoupon[]>([]);
  const [selectedCoupon, setSelectedCoupon] = useState<UserCoupon | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadShop = useCallback(async () => {
    try {
      const [rew, myCoup] = await Promise.all([
        rewardsApi.listRewards(),
        rewardsApi.listMyCoupons(),
      ]);
      setRewards(rew);
      setCoupons(myCoup);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadShop();
  }, [loadShop]);

  const handleRedeem = async (rewardId: number) => {
    setBusy(true);
    try {
      const coupon = await rewardsApi.redeemReward(rewardId);
      await refreshUser();
      const myCoup = await rewardsApi.listMyCoupons();
      setCoupons(myCoup);
      setCopied(false);
      setSelectedCoupon(coupon);
      celebrate();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      showMessage('Код скопирован.');
    } catch (err) {
      showError(err);
    }
  };

  if (loading) {
    return <Skeleton />;
  }

  const pointsBalance = Number(user?.points_balance ?? 0);

  return (
    <div className="shell">
      <article className="screen" data-screen="rewards" aria-busy={busy}>
        <ScreenHeader title="Магазин бонусов" subtitle="Награды за ваш вклад" />

        <div className="scroll screen-enter">
          <BalanceCard />

          {rewards.length > 0 ? (
            <div className="catalog">
              {rewards.map(r => {
                const canAfford = pointsBalance >= r.points_cost;
                const outOfStock = r.stock_quantity === 0;
                return (
                  <div key={r.id} className="card reward-card" data-reward-id={r.id}>
                    <span className={`partner-strip partner-${partnerVariant(r.sponsor_name)}`}>
                      {r.sponsor_name}
                    </span>
                    <h3>{r.title}</h3>
                    <p>{r.description}</p>
                    <BadgePill icon="gift">{r.points_cost} баллов</BadgePill>
                    <small>
                      {canAfford
                        ? 'Доступно для обмена'
                        : `Не хватает ${r.points_cost - pointsBalance} баллов`}
                    </small>
                    <progress
                      max={r.points_cost}
                      value={Math.min(r.points_cost, pointsBalance)}
                      aria-label="Прогресс обмена"
                    />
                    <Button
                      disabled={busy || !canAfford || outOfStock}
                      onClick={() => {
                        void handleRedeem(r.id);
                      }}
                    >
                      Обменять
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState message="Награды пока не добавлены." />
          )}

          <h3>Мои купоны</h3>
          {coupons.length > 0 ? (
            coupons.map(c => (
              <div key={c.id} className="card">
                <h3>{c.reward_detail.title}</h3>
                <p className="code">{c.qr_code_token}</p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCopied(false);
                    setSelectedCoupon(c);
                  }}
                >
                  Показать QR
                </Button>
              </div>
            ))
          ) : (
            <EmptyState message="Купленные купоны появятся здесь." />
          )}
        </div>

        <TabBar active="rewards" />

        <Modal
          open={Boolean(selectedCoupon)}
          onClose={() => setSelectedCoupon(null)}
          ariaLabel="QR-код награды"
        >
          {selectedCoupon && (
            <>
              <BrandLogo />
              <span className="wallet-status">
                {selectedCoupon.is_used ? 'Использован' : 'Активен'}
              </span>
              <span className="partner-strip">{selectedCoupon.reward_detail.sponsor_name}</span>
              <h2>Купон получен</h2>
              <p>{selectedCoupon.reward_detail.title}</p>
              <div className="qr-box">
                <QRCodeCanvas
                  id="coupon-qr"
                  value={selectedCoupon.qr_code_token}
                  size={200}
                  includeMargin
                  aria-label="QR-код купона"
                />
              </div>
              <p className="code" data-testid="coupon-token">
                {selectedCoupon.qr_code_token}
              </p>
              <p className="modal-note">
                Списано {selectedCoupon.points_spent} баллов. Demo-купон не действует на реальной
                кассе.
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  void handleCopyCode(selectedCoupon.qr_code_token);
                }}
              >
                {copied ? 'Скопировано!' : 'Скопировать код'}
              </Button>
              <Button onClick={() => setSelectedCoupon(null)}>Готово</Button>
            </>
          )}
        </Modal>
      </article>
    </div>
  );
}
