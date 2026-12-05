import { useEffect, useRef, useState } from 'react';
import { authApi } from '../../api/auth.api';
import { isCapacitorNative } from '../../context/InstallContext';
import { Button } from './Button';

interface GoogleIdentity {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(element: HTMLElement, options: {
    type: 'standard';
    size: 'large';
    text: 'signin_with';
    locale: 'ru';
    width: number;
  }): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } };
  }
}

let scriptLoad: Promise<GoogleIdentity> | undefined;

function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google?.accounts.id) return Promise.resolve(window.google.accounts.id);
  scriptLoad ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client?hl=ru';
    script.async = true;
    script.onload = () => {
      if (window.google?.accounts.id) resolve(window.google.accounts.id);
      else reject(new Error('Google Identity Services не загрузился.'));
    };
    script.onerror = () => reject(new Error('Google Identity Services не загрузился.'));
    document.head.appendChild(script);
  });
  return scriptLoad;
}

export function GoogleSignInButton({ disabled, onCredential }: {
  disabled: boolean;
  onCredential: (credential: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const latest = useRef({ disabled, onCredential });
  latest.current = { disabled, onCredential };
  const [status, setStatus] = useState<'loading' | 'ready' | 'disabled' | 'error' | 'native'>('loading');

  useEffect(() => {
    if (isCapacitorNative()) {
      setStatus('native');
      return;
    }

    let active = true;
    void (async () => {
      try {
        const config = await authApi.config();
        if (!active) return;
        if (!config.google_auth_enabled || !config.google_client_id) {
          setStatus('disabled');
          return;
        }
        const google = await loadGoogleIdentity();
        if (!active || !button.current || !container.current) return;
        google.initialize({
          client_id: config.google_client_id,
          callback: ({ credential }) => {
            if (active && !latest.current.disabled) latest.current.onCredential(credential);
          },
        });
        google.renderButton(button.current, {
          type: 'standard',
          size: 'large',
          text: 'signin_with',
          locale: 'ru',
          width: Math.min(400, container.current.clientWidth),
        });
        setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <div className="column gap4 google-button" ref={container}>
      <div ref={button} hidden={disabled || status !== 'ready'} />
      {(disabled || status !== 'ready') && (
        <Button type="button" variant="secondary" disabled>Войти через Google</Button>
      )}
      {status === 'disabled' && <p className="caption muted">Вход через Google пока недоступен.</p>}
      {status === 'error' && <p className="caption muted">Не удалось загрузить вход через Google.</p>}
      {status === 'native' && <p className="caption muted">Вход через Google доступен в браузере.</p>}
    </div>
  );
}
