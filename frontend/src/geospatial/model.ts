import type { Station } from '../services/network';

export type Coordinate = { lat: number; lon: number };
export type GeoStation = Station & { coordinate: Coordinate; approximate: boolean };
export type Transfer = { from: string; to: string; amount: number };
export type Route = { points: Coordinate[]; distanceKm: number; minutes: number; source: 'road' | 'estimate' };

// Locality centroids for the existing synthetic network; not actual swap facilities.
const demo: Record<string, Coordinate> = {
  S01: { lat: 28.6328, lon: 77.2197 }, S02: { lat: 28.6519, lon: 77.1909 },
  S03: { lat: 28.5921, lon: 77.0460 }, S04: { lat: 28.5245, lon: 77.2066 },
  S05: { lat: 28.6345, lon: 77.2766 }, S06: { lat: 28.5708, lon: 77.3260 },
  S07: { lat: 28.7382, lon: 77.0822 }, S08: { lat: 28.6733, lon: 77.2890 },
  S09: { lat: 28.5672, lon: 77.2100 }, S10: { lat: 28.6058, lon: 77.2968 },
};
export const DEFAULT_CENTER = demo.S01;
export function validCoordinate(p: unknown): p is Coordinate {
  if (!p || typeof p !== 'object') return false;
  const { lat, lon } = p as Coordinate;
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
export function locateStations(stations: (Station & Partial<Coordinate>)[]): GeoStation[] {
  return stations.flatMap<GeoStation>(s => {
    const supplied = s.lat !== undefined || s.lon !== undefined;
    if (validCoordinate(s)) return [{ ...s, coordinate: { lat: s.lat!, lon: s.lon! }, approximate: false }];
    if (!supplied && Object.hasOwn(demo, s.id)) return [{ ...s, coordinate: demo[s.id], approximate: true }];
    return [];
  });
}
const rad = (n: number) => n * Math.PI / 180;
export function haversine(a: Coordinate, b: Coordinate): number {
  if (!validCoordinate(a) || !validCoordinate(b)) throw new RangeError('Invalid coordinates');
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
export function rankStations(stations: GeoStation[], origin: Coordinate, maxKm = Infinity) {
  return stations.filter(s => s.online && s.charged > 0)
    .map(station => ({ station, distanceKm: haversine(origin, station.coordinate) }))
    .filter(r => r.distanceKm <= maxKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.station.queue - b.station.queue || a.station.id.localeCompare(b.station.id));
}
export function markerState(s: Station) {
  return !s.online ? 'offline' : s.charged <= 0 ? 'empty' : s.charged < s.demand ? 'low' : 'available';
}
export function resolveTransfers(stations: GeoStation[], transfers: Transfer[]) {
  const byId = new Map(stations.map(s => [s.id, s]));
  return transfers.flatMap((transfer, index) => {
    const from = byId.get(transfer.from), to = byId.get(transfer.to);
    return from && to && from.id !== to.id && Number.isInteger(transfer.amount) && transfer.amount > 0
      ? [{ transfer, from, to, index }] : [];
  });
}
export function estimateRoute(points: Coordinate[]): Route {
  if (points.length < 2 || !points.every(validCoordinate)) throw new RangeError('At least two valid waypoints required');
  const distanceKm = points.slice(1).reduce((sum, p, i) => sum + haversine(points[i], p), 0);
  // Assumed 25 km/h over straight-line distance; not a road or traffic prediction.
  return { points, distanceKm, minutes: distanceKm / 25 * 60, source: 'estimate' };
}
