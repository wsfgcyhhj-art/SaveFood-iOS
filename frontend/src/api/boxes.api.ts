import type { DropoffPoint, PaginatedResponse, SmartBoxScanResult } from '../types';
import { apiRequest, hasSession } from './client';

export const boxesApi = {
  async getStation(boxId: string): Promise<DropoffPoint | null> {
    const data = await apiRequest<DropoffPoint[] | PaginatedResponse<DropoffPoint>>(
      `dropoff-points/?code=${encodeURIComponent(boxId)}`,
      { auth: false },
    );
    const items = Array.isArray(data) ? data : data.results;
    return items[0] ?? null;
  },

  scan(boxId: string, body: FormData): Promise<SmartBoxScanResult> {
    return apiRequest<SmartBoxScanResult>(`boxes/${encodeURIComponent(boxId)}/scan/`, {
      method: 'POST',
      body,
      auth: hasSession(),
    });
  },
};
