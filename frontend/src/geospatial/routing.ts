import { estimateRoute, validCoordinate, type Coordinate, type Route } from './model.ts';

type Options = { baseUrl: string; signal?: AbortSignal; fetcher?: typeof fetch };
/** OSRM-compatible route service. No live traffic is assumed. */
export async function planRoute(points: Coordinate[], { baseUrl, signal, fetcher = fetch }: Options): Promise<Route> {
  const fallback = estimateRoute(points);
  if (signal?.aborted) throw signal.reason;
  if (!baseUrl) return fallback;
  const timeout = AbortSignal.timeout(10_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const path = points.map(p => `${p.lon},${p.lat}`).join(';');
    const response = await fetcher(`${baseUrl.replace(/\/+$/, '')}/route/v1/driving/${path}?overview=full&geometries=geojson&steps=false`, { signal: requestSignal });
    if (!response.ok) throw Error('Routing service unavailable');
    const body = await response.json();
    const route = body.routes?.[0];
    if (body.code !== 'Ok' || !route || !Number.isFinite(route.distance) || route.distance < 0 ||
        !Number.isFinite(route.duration) || route.duration < 0 || !Array.isArray(route.geometry?.coordinates)) throw Error('Invalid route');
    const geometry: Coordinate[] = route.geometry.coordinates.map((p: unknown) =>
      Array.isArray(p) ? { lon: p[0], lat: p[1] } : { lat: NaN, lon: NaN });
    if (geometry.length < 2 || !geometry.every(validCoordinate)) throw Error('Invalid geometry');
    if (signal?.aborted) throw signal.reason;
    return { points: geometry, distanceKm: route.distance / 1000, minutes: route.duration / 60, source: 'road' };
  } catch (error) {
    if (signal?.aborted) throw error;
    return fallback;
  }
}
