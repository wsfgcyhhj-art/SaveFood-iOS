import {
  CircleMarker,
  MapContainer,
  Marker,
  TileLayer,
  Tooltip,
  useMapEvents,
} from 'react-leaflet';
import { useConfig } from '../../context/ConfigContext';
import type { DropoffPoint } from '../../types';
import { FOOD_CATEGORY } from '../../types';
import { getEcoPinIcon } from './ecoIcons';

interface LocationPickerMapProps<Point extends DropoffPoint> {
  id: string;
  ariaLabel: string;
  className?: string;
  latitude: string | number;
  longitude: string | number;
  zoom?: number;
  points?: Point[];
  onPick: (lat: string, lng: string) => void;
  onPointClick?: (point: Point) => void;
}

function ClickHandler({ onPick }: { onPick: (lat: string, lng: string) => void }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat.toFixed(6), e.latlng.lng.toFixed(6));
    },
  });
  return null;
}

export function LocationPickerMap<Point extends DropoffPoint>({
  id,
  ariaLabel,
  className = 'map-canvas',
  latitude,
  longitude,
  zoom,
  points = [],
  onPick,
  onPointClick,
}: LocationPickerMapProps<Point>) {
  const { config, getFacilityLabel } = useConfig();
  const fallbackCenter = config?.map_default_center;
  if (!fallbackCenter) {
    return null;
  }
  const latNum = Number(latitude) || fallbackCenter.lat;
  const lngNum = Number(longitude) || fallbackCenter.lng;
  const resolvedZoom = zoom ?? fallbackCenter.zoom;

  return (
    <div id={id} className={className} aria-label={ariaLabel}>
      <MapContainer
        center={[latNum, lngNum]}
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

        <ClickHandler onPick={onPick} />

        {points.map(p => (
          <Marker
            key={p.id}
            position={[Number(p.latitude), Number(p.longitude)]}
            icon={getEcoPinIcon(p.type === FOOD_CATEGORY.EDIBLE ? 'POINT' : 'RECYCLING')}
            eventHandlers={{
              click: () => {
                onPointClick?.(p);
              },
            }}
          >
            <Tooltip>{`${p.name} (${getFacilityLabel(p.facility_kind)})`}</Tooltip>
          </Marker>
        ))}

        <CircleMarker
          center={[latNum, lngNum]}
          radius={10}
          pathOptions={{
            color: '#0F1F17',
            weight: 3,
            fillColor: '#16A34A',
            fillOpacity: 0.9,
          }}
        >
          <Tooltip>Выбранные координаты</Tooltip>
        </CircleMarker>
      </MapContainer>
    </div>
  );
}
