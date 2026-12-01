import type { Organization, VolunteerCreatePayload, VolunteerMember } from '../types';
import { apiRequest, fetchAll } from './client';

export const managerApi = {
  getMyOrganization: (): Promise<Organization> =>
    apiRequest<Organization>('manager/volunteers/my-organization/'),
  listVolunteers: (): Promise<VolunteerMember[]> => fetchAll<VolunteerMember>('manager/volunteers/'),
  createVolunteer: (payload: VolunteerCreatePayload): Promise<VolunteerMember> =>
    apiRequest<VolunteerMember>('manager/volunteers/', { method: 'POST', body: payload }),
  revokeVolunteer: (id: number): Promise<VolunteerMember> =>
    apiRequest<VolunteerMember>(`manager/volunteers/${id}/revoke/`, { method: 'PATCH' }),
  activateVolunteer: (id: number): Promise<VolunteerMember> =>
    apiRequest<VolunteerMember>(`manager/volunteers/${id}/activate/`, { method: 'PATCH' }),
};
