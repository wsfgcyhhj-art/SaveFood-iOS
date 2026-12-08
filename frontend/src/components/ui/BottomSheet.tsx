import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface BottomSheetProps {
  children: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
}

export function BottomSheet({
  children,
  onClose,
  closeLabel = 'Закрыть',
  className = '',
}: BottomSheetProps) {
  return (
    <div className={['card bottom-sheet', className].filter(Boolean).join(' ')}>
      <span className="bottom-sheet-handle" aria-hidden="true" />
      {onClose && (
        <button
          type="button"
          className="icon-button bottom-sheet-close"
          onClick={onClose}
          aria-label={closeLabel}
        >
          <Icon name="x" size="small" />
        </button>
      )}
      {children}
    </div>
  );
}
