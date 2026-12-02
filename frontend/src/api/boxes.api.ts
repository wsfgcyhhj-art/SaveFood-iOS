import type { SmartBoxScanResult, SmartBoxStation } from '../types';
import { apiRequest, hasSession } from './client';
import { NETWORK_TIMEOUTS } from './network';

export const boxesApi = {
  getStation(boxId: string, signal?: AbortSignal): Promise<SmartBoxStation> {
    return apiRequest<SmartBoxStation>(`boxes/${encodeURIComponent(boxId)}/`, {
      auth: false,
      signal,
    });
  },

  scan(boxId: string, body: FormData, signal?: AbortSignal): Promise<SmartBoxScanResult> {
    return apiRequest<SmartBoxScanResult>(`boxes/${encodeURIComponent(boxId)}/scan/`, {
      method: 'POST',
      body,
      auth: hasSession(),
      timeoutMs: NETWORK_TIMEOUTS.AI_UPLOAD_MS,
      signal,
    });
  },
};
