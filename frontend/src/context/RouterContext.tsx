import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface ParsedRoute {
  name: string;
  id: string;
  hash: string;
}

function normalizeInitialLocation(): void {
  if (window.location.pathname === '/login' && !window.location.hash) {
    window.history.replaceState(null, '', '/#auth');
  }
  if (window.location.pathname === '/auth/google/callback') {
    window.history.replaceState(null, '', '/#auth');
  }
  const reqMatch = /^\/requests\/(\d+)\/?$/.exec(window.location.pathname);
  if (reqMatch && !window.location.hash) {
    window.history.replaceState(null, '', `/#request/${reqMatch[1]}`);
  }
  const boxMatch = /^\/box\/([^/]+)\/?$/.exec(window.location.pathname);
  if (boxMatch && !window.location.hash) {
    window.history.replaceState(null, '', `/#box/${boxMatch[1]}`);
  }
}

function parseHash(rawHash: string): ParsedRoute {
  const cleaned = rawHash.replace(/^#/, '') || 'home';
  const [name = 'home', id = ''] = cleaned.split('/');
  return { name, id, hash: rawHash || '#home' };
}

interface RouterContextValue extends ParsedRoute {
  go: (name: string, id?: string | number) => void;
  returnHash: string;
  setReturnHash: (value: string) => void;
  routeVersion: number;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [parsed, setParsed] = useState<ParsedRoute>(() => {
    normalizeInitialLocation();
    return parseHash(window.location.hash);
  });
  const [returnHash, setReturnHash] = useState('');
  const [routeVersion, setRouteVersion] = useState(0);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHash(window.location.hash);
      setParsed(prev => (prev.hash === next.hash ? prev : next));
      setRouteVersion(v => v + 1);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const go = useCallback((name: string, id: string | number = '') => {
    const suffix = id !== '' && id !== undefined ? `/${id}` : '';
    const nextHash = `#${name}${suffix}`;
    setParsed(parseHash(nextHash));
    setRouteVersion(v => v + 1);
    if (window.location.hash !== nextHash) {
      window.location.hash = `${name}${suffix}`;
    }
  }, []);

  const value = useMemo<RouterContextValue>(
    () => ({ ...parsed, go, returnHash, setReturnHash, routeVersion }),
    [parsed, go, returnHash, routeVersion],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used inside RouterProvider');
  return ctx;
}
