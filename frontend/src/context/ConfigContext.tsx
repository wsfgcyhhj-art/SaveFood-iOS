import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { configApi } from '../api/config.api';
import type { AppConfig } from '../types';
import { getErrorMessage } from '../utils/format';

interface ConfigContextValue {
  config: AppConfig | null;
  loading: boolean;
  error: string;
  reloadConfig: () => Promise<void>;
  getRoleLabel: (role: string | undefined) => string;
  getStatusLabel: (status: string | undefined) => string;
  getCategoryLabel: (category: string | undefined) => string;
  getStorageLabel: (storage: string | undefined) => string;
  getFacilityLabel: (kind: string | undefined) => string;
  getFractionLabel: (fraction: string | undefined) => string;
  botHandle: string;
}

const ConfigContext = createContext<ConfigContextValue | null>(null);

function getLabel(labels: Partial<Record<string, string>> | undefined, key: string | undefined): string {
  if (!key) return '';
  return labels?.[key] || key;
}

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
      setError(getErrorMessage(err, 'Не удалось загрузить настройки.'));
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
      getRoleLabel: role => getLabel(dict?.roles, role),
      getStatusLabel: status => getLabel(dict?.statuses, status),
      getCategoryLabel: category => getLabel(dict?.categories, category),
      getStorageLabel: storage => getLabel(dict?.storage_requirements, storage),
      getFacilityLabel: kind => getLabel(dict?.facility_kinds, kind),
      getFractionLabel: fraction => getLabel(dict?.fractions, fraction),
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
