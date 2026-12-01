import './native.css';
import { esc, icon, button, badge, BrandLogo } from './ui.js';

export const nativeState = {
  installModal: false,
  deferredPrompt: null,
  installed: false,
  apkAvailable: null,
  apkSizeMb: '',
  pwaHint: '',
};

let splashDismissed = false;

export function haptic(ms = 12) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore on platforms where vibrate is restricted.
  }
}

export function dismissSplash() {
  if (splashDismissed) return;
  splashDismissed = true;
  const el = document.querySelector('#app-splash');
  if (!el) return;
  el.classList.add('is-hiding');
  setTimeout(() => el.remove(), 420);
}

export function initNativeShell(onStateChange) {
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  nativeState.installed = Boolean(standalone);

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    nativeState.deferredPrompt = e;
    nativeState.pwaHint = '';
    if (nativeState.installModal) onStateChange?.();
  });

  window.addEventListener('appinstalled', () => {
    nativeState.installed = true;
    nativeState.deferredPrompt = null;
    nativeState.pwaHint = 'Приложение SaveFood установлено на устройство ✓';
    if (nativeState.installModal) onStateChange?.();
  });
}

export async function checkApkAvailable() {
  if (nativeState.apkAvailable !== null) return nativeState.apkAvailable;
  try {
    const resp = await fetch('/downloads/SaveFood.apk', { method: 'HEAD' });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const isApk = resp.ok && !ct.includes('text/html');
    nativeState.apkAvailable = isApk;
    const len = Number(resp.headers.get('content-length') || 0);
    if (isApk && len > 0) {
      nativeState.apkSizeMb = (len / (1024 * 1024)).toFixed(1) + ' МБ';
    }
  } catch {
    nativeState.apkAvailable = false;
  }
  return nativeState.apkAvailable;
}

export async function triggerPwaInstall() {
  if (nativeState.installed) {
    nativeState.pwaHint = 'SaveFood уже работает в режиме установленного приложения.';
    return;
  }
  if (nativeState.deferredPrompt) {
    nativeState.deferredPrompt.prompt();
    const choice = await nativeState.deferredPrompt.userChoice.catch(() => null);
    nativeState.deferredPrompt = null;
    if (choice?.outcome === 'accepted') {
      nativeState.installed = true;
      nativeState.pwaHint = 'Установка запущена ✓';
    } else {
      nativeState.pwaHint = 'Вы можете установить приложение позже через меню браузера.';
    }
    return;
  }
  nativeState.pwaHint = 'В Chrome/Edge нажмите меню браузера (⋮) → «Установить приложение» или «Добавить на главный экран».';
}

export function getInstallUrl() {
  return location.origin + '/';
}

export function renderInstallModal() {
  const url = getInstallUrl();
  const hasApk = nativeState.apkAvailable !== false;
  return `<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="Скачать приложение SaveFood" data-testid="install-modal">
    <div class="modal-panel install-modal-panel">
      <button type="button" class="close" data-action="close-install" aria-label="Закрыть">${icon('x')}</button>
      ${BrandLogo()}
      <h2>Скачать приложение SaveFood</h2>
      <p class="install-modal-sub">Установите нативное Android-приложение или PWA на главный экран смартфона.</p>

      <div class="install-section">
        <h3>${icon('smartphone', 'small')}<span>Android (APK и быстрая установка)</span></h3>
        ${hasApk
          ? `<a class="button" href="/downloads/SaveFood.apk" download="SaveFood.apk" data-testid="download-apk-btn">${icon('download')}<span>Скачать SaveFood.apk${nativeState.apkSizeMb ? ` (${esc(nativeState.apkSizeMb)})` : ''}</span></a>`
          : `<p class="caption muted">APK-файл пока не загружен на сервер — используйте установку PWA в 1 тап ниже.</p>`
        }
        ${nativeState.installed
          ? badge('Приложение уже установлено ✓', '', 'circle-check')
          : button(
              nativeState.deferredPrompt ? 'Установить PWA в 1 тап' : 'Установить как PWA (Chrome / Android)',
              'install-pwa',
              'secondary',
              'sparkles',
              'data-testid="install-pwa-btn"'
            )
        }
        ${nativeState.pwaHint ? `<p class="caption muted" data-testid="pwa-install-hint">${esc(nativeState.pwaHint)}</p>` : ''}
      </div>

      <div class="install-section">
        <h3>${icon('sparkles', 'small')}<span>iPhone / iPad (iOS Safari)</span></h3>
        <ol class="ios-steps">
          <li>Откройте SaveFood в браузере <strong>Safari</strong>.</li>
          <li>Нажмите кнопку <strong>«Поделиться»</strong> (иконка квадрата со стрелкой вверх).</li>
          <li>Выберите <strong>«На экран „Домой“»</strong> → <strong>«Добавить»</strong>.</li>
        </ol>
      </div>

      <div class="install-section install-qr-wrap">
        <h3>${icon('monitor', 'small')}<span>Открыть на смартфоне по QR-коду</span></h3>
        <div class="qr-box qr-box--install">
          <canvas id="install-app-qr" aria-label="QR-код для открытия приложения SaveFood"></canvas>
        </div>
        <span class="install-url-chip">${esc(url)}</span>
      </div>

      ${button('Закрыть', 'close-install', 'ghost')}
    </div>
  </div>`;
}
