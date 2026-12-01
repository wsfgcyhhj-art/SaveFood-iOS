import type { FarmerProfile, FarmerProfilePatch, FoodRequest, FractionKey } from '../types';
import { apiRequest } from './client';

export const farmerApi = {
  getProfile: (): Promise<FarmerProfile> => apiRequest<FarmerProfile>('farmer/profile/'),
  updateProfile: (payload: FarmerProfilePatch): Promise<FarmerProfile> =>
    apiRequest<FarmerProfile>('farmer/profile/', { method: 'PATCH', body: payload }),
  listIncoming: (): Promise<FoodRequest[]> => apiRequest<FoodRequest[]>('farmer/incoming/'),
  receiveBatch: (id: number, fraction: FractionKey): Promise<FoodRequest> =>
    apiRequest<FoodRequest>(`farmer/${id}/receive/`, { method: 'POST', body: { fraction } }),
};
