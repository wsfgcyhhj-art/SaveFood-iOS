import { useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { useConfig } from '../../context/ConfigContext';
import { BadgePill } from './BadgePill';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';
import { Icon } from './Icon';
import { Modal } from './Modal';

export interface InstallAndroidModalProps {
  open: boolean;
  onClose: () => void;
}

export function InstallAndroidModal({ open, onClose }: InstallAndroidModalProps) {
  const { config } = useConfig();
  const apkUrl =
    import.meta.env.VITE_APK_DOWNLOAD_URL || config?.apk_download_url || '/downloads/SaveFood.apk';
  const appName = config?.app_name ?? 'SaveFood';

  const [apkAvailable, setApkAvailable] = useState<boolean | null>(null);
  const [apkSizeMb, setApkSizeMb] = useState('');
  const [installed, setInstalled] = useState<boolean>(() => {
    return Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
  });
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaHint, setPwaHint] = useState('');

  useEffect(() => {
    const onBeforeInstall = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setPwaHint('');
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setPwaHint(`Приложение ${appName} установлено на устройство ✓`);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [appName]);

  useEffect(() => {
    if (!open) return;
    setPwaHint('');
    if (apkAvailable !== null) return;
    let mounted = true;
    void fetch(apkUrl, { method: 'HEAD' })
      .then(resp => {
        if (!mounted) return;
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        const ok = resp.ok && !ct.includes('text/html');
        setApkAvailable(ok);
        const len = Number(resp.headers.get('content-length') || 0);
        if (ok && len > 0) {
          setApkSizeMb(`${(len / (1024 * 1024)).toFixed(1)} МБ`);
        }
      })
      .catch(() => {
        if (mounted) setApkAvailable(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, apkUrl, apkAvailable]);

  const handleInstallPwa = async () => {
    if (installed) {
      setPwaHint(`${appName} уже работает в режиме установленного приложения.`);
      return;
    }
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      setDeferredPrompt(null);
      if (choice?.outcome === 'accepted') {
        setInstalled(true);
        setPwaHint('Установка запущена ✓');
      } else {
        setPwaHint('Вы можете установить приложение позже через меню браузера.');
      }
      return;
    }
    setPwaHint(
      'В Chrome/Edge нажмите меню браузера (⋮) → «Установить приложение» или «Добавить на главный экран».',
    );
  };

  const installOriginUrl = `${window.location.origin}/`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel={`Скачать приложение ${appName}`}
      panelClassName="install-modal-panel"
      testId="install-modal"
    >
      <BrandLogo />
      <h2>Скачать приложение {appName}</h2>
      <p className="install-modal-sub">
        Установите нативное приложение {appName} для Android или пользуйтесь веб-версией в мобильном
        браузере.
      </p>

      <div className="install-section">
        <h3>
          <Icon name="smartphone" size="small" />
          <span>Android — нативное приложение (APK)</span>
        </h3>
        {apkAvailable !== false ? (
          <a
            className="button"
            href={apkUrl}
            download="SaveFood.apk"
            data-testid="download-apk-btn"
          >
            <Icon name="download" />
            <span>Скачать SaveFood.apk{apkSizeMb ? ` (${apkSizeMb})` : ''}</span>
          </a>
        ) : (
          <p className="caption muted">
            APK-файл временно недоступен — используйте установку веб-приложения ниже.
          </p>
        )}

        {installed ? (
          <BadgePill icon="circle-check">Приложение уже установлено ✓</BadgePill>
        ) : (
          <Button
            variant="secondary"
            icon="sparkles"
            data-testid="install-pwa-btn"
            onClick={() => {
              void handleInstallPwa();
            }}
          >
            {deferredPrompt
              ? 'Установить PWA в 1 тап'
              : 'Установить как веб-приложение (Android / Chrome)'}
          </Button>
        )}

        {pwaHint && (
          <p className="caption muted" data-testid="pwa-install-hint">
            {pwaHint}
          </p>
        )}
      </div>

      <div className="install-section">
        <h3>
          <Icon name="sparkles" size="small" />
          <span>Другие устройства (мобильный браузер)</span>
        </h3>
        <p className="caption muted">
          На всех остальных смартфонах и компьютерах {appName} работает напрямую через мобильный
          браузер по ссылке без установки.
        </p>
      </div>

      <div className="install-section install-qr-wrap">
        <h3>
          <Icon name="monitor" size="small" />
          <span>Открыть на смартфоне по QR-коду</span>
        </h3>
        <div className="qr-box qr-box--install">
          <QRCodeCanvas
            id="install-app-qr"
            value={installOriginUrl}
            size={180}
            includeMargin
            bgColor="#FFFFFF"
            fgColor="#0F1F17"
            aria-label={`QR-код для открытия приложения ${appName}`}
          />
        </div>
        <span className="install-url-chip">{installOriginUrl}</span>
      </div>

      <Button variant="ghost" onClick={onClose}>
        Закрыть
      </Button>
    </Modal>
  );
}
