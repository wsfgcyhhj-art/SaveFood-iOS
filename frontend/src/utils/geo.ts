import type { DropoffPoint, DropoffPointWithDistance, FoodRequest } from '../types';

interface Coordinates {
  latitude: string | number;
  longitude: string | number;
}

const toRad = (value: string | number): number => (Number(value) * Math.PI) / 180;

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(Number(b.latitude) - Number(a.latitude));
  const dLng = toRad(Number(b.longitude) - Number(a.longitude));
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return Math.round(distanceKm({ latitude: lat1, longitude: lng1 }, { latitude: lat2, longitude: lng2 }) * 1000);
}

export function findNearestPoints(
  food: Pick<FoodRequest, 'latitude' | 'longitude' | 'final_category'>,
  points: DropoffPoint[],
  excludeFarmer = false,
): DropoffPointWithDistance[] {
  return points
    .filter(p => p.is_active && p.type === food.final_category && (!excludeFarmer || !p.is_farmer_point))
    .map(p => ({ ...p, distance: distanceKm(food, p) }))
    .sort((a, b) => a.distance - b.distance);
}

export function twoGisRouteUrl(from: Coordinates, to: Coordinates): string {
  return `https://2gis.kg/bishkek/directions/points/${from.longitude},${from.latitude}|${to.longitude},${to.latitude}`;
}

export function twoGisPointUrl(point: Coordinates): string {
  return `https://2gis.kg/bishkek/geo/${point.longitude},${point.latitude}`;
}

export function osmDirectionsUrl(from: Coordinates, to: Coordinates): string {
  return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${from.latitude}%2C${from.longitude}%3B${to.latitude}%2C${to.longitude}`;
}

export function osmPointUrl(point: Coordinates): string {
  return `https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=16/${point.latitude}/${point.longitude}`;
}
