import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { IconName } from '../../types';
import { haptic } from '../../utils/format';
import { Icon } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'compact';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: ReactNode;
  variant?: ButtonVariant;
  icon?: IconName;
  iconSize?: 'small' | 'large' | 'spinner' | '';
  loading?: boolean;
  style?: CSSProperties;
}

export function Button({
  children,
  variant = 'primary',
  icon,
  iconSize = '',
  loading = false,
  disabled,
  type = 'button',
  className = '',
  onClick,
  ...rest
}: ButtonProps) {
  const variantClass = variant === 'primary' ? '' : variant;
  const classes = ['button', variantClass, className].filter(Boolean).join(' ');
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      className={classes}
      data-component={`Button/${variant}`}
      disabled={isDisabled}
      aria-disabled={isDisabled || undefined}
      onClick={e => {
        if (!isDisabled) haptic(10);
        onClick?.(e);
      }}
      {...rest}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      <span>{children}</span>
    </button>
  );
}
