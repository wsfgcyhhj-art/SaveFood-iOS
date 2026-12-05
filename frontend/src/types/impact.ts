import type { FoodKind, FractionKey } from './enums';

export interface StatsSummary {
  total_requests: number;
  created_requests: number;
  accepted_requests: number;
  picked_up_requests: number;
  delivered_requests: number;
  saved_edible_weight_kg: number;
  recycled_weight_kg: number;
  total_processed_weight_kg: number;
  active_volunteers_count: number;
  organizations_count: number;
  dropoff_points_count: number;
}

export interface NotificationItem {
  event: string;
  text: string;
  status: string;
  error: string;
  created_at: string;
}

export interface TelegramLinkState {
  connected: boolean;
  bot_configured: boolean;
  url: string | null;
  expires_at: string | null;
  notifications: NotificationItem[];
}

export interface BusinessProfile {
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  pickup_time: string;
  schedule_enabled: boolean;
  pos_key_hint: string;
}

export interface CategoryBreakdownItem {
  key: string;
  label: string;
  kg: number;
  value_kgs: number;
}

export interface BusinessAnalytics {
  name: string;
  saved_kg: number | string;
  recycled_kg: number | string;
  co2_kg: number | string;
  co2_factor: string;
  shipments: number;
  issued_on: string;
  certificate_id: string;
  food_value_saved_kgs: number;
  waste_disposal_saved_kgs: number;
  total_savings_kgs: number;
  savings_formula: string;
  category_breakdown: CategoryBreakdownItem[];
}

export interface BatchPayload {
  sender_liability_accepted: boolean;
  title: string;
  description: string;
  weight_kg: string;
  food_kind: FoodKind;
  expiry_info: string;
  storage_conditions: string;
}

export interface PosKeyResponse {
  key: string;
  hint: string;
}

export interface PosSyncResponse {
  request_ids: number[];
  replayed: boolean;
}

export interface FarmerProfile {
  point_id: number;
  name: string;
  address: string;
  daily_limit_kg: string | number;
  received_today_kg: string | number;
  remaining_kg: string | number;
  fractions: FractionKey[];
  is_active: boolean;
}

export interface FarmerProfilePatch {
  daily_limit_kg: string | number;
  fractions: FractionKey[];
  is_active: boolean;
}

export interface PatronageBusiness {
  id: number;
  name: string;
  address: string;
  pickup_time: string;
  subscribed: boolean;
}

export interface PatronageDistrict {
  name: string;
  subscribed: boolean;
}

export interface PatronageState {
  businesses: PatronageBusiness[];
  districts: PatronageDistrict[];
}
