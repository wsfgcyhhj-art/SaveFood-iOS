import { useState, type FormEvent } from 'react';
import { authApi } from '../api/auth.api';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useToast } from '../context/ToastContext';
import type { AuthMode, UserRole } from '../types';
import { AUTH_MODE } from '../types';

export function LoginPage() {
  const { config } = useConfig();
  const { loginWithPassword, loginWithDemo } = useAuth();
  const { showMessage, showError } = useToast();

  const [mode, setMode] = useState<AuthMode>(AUTH_MODE.LOGIN);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const demoRoles = config?.demo_enabled ? config.demo_roles : [];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === AUTH_MODE.REGISTER) {
        await authApi.register({ full_name: fullName, email, password, password2 });
        setMode(AUTH_MODE.VERIFY);
        showMessage('Введите код из письма. В локальном demo он выводится в лог Celery.');
      } else if (mode === AUTH_MODE.VERIFY) {
        await authApi.verifyEmail({ email, code });
        setMode(AUTH_MODE.LOGIN);
        setPassword('');
        showMessage('Email подтверждён. Войдите с паролем.');
      } else {
        await loginWithPassword({ email, password });
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoLogin = async (role: UserRole) => {
    setBusy(true);
    try {
      await loginWithDemo(role);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shell">
      <article className="screen" data-screen="auth" aria-busy={busy}>
        <ScreenHeader
          title="Рады, что вы с нами"
          subtitle="Одно спасение начинается с вас"
        />

        <div className="scroll content narrow screen-enter">
          <div className="tabs">
            <button
              type="button"
              className={`tab ${mode === AUTH_MODE.LOGIN ? 'active' : ''}`}
              disabled={busy}
              onClick={() => setMode(AUTH_MODE.LOGIN)}
            >
              Вход
            </button>
            <button
              type="button"
              className={`tab ${mode === AUTH_MODE.REGISTER ? 'active' : ''}`}
              disabled={busy}
              onClick={() => setMode(AUTH_MODE.REGISTER)}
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
            {mode === AUTH_MODE.REGISTER && (
              <label className="field" data-component="Field/text">
                <span>Имя и фамилия</span>
                <input
                  className="input"
                  name="full_name"
                  type="text"
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  required
                />
              </label>
            )}

            <label className="field" data-component="Field/email">
              <span>Email</span>
              <input
                className="input"
                name="email"
                type="email"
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
                  minLength={6}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                />
              </label>
            )}

            {mode === AUTH_MODE.REGISTER && (
              <label className="field" data-component="Field/password">
                <span>Повторите пароль</span>
                <input
                  className="input"
                  name="password2"
                  type="password"
                  minLength={6}
                  value={password2}
                  onChange={e => setPassword2(e.target.value)}
                  required
                />
              </label>
            )}

            <Button type="submit" disabled={busy}>
              {mode === AUTH_MODE.REGISTER
                ? 'Зарегистрироваться'
                : mode === AUTH_MODE.VERIFY
                  ? 'Подтвердить email'
                  : 'Войти'}
            </Button>
          </form>

          {mode === AUTH_MODE.LOGIN && (
            <Button
              variant="ghost"
              icon="mail"
              disabled={busy}
              onClick={() => setMode(AUTH_MODE.VERIFY)}
            >
              Ввести код подтверждения email
            </Button>
          )}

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
              <p className="test-banner">
                Общая тестовая среда для питча. Партнёры и пункты приёма демонстрационные.
              </p>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
