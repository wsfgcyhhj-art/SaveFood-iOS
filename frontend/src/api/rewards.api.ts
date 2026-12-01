import type {
  AchievementsResponse,
  LeaderboardEntry,
  Reward,
  TelegramLinkState,
  UserCoupon,
} from '../types';
import { apiRequest, fetchAll } from './client';

export const rewardsApi = {
  listRewards: (): Promise<Reward[]> => fetchAll<Reward>('rewards/'),
  listMyCoupons: (): Promise<UserCoupon[]> => apiRequest<UserCoupon[]>('rewards/my/'),
  redeemReward: (id: number): Promise<UserCoupon> =>
    apiRequest<UserCoupon>(`rewards/${id}/redeem/`, { method: 'POST' }),
  getAchievements: (): Promise<AchievementsResponse> => apiRequest<AchievementsResponse>('achievements/'),
  getLeaderboard: (): Promise<LeaderboardEntry[]> =>
    apiRequest<LeaderboardEntry[]>('leaderboard/', { auth: false }),
  getTelegramLink: (): Promise<TelegramLinkState> => apiRequest<TelegramLinkState>('telegram/link/'),
  createTelegramLink: (): Promise<TelegramLinkState> =>
    apiRequest<TelegramLinkState>('telegram/link/', { method: 'POST' }),
  unlinkTelegram: (): Promise<void> => apiRequest<void>('telegram/link/', { method: 'DELETE' }),
};
