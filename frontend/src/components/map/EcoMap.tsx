import { useEffect, type ReactNode } from 'react';
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import { useConfig } from '../../context/ConfigContext';
import { getEcoPinIcon, type EcoPinKind } from './ecoIcons';

export interface EcoMapMarker {
  key: string | number;
  lat: number;
  lng: number;
  kind: EcoPinKind;
  fresh?: boolean;
  tooltip?: string;
  popup?: ReactNode;
}

export interface EcoMapCircle {
  key: string | number;
  lat: number;
  lng: number;
  color: string;
  tooltip?: string;
}

export interface EcoMapProps {
  id: string;
  ariaLabel: string;
  className?: string;
  center?: [number, number];
  zoom?: number;
  markers?: EcoMapMarker[];
  circles?: EcoMapCircle[];
  routeLine?: [[number, number], [number, number]] | null;
}

function FitRouteBounds({ routeLine }: { routeLine: [[number, number], [number, number]] | null | undefined }) {
  const map = useMap();
  const key = routeLine ? routeLine.flat().join(',') : '';

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false, debounceMoveend: true });
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    if (!routeLine) return;
    map.fitBounds(routeLine, { padding: [30, 30], animate: false });
  }, [map, key]);

  return null;
}

export function EcoMap({
  id,
  ariaLabel,
  className = 'map-canvas',
  center,
  zoom,
  markers = [],
  circles = [],
  routeLine = null,
}: EcoMapProps) {
  const { config } = useConfig();
  const fallbackCenter = config?.map_default_center;
  if (!center && !fallbackCenter) {
    return null;
  }
  const resolvedCenter: [number, number] = center ?? [
    fallbackCenter!.lat,
    fallbackCenter!.lng,
  ];
  const resolvedZoom = zoom ?? fallbackCenter?.zoom ?? 13;

  return (
    <div id={id} className={className} aria-label={ariaLabel}>
      <MapContainer
        center={resolvedCenter}
        zoom={resolvedZoom}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        style={{ width: '100%', height: '100%' }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />

        {markers.map(m => (
          <Marker
            key={m.key}
            position={[m.lat, m.lng]}
            icon={getEcoPinIcon(m.kind, Boolean(m.fresh))}
          >
            {m.tooltip && <Tooltip>{m.tooltip}</Tooltip>}
            {m.popup && <Popup>{m.popup}</Popup>}
          </Marker>
        ))}

        {circles.map(c => (
          <CircleMarker
            key={c.key}
            center={[c.lat, c.lng]}
            pathOptions={{ color: c.color }}
          >
            {c.tooltip && <Tooltip>{c.tooltip}</Tooltip>}
          </CircleMarker>
        ))}

        {routeLine && (
          <Polyline
            positions={routeLine}
            pathOptions={{ color: '#16A34A', dashArray: '7 9', weight: 4 }}
          />
        )}

        <FitRouteBounds routeLine={routeLine} />
      </MapContainer>
    </div>
  );
}
