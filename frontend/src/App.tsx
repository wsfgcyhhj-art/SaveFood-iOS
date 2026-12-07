import { useEffect, useRef } from 'react';
import { Button } from './components/ui/Button';
import { EmptyState } from './components/ui/EmptyState';
import { InstallAndroidModal } from './components/ui/InstallAndroidModal';
import { LegalLinks } from './components/ui/LegalConsent';
import { TopNavBar } from './components/ui/TabBar';
import { Skeleton } from './components/ui/Skeleton';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfigProvider, useConfig } from './context/ConfigContext';
import { DonorDraftProvider } from './context/DonorDraftContext';
import { InstallProvider, useInstall } from './context/InstallContext';
import { RouterProvider, useRouter } from './context/RouterContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { AdminCommandCenterPage } from './pages/AdminCommandCenterPage';
import { B2BCabinetPage } from './pages/B2BCabinetPage';
import { DonorCreatePage } from './pages/DonorCreatePage';
import { DonorRequestsPage } from './pages/DonorRequestsPage';
import { FarmerCabinetPage } from './pages/FarmerCabinetPage';
import { LandingPage } from './pages/LandingPage';
import { LegalPage } from './pages/LegalPage';
import { LoginPage } from './pages/LoginPage';
import { ManagerPage } from './pages/ManagerPage';
import { ProfilePage } from './pages/ProfilePage';
import { RequestDetailPage } from './pages/RequestDetailPage';
import { RewardsShopPage } from './pages/RewardsShopPage';
import { SmartBoxScanPage } from './pages/SmartBoxScanPage';
import { VolunteerMapPage } from './pages/VolunteerMapPage';
import type { User, UserRole } from './types';
import { USER_ROLE } from './types';

const ROUTE_ROLES: Partial<Record<string, ReadonlyArray<UserRole>>> = {
  create: [USER_ROLE.DONOR],
  analyzing: [USER_ROLE.DONOR],
  verdict: [USER_ROLE.DONOR],
  tracker: [USER_ROLE.DONOR],
  rewards: [USER_ROLE.DONOR],
  qr: [USER_ROLE.DONOR],
  inspection: [USER_ROLE.VOLUNTEER],
  delivery: [USER_ROLE.VOLUNTEER],
  manager: [USER_ROLE.MANAGER],
  invite: [USER_ROLE.MANAGER],
  business: [USER_ROLE.BUSINESS],
  certificate: [USER_ROLE.BUSINESS],
  farmer: [USER_ROLE.FARMER],
  admin: [USER_ROLE.ADMIN],
};

function canAccessRoute(routeName: string, user: User | null, isAdmin: boolean): boolean {
  if (routeName === 'profile') {
    return Boolean(user);
  }
  if (routeName === 'admin') {
    return isAdmin;
  }
  const allowed = ROUTE_ROLES[routeName];
  if (!allowed) {
    return true;
  }
  return Boolean(user && allowed.includes(user.role));
}

function AppRouter() {
  const { config, loading: configLoading, error: configError, reloadConfig } = useConfig();
  const { user, loading: authLoading, isAdmin } = useAuth();
  const { isInstalled } = useInstall();
  const { name, id, go, setReturnHash } = useRouter();
  const { message, error, showMessage } = useToast();

  const splashDismissedRef = useRef(false);

  useEffect(() => {
    if (splashDismissedRef.current) return;
    if (configLoading || authLoading) return;

    splashDismissedRef.current = true;
    const splash = document.getElementById('app-splash');
    if (!splash) return;
    splash.classList.add('is-hiding');
    window.setTimeout(() => {
      splash.remove();
    }, 360);
  }, [configLoading, authLoading]);

  const allowed = canAccessRoute(name, user, isAdmin);

  useEffect(() => {
    if (configLoading || authLoading) return;
    if (!allowed) {
      if (!user) {
        setReturnHash(id ? `${name}/${id}` : name);
      } else {
        setReturnHash('');
      }
      showMessage('Войдите под подходящей ролью.');
      go('auth');
    }
  }, [configLoading, authLoading, allowed, user, name, id, go, setReturnHash, showMessage]);

  const renderScreen = () => {
    if (name === 'terms' || name === 'privacy') return <LegalPage key={name} name={name} />;

    if (configError && !config) {
      return (
        <div className="shell">
          <article className="screen" data-screen="error">
            <div className="scroll">
              <EmptyState
                message={`Не удалось подключиться: ${configError}`}
                action={
                  <Button variant="primary" onClick={() => void reloadConfig()}>
                    Повторить
                  </Button>
                }
              />
            </div>
          </article>
        </div>
      );
    }

    if (configLoading || authLoading || !config) {
      return <Skeleton />;
    }

    if (!allowed) {
      return <LoginPage />;
    }

    switch (name) {
      case 'home':
        return <LandingPage />;
      case 'auth':
        return <LoginPage />;
      case 'create':
      case 'analyzing':
      case 'verdict':
        return <DonorCreatePage />;
      case 'request':
        return <RequestDetailPage />;
      case 'tracker':
        return <DonorRequestsPage />;
      case 'rewards':
      case 'qr':
        return <RewardsShopPage />;
      case 'map':
      case 'list':
      case 'inspection':
      case 'delivery':
        return <VolunteerMapPage />;
      case 'manager':
      case 'invite':
        return <ManagerPage />;
      case 'business':
      case 'certificate':
        return <B2BCabinetPage />;
      case 'farmer':
        return <FarmerCabinetPage />;
      case 'profile':
        return <ProfilePage />;
      case 'box':
        return <SmartBoxScanPage />;
      case 'admin':
        return <AdminCommandCenterPage />;
      default:
        return <LandingPage />;
    }
  };

  return (
    <div className="app-frame">
      <TopNavBar />
      {renderScreen()}
      <footer className="app-footer"><LegalLinks /></footer>
      {!isInstalled && <InstallAndroidModal />}
      {error && (
        <div className="app-message error" role="alert">
          {error}
        </div>
      )}
      {!error && message && (
        <div className="app-message" role="status">
          {message}
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <ConfigProvider>
      <InstallProvider>
        <ToastProvider>
          <RouterProvider>
            <AuthProvider>
              <DonorDraftProvider>
                <AppRouter />
              </DonorDraftProvider>
            </AuthProvider>
          </RouterProvider>
        </ToastProvider>
      </InstallProvider>
    </ConfigProvider>
  );
}
