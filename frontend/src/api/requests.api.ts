import type {
  DeliverPayload,
  DropoffPoint,
  FoodRequest,
  PaginatedResponse,
  PatronageState,
  SuitabilityCategory,
  VisionVerdict,
} from '../types';
import { apiRequest, fetchAll } from './client';
import { NETWORK_TIMEOUTS } from './network';

export const requestsApi = {
  listRecent: async (limit = 4): Promise<FoodRequest[]> => {
    const res = await apiRequest<FoodRequest[] | PaginatedResponse<FoodRequest>>(
      'requests/?ordering=-created_at',
      { auth: false },
    );
    const items = Array.isArray(res) ? res : res.results;
    return items.slice(0, limit);
  },
  listAll: (): Promise<FoodRequest[]> => fetchAll<FoodRequest>('requests/', false),
  listMine: (): Promise<FoodRequest[]> => fetchAll<FoodRequest>('requests/my/'),
  getById: (id: number): Promise<FoodRequest> => apiRequest<FoodRequest>(`requests/${id}/`),
  analyzeFood: (formData: FormData, signal?: AbortSignal): Promise<VisionVerdict> =>
    apiRequest<VisionVerdict>('ai/analyze-food/', {
      method: 'POST',
      body: formData,
      timeoutMs: NETWORK_TIMEOUTS.AI_UPLOAD_MS,
      signal,
    }),
  create: (formData: FormData, signal?: AbortSignal): Promise<FoodRequest> =>
    apiRequest<FoodRequest>('requests/', {
      method: 'POST',
      body: formData,
      timeoutMs: NETWORK_TIMEOUTS.MEDIA_UPLOAD_MS,
      signal,
    }),
  update: (id: number, formData: FormData, signal?: AbortSignal): Promise<FoodRequest> =>
    apiRequest<FoodRequest>(`requests/${id}/`, {
      method: 'PATCH',
      body: formData,
      timeoutMs: NETWORK_TIMEOUTS.MEDIA_UPLOAD_MS,
      signal,
    }),
  remove: (id: number): Promise<void> => apiRequest<void>(`requests/${id}/`, { method: 'DELETE' }),
  accept: (id: number): Promise<FoodRequest> =>
    apiRequest<FoodRequest>(`requests/${id}/accept/`, { method: 'PATCH' }),
  pickup: (id: number, finalCategory: SuitabilityCategory): Promise<FoodRequest> =>
    apiRequest<FoodRequest>(`requests/${id}/pickup/`, {
      method: 'PATCH',
      body: { final_category: finalCategory },
    }),
  deliver: (id: number, payload: DeliverPayload, signal?: AbortSignal): Promise<FoodRequest> => {
    const hasExtras = Boolean(
      payload.delivery_photo ||
        (payload.delivery_lat !== null &&
          payload.delivery_lat !== undefined &&
          payload.delivery_lng !== null &&
          payload.delivery_lng !== undefined),
    );
    if (hasExtras) {
      const fd = new FormData();
      fd.set('dropoff_point_id', String(payload.dropoff_point_id));
      if (payload.delivery_photo) fd.set('delivery_photo', payload.delivery_photo);
      if (payload.delivery_lat !== null && payload.delivery_lat !== undefined && payload.delivery_lng !== null && payload.delivery_lng !== undefined) {
        fd.set('delivery_lat', String(payload.delivery_lat));
        fd.set('delivery_lng', String(payload.delivery_lng));
      }
      return apiRequest<FoodRequest>(`requests/${id}/deliver/`, {
        method: 'PATCH',
        body: fd,
        timeoutMs: NETWORK_TIMEOUTS.MEDIA_UPLOAD_MS,
        signal,
      });
    }
    return apiRequest<FoodRequest>(`requests/${id}/deliver/`, {
      method: 'PATCH',
      body: { dropoff_point_id: payload.dropoff_point_id },
      signal,
    });
  },
  listDropoffPoints: (): Promise<DropoffPoint[]> => fetchAll<DropoffPoint>('dropoff-points/', false),
  getPatronage: (): Promise<PatronageState> => apiRequest<PatronageState>('volunteer/patronage/'),
  togglePatronage: (body: { business_id?: number; district?: string }): Promise<PatronageState> =>
    apiRequest<PatronageState>('volunteer/patronage/', { method: 'POST', body }),
};
