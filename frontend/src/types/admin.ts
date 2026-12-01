import type { FacilityKind, FoodCategory, RequestStatus, UserRole } from './enums';
import type { DropoffPoint, FoodRequest } from './requests';
import type { Reward } from './rewards';

export interface Organization {
  id: number;
  name: string;
  contact_phone: string;
  description: string;
  manager: number | null;
  manager_email?: string | null;
  manager_name?: string;
  is_verified: boolean;
  is_active: boolean;
  volunteers_count?: number;
  created_at: string;
  updated_at?: string;
}

export interface VolunteerMember {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  is_active: boolean;
  is_verified: boolean;
  delivered_count: number;
  active_requests_count?: number;
}

export interface VolunteerCreatePayload {
  full_name: string;
  email: string;
  phone: string;
  password: string;
}

export interface PointsAdjustment {
  id: number;
  delta: number;
  balance_before: number;
  balance_after: number;
  reason: string;
  admin: number | null;
  admin_email: string | null;
  admin_name: string;
  created_at: string;
}

export interface AdminTopVolunteer {
  id: number;
  full_name: string;
  email: string;
  organization_name: string;
  deliveries_count: number;
  saved_kg: number;
  is_verified: boolean;
}

export interface AdminNotificationLog {
  id: number;
  event: string;
  text: string;
  status: string;
  error: string;
  food_request_id: number | null;
  user_name: string;
  user_email: string;
  user_role: UserRole;
  created_at: string;
}

export interface AdminFoodDistribution {
  shelters_kg: number;
  shelters_count: number;
  recycling_kg: number;
  recycling_count: number;
  b2b_kg: number;
  b2b_count: number;
}

export interface AdminOverview {
  saved_edible_kg: number;
  recycled_kg: number;
  co2_prevented_kg: number;
  users_total: number;
  users_by_role: Record<string, number>;
  requests_total: number;
  requests_active: number;
  requests_completed: number;
  requests_cancelled: number;
  requests_by_status: Record<string, number>;
  coupons_issued: number;
  coupons_used: number;
  active_rewards_count: number;
  organizations_count: number;
  dropoff_points_count: number;
  food_distribution: AdminFoodDistribution;
  top_volunteers: AdminTopVolunteer[];
  recent_notifications: AdminNotificationLog[];
}

export interface AdminUser {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  role: UserRole;
  organization: number | null;
  organization_name: string;
  points_balance: number;
  recent_adjustments: PointsAdjustment[];
  is_verified: boolean;
  is_active: boolean;
  is_email_verified: boolean;
  is_staff: boolean;
  telegram_connected: boolean;
  deliveries_count: number;
  donated_count: number;
  created_at: string;
}

export interface AdminDropoffPoint extends DropoffPoint {
  requests_count: number;
}

export interface AdminReward extends Reward {
  redemptions_count: number;
}

export type AdminRequestItem = FoodRequest;

export interface AdminRequestPatch {
  final_category?: FoodCategory;
  status?: RequestStatus;
  weight_kg?: string;
}

export interface AdminDropoffPointPayload {
  name: string;
  facility_kind: FacilityKind;
  address: string;
  latitude: string;
  longitude: string;
  daily_limit_kg: string | null;
  contact_phone: string;
  working_hours: string;
  is_active: boolean;
}

export interface AdminOrgCreatePayload {
  name: string;
  contact_phone: string;
  description: string;
  manager: number | null;
  is_verified: boolean;
}

export interface AdminUserCreatePayload {
  full_name: string;
  email: string;
  password: string;
  role: UserRole;
}

export interface AdminUserPatchPayload {
  role?: UserRole;
  is_verified?: boolean;
  is_active?: boolean;
  points_delta?: number;
  points_reason?: string;
}

export interface AdminRewardPayload {
  sponsor_name: string;
  title: string;
  description: string;
  points_cost: number;
  stock_quantity: number | null;
  is_active: boolean;
}
