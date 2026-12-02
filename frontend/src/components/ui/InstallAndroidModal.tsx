import { useEffect, useState } from 'react';
import { useConfig } from '../../context/ConfigContext';
import { useInstall } from '../../context/InstallContext';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';
import { Icon } from './Icon';
import { Modal } from './Modal';

export function InstallAndroidModal() {
  const { config } = useConfig();
  const { isInstalled, isAndroid, hasPwaPrompt, installOpen, closeInstall, triggerPwaInstall } =
    useInstall();

  const apkUrl =
    import.meta.env.VITE_APK_DOWNLOAD_URL || config?.apk_download_url || '/downloads/SaveFood.apk';
  const appName = config?.app_name ?? 'SaveFood';

  const [apkAvailable, setApkAvailable] = useState<boolean | null>(null);
  const [apkSizeMb, setApkSizeMb] = useState('');
  const [pwaHint, setPwaHint] = useState('');

  useEffect(() => {
    if (!installOpen || isInstalled) return;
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
  }, [installOpen, isInstalled, apkUrl, apkAvailable]);

  if (isInstalled) {
    return null;
  }

  const handleInstallPwa = async () => {
    const outcome = await triggerPwaInstall();
    if (outcome === 'accepted') {
      setPwaHint('Установка запущена ✓');
    } else if (outcome === 'dismissed') {
      setPwaHint('Установить можно позже из профиля.');
    } else {
      setPwaHint('Меню браузера (⋮) → «Добавить на главный экран».');
    }
  };

  return (
    <Modal
      open={installOpen}
      onClose={closeInstall}
      ariaLabel={`Установить ${appName}`}
      panelClassName="install-modal-panel"
      testId="install-modal"
    >
      <BrandLogo />
      <h2>Установить {appName}</h2>

      {isAndroid && apkAvailable !== false && (
        <div className="install-section">
          <h3>
            <Icon name="smartphone" size="small" />
            <span>Android-приложение (APK)</span>
          </h3>
          <a
            className="button"
            href={apkUrl}
            download="SaveFood.apk"
            data-testid="download-apk-btn"
          >
            <Icon name="download" />
            <span>Скачать SaveFood.apk{apkSizeMb ? ` (${apkSizeMb})` : ''}</span>
          </a>
        </div>
      )}

      {(hasPwaPrompt || !isAndroid || apkAvailable === false) && (
        <div className="install-section">
          <h3>
            <Icon name="sparkles" size="small" />
            <span>Веб-приложение</span>
          </h3>
          <Button
            variant={isAndroid && apkAvailable !== false ? 'secondary' : 'primary'}
            icon="sparkles"
            data-testid="install-pwa-btn"
            onClick={() => {
              void handleInstallPwa();
            }}
          >
            {hasPwaPrompt ? 'Установить веб-приложение' : 'Добавить на главный экран'}
          </Button>
        </div>
      )}

      {isAndroid && apkAvailable !== false && !hasPwaPrompt && (
        <div className="install-section">
          <Button
            variant="secondary"
            icon="sparkles"
            data-testid="install-pwa-btn"
            onClick={() => {
              void handleInstallPwa();
            }}
          >
            Добавить на главный экран
          </Button>
        </div>
      )}

      {!isAndroid && apkAvailable !== false && (
        <div className="install-section">
          <h3>
            <Icon name="smartphone" size="small" />
            <span>Android APK</span>
          </h3>
          <a
            className="button secondary"
            href={apkUrl}
            download="SaveFood.apk"
            data-testid="download-apk-btn"
          >
            <Icon name="download" />
            <span>Скачать SaveFood.apk{apkSizeMb ? ` (${apkSizeMb})` : ''}</span>
          </a>
        </div>
      )}

      {pwaHint && (
        <p className="caption muted" data-testid="pwa-install-hint">
          {pwaHint}
        </p>
      )}

      <Button variant="ghost" onClick={closeInstall}>
        Закрыть
      </Button>
    </Modal>
  );
}
