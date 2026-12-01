import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface EmptyStateProps {
  message: string;
  action?: ReactNode;
}

export function EmptyState({ message, action }: EmptyStateProps) {
  return (
    <div className="card empty">
      <p>{message}</p>
      {action}
    </div>
  );
}

export function SafetyNote({ text }: { text: string }) {
  return (
    <div className="note">
      <Icon name="shield-check" size="small" />
      <span>{text}</span>
    </div>
  );
}
