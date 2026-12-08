import { useState, type FormEvent } from 'react';
import { authApi } from '../api/auth.api';
import { ApiError } from '../api/client';
import { Button } from '../components/ui/Button';
import { GoogleSignInButton } from '../components/ui/GoogleSignInButton';
import { ConsentCheckbox } from '../components/ui/LegalConsent';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { isDemoModeRequested } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { AuthMode, UserRole } from '../types';
import { AUTH_MODE } from '../types';

export function LoginPage() {
  const { config } = useConfig();
  const { loginWithPassword, loginWithGoogle, registerAccount, loginWithDemo } = useAuth();
  const { showMessage, showError } = useToast();

  const [mode, setMode] = useState<AuthMode>(AUTH_MODE.LOGIN);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'donor' | 'volunteer'>('donor');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [pendingGoogle, setPendingGoogle] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const isRegistering = mode === AUTH_MODE.REGISTER;
  const isVerifying = mode === AUTH_MODE.VERIFY;
  const demoRoles = isDemoModeRequested() && config?.demo_enabled ? config.demo_roles : [];

  const selectMode = (next: AuthMode) => {
    setMode(next);
    setTermsAccepted(false);
    setPendingGoogle('');
  };

  const handleGoogle = async (credential: string) => {
    if (busy || (isRegistering && !termsAccepted)) return;
    setBusy(true);
    try {
      await loginWithGoogle({ credential, role, terms_accepted: isRegistering && termsAccepted });
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 &&
          err.body && typeof err.body === 'object' && 'code' in err.body && err.body.code === 'terms_required') {
        selectMode(AUTH_MODE.REGISTER);
        setPendingGoogle(credential);
      } else {
        showError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || (isRegistering && !termsAccepted)) return;
    if (pendingGoogle) {
      await handleGoogle(pendingGoogle);
      return;
    }
    setBusy(true);
    try {
      if (mode === AUTH_MODE.REGISTER) {
        const res = await registerAccount({
          full_name: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          role,
          terms_accepted: termsAccepted,
        });
        if (!res.verified) {
          setMode(AUTH_MODE.VERIFY);
          showMessage('Введите код подтверждения из письма.');
        }
      } else if (mode === AUTH_MODE.VERIFY) {
        await authApi.verifyEmail({ email: email.trim(), code: code.trim() });
        setMode(AUTH_MODE.LOGIN);
        setPassword('');
        showMessage('Email подтверждён. Войдите с паролем.');
      } else {
        await loginWithPassword({ email: email.trim(), password });
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoLogin = async (demoRole: UserRole) => {
    setBusy(true);
    try {
      await loginWithDemo(demoRole);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const headerTitle =
    mode === AUTH_MODE.REGISTER
      ? 'Регистрация'
      : mode === AUTH_MODE.VERIFY
        ? 'Подтверждение'
        : 'Вход';

  return (
    <div className="shell">
      <article className="screen" data-screen="auth" aria-busy={busy}>
        <ScreenHeader title={headerTitle} />

        <div className="scroll content narrow screen-enter">
          <div className="card auth-card">
          <div className="tabs">
            <button
              type="button"
              className={`tab ${mode === AUTH_MODE.LOGIN ? 'active' : ''}`}
              disabled={busy}
              onClick={() => selectMode(AUTH_MODE.LOGIN)}
            >
              Вход
            </button>
            <button
              type="button"
              className={`tab ${mode === AUTH_MODE.REGISTER ? 'active' : ''}`}
              disabled={busy}
              onClick={() => selectMode(AUTH_MODE.REGISTER)}
            >
              Регистрация
            </button>
          </div>

          <form
            id="auth-form"
            className="column"
            onSubmit={e => {
              void handleSubmit(e);
            }}
          >
            {isRegistering && (
              <div className="role-picker" role="radiogroup" aria-label="Выберите роль">
                <button
                  type="button"
                  role="radio"
                  aria-checked={role === 'donor'}
                  className={`role-option ${role === 'donor' ? 'active' : ''}`}
                  data-testid="register-role-donor"
                  disabled={busy}
                  onClick={() => setRole('donor')}
                >
                  <Icon name="gift" size="small" />
                  <span>Хочу отдавать еду</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={role === 'volunteer'}
                  className={`role-option ${role === 'volunteer' ? 'active' : ''}`}
                  data-testid="register-role-volunteer"
                  disabled={busy}
                  onClick={() => setRole('volunteer')}
                >
                  <Icon name="route" size="small" />
                  <span>Хочу помогать как волонтёр</span>
                </button>
              </div>
            )}

            {pendingGoogle ? (
              <p className="caption muted">Выберите роль и примите условия, чтобы создать аккаунт через Google.</p>
            ) : (
              <>
                {isRegistering && (
                  <>
                    <label className="field" data-component="Field/text">
                      <span>Имя</span>
                      <input
                        className="input"
                        name="full_name"
                        type="text"
                        autoComplete="name"
                        placeholder="Айбек Алиев"
                        value={fullName}
                        onChange={e => setFullName(e.target.value)}
                        required
                      />
                    </label>

                    <label className="field" data-component="Field/tel">
                      <span>Телефон</span>
                      <input
                        className="input"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="+996 XXX XXX XXX"
                        value={phone}
                        onChange={e => setPhone(e.target.value)}
                        required
                      />
                    </label>
                  </>
                )}
                <label className="field" data-component="Field/email">
                  <span>Email</span>
                  <input
                    className="input"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    required
                  />
                </label>

                {mode === AUTH_MODE.VERIFY ? (
                  <label className="field" data-component="Field/text">
                    <span>Код из письма</span>
                    <input
                      className="input"
                      name="code"
                      type="text"
                      inputMode="numeric"
                      value={code}
                      onChange={e => setCode(e.target.value)}
                      required
                    />
                  </label>
                ) : (
                  <label className="field" data-component="Field/password">
                    <span>Пароль</span>
                    <input
                      className="input"
                      name="password"
                      type="password"
                      autoComplete={mode === AUTH_MODE.REGISTER ? 'new-password' : 'current-password'}
                      minLength={mode === AUTH_MODE.REGISTER ? 8 : undefined}
                      placeholder={mode === AUTH_MODE.REGISTER ? 'Минимум 8 символов' : ''}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                    />
                  </label>
                )}
              </>
            )}

            {isRegistering && (
              <ConsentCheckbox checked={termsAccepted} onChange={setTermsAccepted} disabled={busy}>
                Я согласен с
              </ConsentCheckbox>
            )}

            <Button type="submit" disabled={busy || (isRegistering && !termsAccepted)}>
              {mode === AUTH_MODE.REGISTER
                ? pendingGoogle ? 'Создать аккаунт через Google' : 'Создать аккаунт'
                : mode === AUTH_MODE.VERIFY
                  ? 'Подтвердить email'
                  : 'Войти'}
            </Button>
          </form>

          {!isVerifying && !pendingGoogle && (
            <GoogleSignInButton
              disabled={busy || (isRegistering && !termsAccepted)}
              onCredential={credential => { void handleGoogle(credential); }}
            />
          )}
          </div>

          {demoRoles.length > 0 && (
            <>
              <div className="demo-label">
                <span>Быстрый вход (Тест-роли)</span>
              </div>
              {demoRoles.map(item => (
                <button
                  key={item.role}
                  type="button"
                  className="role"
                  disabled={busy}
                  onClick={() => {
                    void handleDemoLogin(item.role);
                  }}
                >
                  <div className="icon-box">
                    <Icon name={item.icon} />
                  </div>
                  <div className="column gap4 fill">
                    <strong>{item.label}</strong>
                  </div>
                  <Icon name="chevron-right" />
                </button>
              ))}
            </>
          )}
        </div>
      </article>
    </div>
  );
}
