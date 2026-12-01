import { useConfig } from '../../context/ConfigContext';

export interface BrandLogoProps {
  variant?: 'default' | 'light';
}

export function BrandLogo({ variant = 'default' }: BrandLogoProps) {
  const { config } = useConfig();
  return (
    <span
      className={`brand-logo${variant === 'light' ? ' brand-logo--light' : ''}`}
      data-component="BrandLogo"
    >
      <img className="brand-mark" src="/favicon.svg" width={36} height={36} alt="" aria-hidden="true" />
      <span>{config?.app_name ?? 'SaveFood'}</span>
    </span>
  );
}
