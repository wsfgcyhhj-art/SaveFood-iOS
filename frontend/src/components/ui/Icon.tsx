import { useEffect, useState } from 'react';
import type { IconName } from '../../types';

const iconCache = new Map<IconName, string>();
const inflight = new Map<IconName, Promise<string>>();

function loadIconSvg(name: IconName): Promise<string> {
  const cached = iconCache.get(name);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = inflight.get(name);
  if (existing) return existing;

  const promise = fetch(`/assets/icons/${name}.svg`)
    .then(res => (res.ok ? res.text() : ''))
    .then(svg => {
      iconCache.set(name, svg);
      inflight.delete(name);
      return svg;
    })
    .catch(() => {
      inflight.delete(name);
      return '';
    });

  inflight.set(name, promise);
  return promise;
}

export interface IconProps {
  name: IconName;
  size?: 'small' | 'large' | 'spinner' | '';
  className?: string;
}

export function Icon({ name, size = '', className = '' }: IconProps) {
  const [svg, setSvg] = useState<string>(() => iconCache.get(name) ?? '');

  useEffect(() => {
    let mounted = true;
    const cached = iconCache.get(name);
    if (cached !== undefined) {
      setSvg(cached);
      return () => {
        mounted = false;
      };
    }
    void loadIconSvg(name).then(text => {
      if (mounted) setSvg(text);
    });
    return () => {
      mounted = false;
    };
  }, [name]);

  const cls = ['icon', size, className].filter(Boolean).join(' ');
  return (
    <span
      className={cls}
      data-icon={name}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
