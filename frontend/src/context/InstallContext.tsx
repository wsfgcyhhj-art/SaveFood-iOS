import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const INSTALL_DISMISSED_KEY = 'savefood.install_dismissed';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
  );
}

export function isInstalledApp(): boolean {
  return isCapacitorNative() || isStandalonePwa();
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isMobileBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '') ||
    Boolean(window.matchMedia?.('(max-width: 768px)').matches)
  );
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  try {
    localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
  } catch {
    // Приватный режим без localStorage
  }
}

interface InstallContextValue {
  isInstalled: boolean;
  isAndroid: boolean;
  canShowInstall: boolean;
  hasPwaPrompt: boolean;
  dismissed: boolean;
  installOpen: boolean;
  openInstall: () => void;
  closeInstall: () => void;
  triggerPwaInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const InstallContext = createContext<InstallContextValue | null>(null);

export function InstallProvider({ children }: { children: ReactNode }) {
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isInstalledApp());
  const [mobile, setMobile] = useState<boolean>(() => isMobileBrowser());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed());
  const [installOpen, setInstallOpen] = useState(false);

  useEffect(() => {
    const syncEnvironment = () => {
      const nextInstalled = isInstalledApp();
      setIsInstalled(nextInstalled);
      setMobile(isMobileBrowser());
      if (nextInstalled) {
        setInstallOpen(false);
        setDeferredPrompt(null);
      }
    };

    const onBeforeInstall = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      if (!isInstalledApp()) {
        setDeferredPrompt(e);
      }
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallOpen(false);
    };

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    mediaQuery?.addEventListener?.('change', syncEnvironment);
    window.addEventListener('resize', syncEnvironment);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      mediaQuery?.removeEventListener?.('change', syncEnvironment);
      window.removeEventListener('resize', syncEnvironment);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const openInstall = useCallback(() => {
    if (isInstalledApp()) return;
    setInstallOpen(true);
  }, []);

  const closeInstall = useCallback(() => {
    setInstallOpen(false);
    setDismissed(true);
    writeDismissed();
  }, []);

  const triggerPwaInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (isInstalledApp()) {
      setIsInstalled(true);
      setInstallOpen(false);
      return 'accepted';
    }
    if (!deferredPrompt) {
      return 'unavailable';
    }
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice.catch(() => null);
    setDeferredPrompt(null);
    if (choice?.outcome === 'accepted') {
      setIsInstalled(true);
      setInstallOpen(false);
      return 'accepted';
    }
    setDismissed(true);
    writeDismissed();
    return 'dismissed';
  }, [deferredPrompt]);

  const value = useMemo<InstallContextValue>(
    () => ({
      isInstalled,
      isAndroid: isAndroidBrowser(),
      canShowInstall: !isInstalled && mobile,
      hasPwaPrompt: Boolean(deferredPrompt),
      dismissed,
      installOpen: !isInstalled && installOpen,
      openInstall,
      closeInstall,
      triggerPwaInstall,
    }),
    [isInstalled, mobile, deferredPrompt, dismissed, installOpen, openInstall, closeInstall, triggerPwaInstall],
  );

  return <InstallContext.Provider value={value}>{children}</InstallContext.Provider>;
}

export function useInstall(): InstallContextValue {
  const ctx = useContext(InstallContext);
  if (!ctx) throw new Error('useInstall must be used inside InstallProvider');
  return ctx;
}
