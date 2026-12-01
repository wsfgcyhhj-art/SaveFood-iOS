import type { ReactNode } from 'react';
import { useRouter } from '../../context/RouterContext';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icon';

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  backRoute?: string | null;
  right?: ReactNode;
}

export function ScreenHeader({ title, subtitle = '', backRoute = 'home', right }: ScreenHeaderProps) {
  const { go } = useRouter();
  return (
    <header className="screen-header">
      {backRoute && (
        <button
          type="button"
          className="icon-button"
          onClick={() => go(backRoute)}
          aria-label="Назад"
        >
          <Icon name="arrow-left" />
        </button>
      )}
      <div className="column gap4 header-title">
        <BrandLogo />
        <h2>{title}</h2>
        {subtitle && <p className="caption muted">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}
