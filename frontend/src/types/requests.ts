import type { RequestUserSummary } from './auth';
import type {
  FacilityKind,
  FoodCategory,
  RequestStatus,
  StorageRequirement,
  SuitabilityCategory,
} from './enums';

export interface DropoffPoint {
  id: number;
  code?: string | null;
  name: string;
  type: SuitabilityCategory | 'smart_box';
  facility_kind: FacilityKind;
  address: string;
  latitude: string;
  longitude: string;
  lat: string;
  lng: string;
  daily_limit_kg: string | null;
  contact_phone: string;
  working_hours: string;
  is_active: boolean;
  is_full?: boolean;
  fill_percent?: number;
  is_farmer_point: boolean;
  created_at: string;
  updated_at: string;
}

export interface SmartBoxStation {
  box_id: string;
  name: string;
  address: string;
  is_active: boolean;
  is_full: boolean;
  fill_percent: number;
  pending_pickups_count?: number;
  is_online?: boolean;
}

export type SmartBoxControlAction =
  | 'open_both'
  | 'close_both'
  | 'open_1'
  | 'close_1'
  | 'open_2'
  | 'close_2'
  | 'close_and_reset';

export interface SmartBoxControlResult {
  box_id: string;
  action: SmartBoxControlAction;
  command: string;
  picked_up_count: number;
  station_is_full: boolean;
  awaiting_confirmation?: boolean;
  fill_percent: number;
}

export interface SmartBoxScanResult {
  box_id: string;
  is_edible: boolean;
  ai_category: 'edible' | 'recycle' | 'not_food';
  box_number: number | null;
  box_label: string | null;
  command: string | null;
  points_earned: number;
  request_id?: number | null;
  ai_comment: string;
}

export interface DropoffPointWithDistance extends DropoffPoint {
  distance: number;
}

export interface FoodRequestPhoto {
  id: number;
  image: string;
  created_at: string;
}

export interface VisionVerdict {
  is_food: boolean;
  photo_matches_description: boolean;
  food_type: string;
  ai_category: FoodCategory;
  ai_comment: string;
  storage_requirement: StorageRequirement;
  safe_window_hours: number;
  estimated_portions: number;
  co2_saved_kg?: number;
  points_reward: number;
  source: 'gemini' | 'fallback' | string;
}

export interface FoodRequest {
  id: number;
  donor: number | null;
  donor_detail?: RequestUserSummary | null;
  volunteer: number | null;
  volunteer_detail?: RequestUserSummary | null;
  dropoff_point: number | null;
  dropoff_point_detail?: DropoffPoint | null;
  photo: string | null;
  photos?: FoodRequestPhoto[];
  title: string;
  description: string;
  weight_kg: string;
  portions: number | null;
  expiry_info: string;
  storage_conditions: string;
  pickup_time_window: string;
  contact_phone: string;
  food_type: string;
  ai_category: FoodCategory;
  final_category: FoodCategory;
  ai_comment: string;
  storage_requirement: StorageRequirement;
  safe_window_hours: number;
  estimated_portions: number;
  points_reward: number;
  points_awarded: boolean;
  latitude: string;
  longitude: string;
  lat: string;
  lng: string;
  address: string;
  status: RequestStatus;
  accepted_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  box_opened_at?: string | null;
  delivery_photo: string | null;
  delivery_lat: string | null;
  delivery_lng: string | null;
  delivery_distance_m: number | null;
  gps_verified: boolean;
  created_at: string;
  updated_at: string;
}

export interface FoodFormDraft {
  title: string;
  description: string;
  weight_kg: string;
  portions: string;
  expiry_info: string;
  storage_conditions: string;
  contact_phone: string;
  address: string;
  pickup_time_window: string;
  latitude: string;
  longitude: string;
}

export interface DeliverPayload {
  dropoff_point_id: number;
  delivery_photo?: File | null;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}
