import type { UserRole } from './enums';

export interface Reward {
  id: number;
  sponsor_name: string;
  title: string;
  description: string;
  points_cost: number;
  image?: string | null;
  image_url?: string | null;
  stock_quantity: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserCoupon {
  id: number;
  user: number;
  reward: number;
  reward_detail: Reward;
  points_spent: number;
  qr_code_token: string;
  is_used: boolean;
  user_points_balance: number;
  created_at: string;
}

export interface Badge {
  id: number;
  name: string;
  icon: string;
  description: string;
  target: number;
  current: number | string;
  progress: number;
  earned: boolean;
  awarded_at: string | null;
}

export interface AchievementMetrics {
  first_request?: number;
  saved_kg?: number | string;
  deliveries?: number;
  recycling?: number;
  redemptions?: number;
}

export interface AchievementsResponse {
  metrics: AchievementMetrics;
  badges: Badge[];
}

export interface LeaderboardEntry {
  name: string;
  role: UserRole;
  saved_kg: number | string;
}
