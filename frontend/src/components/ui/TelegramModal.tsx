import { useState } from 'react';
import { rewardsApi } from '../../api/rewards.api';
import { useToast } from '../../context/ToastContext';
import type { TelegramLinkState } from '../../types';
import { Button } from './Button';
import { SafetyNote } from './EmptyState';
import { Modal } from './Modal';

export interface TelegramSectionProps {
  telegram: TelegramLinkState | null;
  onChange: (next: TelegramLinkState) => void;
}

export function TelegramSection({ telegram, onChange }: TelegramSectionProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showMessage, showError } = useToast();

  const handleOpen = async () => {
    setBusy(true);
    try {
      const next = telegram?.connected
        ? await rewardsApi.getTelegramLink()
        : await rewardsApi.createTelegramLink();
      onChange(next);
      setOpen(true);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleNewLink = async () => {
    setBusy(true);
    try {
      const next = await rewardsApi.createTelegramLink();
      onChange(next);
      showMessage('Готово. Данные обновлены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      const next = await rewardsApi.getTelegramLink();
      onChange(next);
      showMessage('Готово. Данные обновлены.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    try {
      await rewardsApi.unlinkTelegram();
      const next = await rewardsApi.getTelegramLink();
      onChange(next);
      showMessage('Telegram отключён.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        icon="mail"
        disabled={busy}
        onClick={() => {
          void handleOpen();
        }}
      >
        {telegram?.connected ? 'Telegram подключён · Настройки' : 'Подключить Telegram-уведомления'}
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        ariaLabel="Telegram-уведомления"
        showCloseButton={false}
      >
        <h2>Telegram-уведомления</h2>
        <p>
          {telegram?.connected
            ? 'Чат подключён ✓'
            : 'Откройте бота и нажмите Start. Ссылка одноразовая, действует 15 минут.'}
        </p>

        {telegram?.url ? (
          <a className="button" href={telegram.url} target="_blank" rel="noopener noreferrer">
            Открыть Telegram ↗
          </a>
        ) : (
          !telegram?.bot_configured && (
            <SafetyNote text="Бот пока не настроен. Уведомления сохраняются в журнале ниже." />
          )
        )}

        {!telegram?.connected ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              void handleNewLink();
            }}
          >
            Создать новую ссылку
          </Button>
        ) : (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              void handleUnlink();
            }}
          >
            Отключить Telegram
          </Button>
        )}

        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            void handleRefresh();
          }}
        >
          Проверить подключение
        </Button>

        <h3>Журнал уведомлений</h3>
        <div className="notification-list">
          {telegram && telegram.notifications.length > 0 ? (
            telegram.notifications.map((n, i) => (
              <div key={`${n.created_at}-${i}`} className="card">
                <p>{n.text}</p>
                <small>
                  {n.status} · {new Date(n.created_at).toLocaleString('ru')}
                </small>
              </div>
            ))
          ) : (
            <p>Уведомлений пока нет.</p>
          )}
        </div>

        <Button variant="ghost" onClick={() => setOpen(false)}>
          Закрыть
        </Button>
      </Modal>
    </>
  );
}
