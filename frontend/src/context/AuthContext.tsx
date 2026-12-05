import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi } from '../api/auth.api';
import { hasSession, setTokens, setUnauthorizedHandler } from '../api/client';
import type { GoogleLoginPayload, LoginPayload, RegisterPayload, User, UserRole } from '../types';
import { USER_ROLE } from '../types';
import { useRouter } from './RouterContext';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  refreshUser: () => Promise<User | null>;
  loginWithGoogle: (payload: GoogleLoginPayload) => Promise<User>;
  loginWithPassword: (payload: LoginPayload) => Promise<User>;
  registerAccount: (payload: RegisterPayload) => Promise<{ verified: boolean }>;
  loginWithDemo: (role: UserRole) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function defaultLandingRouteForRole(user: User, fromDemo: boolean): string {
  if (user.role === USER_ROLE.ADMIN || user.is_staff) return 'admin';
  switch (user.role) {
    case USER_ROLE.DONOR:
      return fromDemo ? 'create' : 'tracker';
    case USER_ROLE.VOLUNTEER:
      return 'map';
    case USER_ROLE.MANAGER:
      return 'manager';
    case USER_ROLE.BUSINESS:
      return 'business';
    case USER_ROLE.FARMER:
      return 'farmer';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { go, returnHash, setReturnHash } = useRouter();
  const { showMessage } = useToast();

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (!hasSession()) {
      setUser(null);
      return null;
    }
    try {
      const me = await authApi.getMe();
      setUser(me);
      return me;
    } catch {
      setTokens(null);
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    setUnauthorizedHandler(() => {
      setUser(null);
      showMessage('Сессия истекла. Войдите снова.');
      go('auth');
    });

    void (async () => {
      try {
        if (hasSession()) {
          const me = await authApi.getMe();
          if (active) setUser(me);
        }
      } catch {
        setTokens(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, [go, showMessage]);

  const navigateAfterLogin = useCallback(
    (me: User, fromDemo: boolean) => {
      if (returnHash) {
        const [rName, rId = ''] = returnHash.split('/');
        setReturnHash('');
        go(rName, rId);
      } else {
        go(defaultLandingRouteForRole(me, fromDemo));
      }
    },
    [go, returnHash, setReturnHash],
  );

  const loginWithPassword = useCallback(
    async (payload: LoginPayload): Promise<User> => {
      const tokens = await authApi.login(payload);
      setTokens(tokens);
      const me = await authApi.getMe();
      setUser(me);
      navigateAfterLogin(me, false);
      return me;
    },
    [navigateAfterLogin],
  );

  const loginWithGoogle = useCallback(
    async (payload: GoogleLoginPayload): Promise<User> => {
      const { user: me, access, refresh } = await authApi.googleLogin(payload);
      setTokens({ access, refresh });
      setUser(me);
      navigateAfterLogin(me, false);
      return me;
    },
    [navigateAfterLogin],
  );

  const registerAccount = useCallback(
    async (payload: RegisterPayload): Promise<{ verified: boolean }> => {
      const res = await authApi.register(payload);
      if (res.access && res.refresh) {
        setTokens({ access: res.access, refresh: res.refresh });
        const me = await authApi.getMe();
        setUser(me);
        navigateAfterLogin(me, false);
        return { verified: true };
      }
      return { verified: false };
    },
    [navigateAfterLogin],
  );

  const loginWithDemo = useCallback(
    async (role: UserRole): Promise<User> => {
      const tokens = await authApi.demoLogin(role);
      setTokens(tokens);
      const me = await authApi.getMe();
      setUser(me);
      navigateAfterLogin(me, true);
      return me;
    },
    [navigateAfterLogin],
  );

  const logout = useCallback(() => {
    setTokens(null);
    setUser(null);
    setReturnHash('');
    go('auth');
  }, [go, setReturnHash]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin: Boolean(user && (user.role === USER_ROLE.ADMIN || user.is_staff)),
      refreshUser,
      loginWithPassword,
      loginWithGoogle,
      registerAccount,
      loginWithDemo,
      logout,
    }),
    [user, loading, refreshUser, loginWithPassword, loginWithGoogle, registerAccount, loginWithDemo, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
