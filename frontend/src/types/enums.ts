export const USER_ROLE = {
  DONOR: 'donor',
  VOLUNTEER: 'volunteer',
  MANAGER: 'manager',
  ADMIN: 'admin',
  BUSINESS: 'business',
  FARMER: 'farmer',
} as const;
export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE];

export const REQUEST_STATUS = {
  CREATED: 'CREATED',
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  ACCEPTED: 'ACCEPTED',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
} as const;
export type RequestStatus = (typeof REQUEST_STATUS)[keyof typeof REQUEST_STATUS];

export const FOOD_CATEGORY = {
  EDIBLE: 'EDIBLE',
  RECYCLING: 'RECYCLING',
  NOT_FOOD: 'NOT_FOOD',
} as const;
export type FoodCategory = (typeof FOOD_CATEGORY)[keyof typeof FOOD_CATEGORY];
export type SuitabilityCategory = typeof FOOD_CATEGORY.EDIBLE | typeof FOOD_CATEGORY.RECYCLING;

export const STORAGE_REQUIREMENT = {
  ROOM_TEMP: 'ROOM_TEMP',
  FRIDGE: 'FRIDGE',
  FREEZER: 'FREEZER',
} as const;
export type StorageRequirement = (typeof STORAGE_REQUIREMENT)[keyof typeof STORAGE_REQUIREMENT];

export const FACILITY_KIND = {
  SHELTER: 'shelter',
  FARM: 'farm',
  COMPOST: 'compost',
  SMART_BOX: 'smart_box',
} as const;
export type FacilityKind = (typeof FACILITY_KIND)[keyof typeof FACILITY_KIND];

export const FOOD_KIND = {
  HOT_MEALS: 'hot_meals',
  BAKERY: 'bakery',
  SALADS: 'salads',
  INGREDIENTS: 'ingredients',
  RECYCLING: 'recycling',
} as const;
export type FoodKind = (typeof FOOD_KIND)[keyof typeof FOOD_KIND];

export const FRACTION_KEY = {
  CATTLE_FEED: 'cattle_feed',
  POULTRY_FEED: 'poultry_feed',
  COMPOST: 'compost',
  BIOGAS: 'biogas',
} as const;
export type FractionKey = (typeof FRACTION_KEY)[keyof typeof FRACTION_KEY];

export const ADMIN_TAB = {
  OVERVIEW: 'overview',
  REQUESTS: 'requests',
  DROPOFF: 'dropoff',
  TEAM: 'team',
  REWARDS: 'rewards',
} as const;
export type AdminTab = (typeof ADMIN_TAB)[keyof typeof ADMIN_TAB];

export const AUTH_MODE = {
  LOGIN: 'login',
  REGISTER: 'register',
  VERIFY: 'verify',
} as const;
export type AuthMode = (typeof AUTH_MODE)[keyof typeof AUTH_MODE];

export const MAP_FILTER = {
  ALL: 'all',
  EDIBLE: 'EDIBLE',
  RECYCLING: 'RECYCLING',
  POINTS: 'points',
} as const;
export type MapFilter = (typeof MAP_FILTER)[keyof typeof MAP_FILTER];

export const ICON_NAMES = [
  'leaf', 'heart', 'arrow-left', 'camera', 'sparkles', 'map-pin', 'house', 'plus',
  'clipboard-list', 'gift', 'map', 'route', 'user', 'search', 'recycle', 'check',
  'clock', 'users', 'shield-check', 'coffee', 'shopping-bag', 'monitor', 'x',
  'chevron-right', 'menu', 'log-out', 'upload', 'arrow-right', 'mail', 'phone',
  'loader-circle', 'package', 'circle-check', 'navigation', 'wheat', 'truck',
  'settings', 'lock-keyhole', 'ticket', 'check-check', 'download', 'smartphone',
] as const;
export type IconName = (typeof ICON_NAMES)[number];
