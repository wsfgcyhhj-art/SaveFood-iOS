import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getErrorMessage } from '../utils/format';

interface ToastContextValue {
  message: string;
  error: string;
  showMessage: (msg: string) => void;
  showError: (err: unknown) => void;
  clearToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const clearToast = useCallback(() => {
    clearTimer();
    setMessage('');
    setError('');
  }, []);

  const showMessage = useCallback((msg: string) => {
    clearTimer();
    setError('');
    setMessage(msg);
    const live = document.getElementById('live');
    if (live) live.textContent = msg;
    timerRef.current = window.setTimeout(() => {
      setMessage('');
      timerRef.current = null;
    }, 5000);
  }, []);

  const showError = useCallback((err: unknown) => {
    clearTimer();
    const text = getErrorMessage(err);
    setMessage('');
    setError(text);
    const live = document.getElementById('live');
    if (live) live.textContent = text;
  }, []);

  useEffect(() => () => clearTimer(), []);

  return (
    <ToastContext.Provider value={{ message, error, showMessage, showError, clearToast }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
