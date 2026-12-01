import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  panelClassName?: string;
  testId?: string;
  showCloseButton?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  ariaLabel,
  panelClassName = '',
  testId,
  showCloseButton = true,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const firstFocusable = panel?.querySelector<HTMLElement>(
      'button:not(:disabled), input, a[href], select, textarea',
    );
    firstFocusable?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panel) {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>('button:not(:disabled), input, a[href], select, textarea'),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid={testId}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} className={['modal-panel', panelClassName].filter(Boolean).join(' ')}>
        {showCloseButton && (
          <button type="button" className="close" onClick={onClose} aria-label="Закрыть">
            <Icon name="x" />
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
