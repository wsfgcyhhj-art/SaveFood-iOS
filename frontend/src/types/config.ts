import type {
  FacilityKind,
  FoodCategory,
  FoodKind,
  FractionKey,
  IconName,
  RequestStatus,
  StorageRequirement,
  SuitabilityCategory,
  UserRole,
} from './enums';

export interface MapCenterConfig {
  lat: number;
  lng: number;
  zoom: number;
}

export interface ImpactRates {
  co2_per_kg: number;
  portion_weight_kg: number;
  story_portion_weight_kg: number;
  points_per_kg_estimate: number;
  food_value_kgs_per_kg: number;
  waste_disposal_kgs_per_kg: number;
  weeks_per_year: number;
  avg_speed_kmh: number;
}

export interface DemoRoleOption {
  role: UserRole;
  label: string;
  icon: IconName;
}

export interface FoodKindOption {
  key: FoodKind;
  label: string;
}

export interface QuickBoxPreset {
  key: string;
  title: string;
  weight_kg: number;
  food_kind: FoodKind;
  category: SuitabilityCategory;
  label: string;
  badge: string;
  subtitle: string;
  tone: 'green' | 'blue' | 'amber';
  icon: IconName;
  test_id: string;
}

export interface DonorSamplePreset {
  key: string;
  label: string;
  description: string;
  image_url: string;
  weight_kg: string;
  expiry_info: string;
  storage_conditions: string;
  address: string;
  pickup_time_window: string;
}

export interface AppDictionaries {
  roles: Record<UserRole, string>;
  statuses: Record<RequestStatus, string>;
  status_steps: RequestStatus[];
  categories: Record<FoodCategory, string>;
  storage_requirements: Record<StorageRequirement, string>;
  facility_kinds: Record<FacilityKind, string>;
  food_kinds: FoodKindOption[];
  fractions: Record<FractionKey, string>;
  quick_box_presets: QuickBoxPreset[];
  donor_sample_presets: DonorSamplePreset[];
}

export interface AppConfig {
  app_name: string;
  city: string;
  city_prepositional: string;
  frontend_url: string;
  telegram_bot_username: string;
  demo_enabled: boolean;
  qa_mode?: boolean;
  rewards_shop_enabled?: boolean;
  apk_download_url: string;
  map_default_center: MapCenterConfig;
  gps_verified_radius_m: number;
  impact_rates: ImpactRates;
  demo_roles: DemoRoleOption[];
  dictionaries: AppDictionaries;
}
