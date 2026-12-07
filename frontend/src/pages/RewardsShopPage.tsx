import { useCallback, useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { rewardsApi } from '../api/rewards.api';
import { BadgePill } from '../components/ui/BadgePill';
import { BalanceCard } from '../components/ui/BalanceCard';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { Modal } from '../components/ui/Modal';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { TabBar } from '../components/ui/TabBar';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { Reward, UserCoupon } from '../types';
import { celebrate, partnerVariant } from '../utils/format';

export function RewardsShopPage() {
  const { user, refreshUser } = useAuth();
  const { go } = useRouter();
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
        refreshUser(),
      ]);
      setRewards(rew);
      setCoupons(myCoup);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [refreshUser, showError]);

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
        <ScreenHeader title="Бонусы" />

        <div className="scroll screen-enter">
          <BalanceCard />

          <div className="row between">
            <h3>Награды</h3>
            <Icon name="gift" />
          </div>

          {rewards.length > 0 ? (
            <div className="catalog">
              {rewards.map(r => {
                const canAfford = pointsBalance >= r.points_cost;
                const outOfStock = r.stock_quantity === 0;
                const variant = partnerVariant(r.sponsor_name);
                const letter = r.sponsor_name.trim().charAt(0).toUpperCase() || 'S';
                return (
                  <div key={r.id} className="card reward-card" data-reward-id={r.id}>
                    <div className="reward-brand">
                      <span className={`brand-square ${variant}`}>{letter}</span>
                      <span>{r.sponsor_name}</span>
                    </div>
                    <h3>{r.title}</h3>
                    <p className="caption muted">{r.description}</p>
                    <BadgePill icon="sparkles">{r.points_cost} баллов</BadgePill>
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
                      {outOfStock
                        ? 'Нет в наличии'
                        : canAfford
                          ? 'Обменять'
                          : `Ещё ${r.points_cost - pointsBalance} баллов`}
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
            <div className="catalog">
              {coupons.map(c => (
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
              ))}
            </div>
          ) : (
            <EmptyState
              message="Купонов пока нет."
              action={
                <Button variant="secondary" onClick={() => go('create')}>
                  Отдать еду
                </Button>
              }
            />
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
              <span className="modal-brand">
                <span
                  className={`brand-square ${partnerVariant(selectedCoupon.reward_detail.sponsor_name)}`}
                >
                  {selectedCoupon.reward_detail.sponsor_name.trim().charAt(0).toUpperCase() || 'S'}
                </span>
                <span>{selectedCoupon.reward_detail.sponsor_name}</span>
              </span>
              <h2 className="qr-modal-title">{selectedCoupon.reward_detail.title}</h2>
              <p className="modal-note">Покажите QR-код партнёру при получении награды</p>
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
              <span className="wallet-status">
                <Icon name="clock" size="small" />
                {selectedCoupon.is_used ? 'Купон использован' : 'Действует после активации'}
              </span>
              <p className="modal-note">
                Списано {selectedCoupon.points_spent} баллов
              </p>
              <Button onClick={() => setSelectedCoupon(null)}>Готово</Button>
              <Button
                variant="secondary"
                onClick={() => {
                  void handleCopyCode(selectedCoupon.qr_code_token);
                }}
              >
                {copied ? 'Скопировано!' : 'Скопировать код'}
              </Button>
            </>
          )}
        </Modal>
      </article>
    </div>
  );
}
