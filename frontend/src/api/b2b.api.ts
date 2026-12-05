import type {
  BatchPayload,
  BusinessAnalytics,
  BusinessProfile,
  FoodRequest,
  PosKeyResponse,
  PosSyncResponse,
} from '../types';
import { apiRequest } from './client';

export interface PosSyncItemPayload {
  name: string;
  weight_kg: number;
  expiry_info: string;
  storage_conditions: string;
}

export const b2bApi = {
  getProfile: (): Promise<BusinessProfile> => apiRequest<BusinessProfile>('business/profile/'),
  updateProfile: (payload: Partial<BusinessProfile>): Promise<BusinessProfile> =>
    apiRequest<BusinessProfile>('business/profile/', { method: 'PATCH', body: payload }),
  getAnalytics: (): Promise<BusinessAnalytics> => apiRequest<BusinessAnalytics>('business/analytics/'),
  createBatch: (payload: BatchPayload): Promise<FoodRequest> =>
    apiRequest<FoodRequest>('business/batches/', { method: 'POST', body: payload }),
  createQuickBox: (preset: string, sender_liability_accepted: boolean): Promise<FoodRequest> =>
    apiRequest<FoodRequest>('business/quick-box/', { method: 'POST', body: { preset, sender_liability_accepted } }),
  generatePosKey: (): Promise<PosKeyResponse> =>
    apiRequest<PosKeyResponse>('business/pos-key/', { method: 'POST' }),
  revokePosKey: (): Promise<{ revoked: boolean }> =>
    apiRequest<{ revoked: boolean }>('business/pos-key/', { method: 'DELETE' }),
  syncPosLeftovers: (
    posKey: string,
    payload: { reference: string; items: PosSyncItemPayload[]; sender_liability_accepted: boolean },
  ): Promise<PosSyncResponse> =>
    apiRequest<PosSyncResponse>('pos/sync-leftovers/', {
      method: 'POST',
      auth: false,
      headers: { 'X-POS-API-Key': posKey },
      body: payload,
    }),
};
