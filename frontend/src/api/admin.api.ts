import type {
  AdminDropoffPoint,
  AdminDropoffPointPayload,
  AdminOrgCreatePayload,
  AdminOverview,
  AdminRequestItem,
  AdminRequestPatch,
  AdminReward,
  AdminRewardPayload,
  AdminUser,
  AdminUserCreatePayload,
  AdminUserPatchPayload,
  Organization,
} from '../types';
import { apiRequest, fetchAll } from './client';

export const adminApi = {
  getOverview: (): Promise<AdminOverview> => apiRequest<AdminOverview>('admin-console/overview/'),

  listRequests: (): Promise<AdminRequestItem[]> =>
    fetchAll<AdminRequestItem>('admin-console/requests/?page_size=100'),
  patchRequest: (id: number, payload: AdminRequestPatch): Promise<AdminRequestItem> =>
    apiRequest<AdminRequestItem>(`admin-console/requests/${id}/`, { method: 'PATCH', body: payload }),
  deleteRequest: (id: number): Promise<void> =>
    apiRequest<void>(`admin-console/requests/${id}/`, { method: 'DELETE' }),

  listOrganizations: (): Promise<Organization[]> =>
    fetchAll<Organization>('admin-console/organizations/?page_size=100'),
  createOrganization: (payload: AdminOrgCreatePayload): Promise<Organization> =>
    apiRequest<Organization>('admin-console/organizations/', { method: 'POST', body: payload }),
  patchOrganization: (
    id: number,
    payload: { is_verified?: boolean; manager?: number | null },
  ): Promise<Organization> =>
    apiRequest<Organization>(`admin-console/organizations/${id}/`, { method: 'PATCH', body: payload }),

  listUsers: (): Promise<AdminUser[]> => fetchAll<AdminUser>('admin-console/users/?page_size=100'),
  createUser: (payload: AdminUserCreatePayload): Promise<AdminUser> =>
    apiRequest<AdminUser>('admin-console/users/', { method: 'POST', body: payload }),
  patchUser: (id: number, payload: AdminUserPatchPayload): Promise<AdminUser> =>
    apiRequest<AdminUser>(`admin-console/users/${id}/`, { method: 'PATCH', body: payload }),

  listDropoffPoints: (): Promise<AdminDropoffPoint[]> =>
    fetchAll<AdminDropoffPoint>('admin-console/dropoff-points/?page_size=100'),
  createDropoffPoint: (payload: AdminDropoffPointPayload): Promise<AdminDropoffPoint> =>
    apiRequest<AdminDropoffPoint>('admin-console/dropoff-points/', { method: 'POST', body: payload }),
  patchDropoffPoint: (id: number, payload: Partial<AdminDropoffPointPayload>): Promise<AdminDropoffPoint> =>
    apiRequest<AdminDropoffPoint>(`admin-console/dropoff-points/${id}/`, { method: 'PATCH', body: payload }),
  deleteDropoffPoint: (id: number): Promise<void> =>
    apiRequest<void>(`admin-console/dropoff-points/${id}/`, { method: 'DELETE' }),

  listRewards: (): Promise<AdminReward[]> => fetchAll<AdminReward>('admin-console/rewards/?page_size=100'),
  createReward: (payload: AdminRewardPayload): Promise<AdminReward> =>
    apiRequest<AdminReward>('admin-console/rewards/', { method: 'POST', body: payload }),
  patchReward: (id: number, payload: Partial<AdminRewardPayload>): Promise<AdminReward> =>
    apiRequest<AdminReward>(`admin-console/rewards/${id}/`, { method: 'PATCH', body: payload }),
  deleteReward: (id: number): Promise<void> =>
    apiRequest<void>(`admin-console/rewards/${id}/`, { method: 'DELETE' }),
};
