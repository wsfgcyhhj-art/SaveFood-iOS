import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { configApi } from '../api/config.api';
import type {
  AppConfig,
  FacilityKind,
  FoodCategory,
  FractionKey,
  RequestStatus,
  StorageRequirement,
  UserRole,
} from '../types';
import { getErrorMessage } from '../utils/format';

interface ConfigContextValue {
  config: AppConfig | null;
  loading: boolean;
  error: string;
  reloadConfig: () => Promise<void>;
  getRoleLabel: (role: UserRole | string | undefined) => string;
  getStatusLabel: (status: RequestStatus | string | undefined) => string;
  getCategoryLabel: (cat: FoodCategory | string | undefined) => string;
  getStorageLabel: (storage: StorageRequirement | string | undefined) => string;
  getFacilityLabel: (kind: FacilityKind | string | undefined) => string;
  getFractionLabel: (fraction: FractionKey | string | undefined) => string;
  botHandle: string;
}

const ConfigContext = createContext<ConfigContextValue | null>(null);

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reloadConfig = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await configApi.getConfig();
      setConfig(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Не удалось загрузить конфигурацию приложения.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadConfig();
  }, [reloadConfig]);

  const value = useMemo<ConfigContextValue>(() => {
    const dict = config?.dictionaries;
    return {
      config,
      loading,
      error,
      reloadConfig,
      getRoleLabel: role => (role && dict?.roles[role as UserRole]) || String(role ?? ''),
      getStatusLabel: status => (status && dict?.statuses[status as RequestStatus]) || String(status ?? ''),
      getCategoryLabel: cat => (cat && dict?.categories[cat as FoodCategory]) || String(cat ?? ''),
      getStorageLabel: storage => (storage && dict?.storage_requirements[storage as StorageRequirement]) || String(storage ?? ''),
      getFacilityLabel: kind => (kind && dict?.facility_kinds[kind as FacilityKind]) || String(kind ?? ''),
      getFractionLabel: frac => (frac && dict?.fractions[frac as FractionKey]) || String(frac ?? ''),
      botHandle: config?.telegram_bot_username ? `@${config.telegram_bot_username}` : 'Telegram-бот',
    };
  }, [config, loading, error, reloadConfig]);

  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export function useConfig(): ConfigContextValue {
  const ctx = useContext(ConfigContext);
  if (!ctx) throw new Error('useConfig must be used inside ConfigProvider');
  return ctx;
}
