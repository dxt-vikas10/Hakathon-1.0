import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Navigation, MapPin } from 'lucide-react';
import type { Station } from '../services/network';
import { locateStations, rankStations, DEFAULT_CENTER, type Coordinate, type Route } from './model';
import { planRoute } from './routing';
import StationMap from './StationMap';

export const ROUTING_BASE = import.meta.env.VITE_ROUTING_BASE_URL ?? 'https://router.project-osrm.org';
export function useRouteRequest() {
  const controller = useRef<AbortController | null>(null);
  const [route, setRoute] = useState<Route>();
  const [loading, setLoading] = useState(false);
  function clear() {
    controller.current?.abort(); controller.current = null;
    setRoute(undefined); setLoading(false);
  }
  useEffect(() => () => controller.current?.abort(), []);
  async function request(points: Coordinate[]) {
    controller.current?.abort();
    const current = new AbortController(); controller.current = current;
    setRoute(undefined); setLoading(true);
    try {
      const result = await planRoute(points, {baseUrl: ROUTING_BASE, signal: current.signal});
      if (!current.signal.aborted) setRoute(result);
    } catch {
      // User cancellation or stale selection: do not overwrite newer state.
    } finally {
      if (!current.signal.aborted) setLoading(false);
    }
  }
  return { route, loading, clear, request };
}
export function RouteSummary({ route, loading }: { route?: Route; loading: boolean }) {
  if (loading) return <p role="status" className="geo-message">Calculating route…</p>;
  if (!route) return null;
  return <div className="geo-route-summary" role="status">
    <div><strong>{route.distanceKm.toFixed(1)} km</strong><small>{route.source === 'road' ? 'Road distance' : 'Straight-line distance'}</small></div>
    <div><strong>{Math.ceil(route.minutes)} min</strong><small>{route.source === 'road' ? 'Estimated time, no live traffic' : 'Rough estimate at 25 km/h'}</small></div>
    {route.source === 'estimate' && <p>Road routing unavailable or disabled. This is not a navigable route or a battery-range guarantee.</p>}
  </div>;
}
export default function DriverExperience({ stations, initialOrigin }: { stations: Station[]; initialOrigin?: string }) {
  const mapped = useMemo(() => locateStations(stations), [stations]);
  const [originId, setOriginId] = useState(initialOrigin ?? '');
  const [custom, setCustom] = useState<Coordinate>(DEFAULT_CENTER);
  const [range, setRange] = useState(20);
  const [selected, setSelected] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [locationPending, setLocationPending] = useState(false);
  const locationToken = useRef(0);
  useEffect(() => () => { locationToken.current++; }, []);
  const { route, loading, clear, request } = useRouteRequest();
  const origin = mapped.find(s => s.id === originId)?.coordinate ?? custom;
  const candidates = rankStations(mapped, origin, range);
  const target = candidates.find(r => r.station.id === selected)?.station;
  const targetKey = target ? `${target.id}:${target.coordinate.lat},${target.coordinate.lon}` : '';
  const originKey = `${origin.lat},${origin.lon}`;
  // Remove stale routes if inventory or coordinates make the selection invalid.
  useEffect(() => { clear(); }, [targetKey, originKey]);
  function cancelLocation() { locationToken.current++; setLocationPending(false); }
  function pick(p: Coordinate) { cancelLocation(); setOriginId(''); setCustom(p); setSelected(''); clear(); setLocationMessage('Map starting point selected.'); }
  function locate() {
    if (!navigator.geolocation) { setLocationMessage('Location is not supported. Choose a station or tap the map.'); return; }
    const token = ++locationToken.current;
    setLocationPending(true); setLocationMessage('');
    navigator.geolocation.getCurrentPosition(p => {
      if (token !== locationToken.current) return;
      pick({lat:p.coords.latitude,lon:p.coords.longitude}); setLocationMessage('Device location selected.');
    }, () => {
      if (token !== locationToken.current) return;
      setLocationPending(false); setLocationMessage('Location unavailable. Choose a station or tap the map.');
    }, {timeout: 10000, maximumAge: 30000});
  }
  function choose(id: string) { setSelected(id); clear(); }
  return <section className="geo-driver">
    <div className="geo-driver-layout">
      <div className="geo-card">
        <h2>Find a charged battery</h2>
        <p>Choose a starting station, tap the map or use your device location.</p>
        <label className="geo-field">Starting location<select value={originId} onChange={e=>{cancelLocation();setOriginId(e.target.value);setSelected('');clear();setLocationMessage('');}}>
          <option value="">Map / device point</option>{mapped.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
        <button className="secondary geo-wide" onClick={locate} disabled={locationPending}><LocateFixed size={16}/>{locationPending?'Locating…':'Use my location'}</button>
        {locationMessage&&<p role="status">{locationMessage}</p>}
        <label className="geo-field">Search radius (straight-line): {range} km<input type="range" min="1" max="60" value={range} onChange={e=>{setRange(Number(e.target.value));setSelected('');clear();}}/></label>
        <h3>Nearest available stations</h3>
        <p>{candidates.length} found · sorted by straight-line distance</p>
        <div className="geo-station-list">{candidates.map(({station:s,distanceKm})=><button key={s.id} className={'geo-station-row '+(selected===s.id?'geo-selected':'')} aria-pressed={selected===s.id} onClick={()=>choose(s.id)}><MapPin size={18}/><span><strong>{s.name}</strong><small>{s.charged} charged · {s.queue} queued</small></span><b>{distanceKm.toFixed(1)} km</b></button>)}</div>
        {!candidates.length&&<p role="status">No online stations with charged batteries in this radius. Try a larger radius or another starting point.</p>}
      </div>
      <div className="geo-card">
        <h2>Station map</h2>
        <p>Tap an available pin to select a station. Tap the map to change the origin.</p>
        <StationMap stations={mapped} selected={target?.id} onSelect={id=>{if(candidates.some(c=>c.station.id===id))choose(id)}} origin={origin} onPickOrigin={pick} route={target?route:undefined}/>
        <p className="geo-note">{mapped.some(s=>s.approximate)?'Demo pins are approximate locality centers, not verified swap facilities. ':''}{stations.length-mapped.length>0?`${stations.length-mapped.length} station(s) lack valid geographic coordinates. `:''}Availability may change before arrival.</p>
        <h3>{target?target.name:'Choose a destination'}</h3>
        <button className="primary geo-wide" disabled={!target||loading} onClick={()=>target&&void request([origin,target.coordinate])}><Navigation size={16}/>{loading?'Calculating…':'Plan route'}</button>
        <p className="geo-note">{ROUTING_BASE?'Planning sends the starting and destination coordinates to the configured road routing service.':'Road routing is disabled; only estimated distance/time is available.'}</p>
        <RouteSummary route={target?route:undefined} loading={loading}/>
      </div>
    </div>
  </section>;
}
