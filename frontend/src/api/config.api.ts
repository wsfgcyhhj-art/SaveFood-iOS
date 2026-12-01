import type { AppConfig, StatsSummary } from '../types';
import { apiRequest } from './client';

export const configApi = {
  getConfig: (): Promise<AppConfig> => apiRequest<AppConfig>('config/', { auth: false }),
  getStatsSummary: (): Promise<StatsSummary> => apiRequest<StatsSummary>('stats/summary/', { auth: false }),
};
