import L from 'leaflet';

export type EcoPinKind = 'EDIBLE' | 'RECYCLING' | 'POINT';

const iconMemo = new Map<string, L.DivIcon>();

export function getEcoPinIcon(kind: EcoPinKind = 'EDIBLE', fresh = false): L.DivIcon {
  const key = `${kind}:${fresh ? '1' : '0'}`;
  const existing = iconMemo.get(key);
  if (existing) return existing;

  const symbol = kind === 'POINT' ? '⌂' : kind === 'RECYCLING' ? '♻' : '♥';
  const divIcon = L.divIcon({
    className: 'eco-marker',
    html: `<span class="eco-pin ${kind} ${fresh ? 'pulse' : ''}">${symbol}</span>`,
    iconSize: [36, 42],
    iconAnchor: [18, 42],
  });
  iconMemo.set(key, divIcon);
  return divIcon;
}
