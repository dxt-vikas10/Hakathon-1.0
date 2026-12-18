import { Fragment, useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents, Tooltip } from 'react-leaflet';
import { divIcon, latLngBounds, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DEFAULT_CENTER, markerState, resolveTransfers, type Coordinate, type GeoStation, type Route, type Transfer } from './model';
import './geospatial.css';

const colors = { available: '#087d59', low: '#a65d00', empty: '#bd3249', offline: '#526071' };
const labels = { available: 'Available', low: 'Low supply', empty: 'No charged batteries', offline: 'Offline' };
const tuple = (p: Coordinate): LatLngTuple => [p.lat, p.lon];
const originIcon = divIcon({className: 'geo-origin', html: '<span>●</span>', iconSize: [24, 24], iconAnchor: [12,12]});
function FitView({ coordinates }: { coordinates: Coordinate[] }) {
  const map = useMap();
  const key = JSON.stringify(coordinates);
  useEffect(() => {
    const points = JSON.parse(key) as Coordinate[];
    if (points.length) map.fitBounds(latLngBounds(points.map(tuple)), { padding: [32, 32], maxZoom: 14 });
  }, [map, key]);
  useEffect(() => {
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(map.getContainer());
    return () => resize.disconnect();
  }, [map]);
  return null;
}
function PickOrigin({ onPick }: { onPick?: (p: Coordinate) => void }) {
  useMapEvents({ click: e => onPick?.({ lat: e.latlng.lat, lon: e.latlng.lng }) });
  return null;
}
type Props = {
  stations: GeoStation[]; selected?: string; onSelect?: (id: string) => void;
  origin?: Coordinate; onPickOrigin?: (p: Coordinate) => void; route?: Route;
  inventoryOnly?: boolean; routingRanks?: Record<string, number>; transfers?: Transfer[]; activeTransfer?: number; onTransfer?: (index: number) => void;
};
export default function StationMap({ stations, selected, onSelect, origin, onPickOrigin, route, inventoryOnly, routingRanks, transfers = [], activeTransfer, onTransfer }: Props) {
  const links = resolveTransfers(stations, transfers);
  const bounds = useMemo(() => [...stations.map(s => s.coordinate), ...(origin ? [origin] : []), ...(route?.points ?? [])], [stations, origin, route]);
  return <div className="geo-map-frame">
    <MapContainer center={tuple(DEFAULT_CENTER)} zoom={11} scrollWheelZoom={false} className="geo-map" aria-label="Interactive station map">
      <TileLayer url={import.meta.env.VITE_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      <FitView coordinates={bounds}/><PickOrigin onPick={onPickOrigin}/>
      {stations.map(s => {
        const state = markerState(s), color = colors[state];
        const rank = routingRanks?.[s.id];
        const rankLabel = Number.isSafeInteger(rank) && rank! > 0 ? `<b class="geo-rank-badge">${rank}</b>` : "";
        const icon = divIcon({className: 'geo-station-icon', html: `<span class="${selected === s.id ? 'geo-pin-selected' : ''}" style="background:${color}">${Math.max(0, Math.floor(s.charged))}</span>${rankLabel}`, iconSize: [36,36], iconAnchor: [18,18]});
        return <Marker key={s.id} position={tuple(s.coordinate)} icon={icon} title={`${s.name}: ${labels[state]}, ${s.charged} charged${rank ? `, rank ${rank}` : ""}`} eventHandlers={{ click: () => onSelect?.(s.id) }}>
          <Popup><strong>{s.name}</strong>{rank && <><br/>Recommendation rank {rank}</>}<br/>{labels[state]} · {s.charged}/{s.capacity} charged{!inventoryOnly && <><br/>{s.queue} queued</>}{s.approximate && <><br/>Approximate demo locality</>}</Popup>
        </Marker>;
      })}
      {origin && <Marker position={tuple(origin)} icon={originIcon} title="Starting point"><Tooltip>Starting point</Tooltip></Marker>}
      {links.map(({ from, to, transfer, index }) => {
        const a = from.coordinate, b = to.coordinate;
        const delta = ((b.lon-a.lon+540)%360)-180;
        const midpoint = {lat:(a.lat+b.lat)/2, lon:a.lon+delta/2};
        const angle = Math.atan2(-(b.lat-a.lat), delta*Math.cos(a.lat*Math.PI/180))*180/Math.PI;
        const arrow = divIcon({className:'geo-transfer-arrow',html:`<span style="transform:rotate(${angle}deg)">➜</span>`,iconSize:[18,18],iconAnchor:[9,9]});
        return <Fragment key={index}>
          <Polyline positions={[tuple(a),tuple(b)]} pathOptions={{color:'#7c3aed', weight:activeTransfer===index?5:3, dashArray:'6 8'}} eventHandlers={{click:()=>onTransfer?.(index)}}><Tooltip>{from.name} → {to.name}: {transfer.amount} batteries (planned link)</Tooltip></Polyline>
          <Marker position={tuple(midpoint)} icon={arrow} interactive={false} keyboard={false}/>
        </Fragment>;
      })}
      {route && <Polyline positions={route.points.map(tuple)} pathOptions={{color:'#0879c9',weight:5,dashArray:route.source==='estimate'?'8 10':undefined}}/>}
    </MapContainer>
    <div className="geo-legend">{Object.entries(labels).map(([state,label])=><span key={state}><i style={{background:colors[state as keyof typeof colors]}}/>{label}</span>)}{routingRanks&&<span><b className="geo-rank-legend">1</b> Recommendation rank</span>}{links.length>0&&<span><i style={{background:'#7c3aed'}}/>Transfer direction</span>}{route&&<span><i style={{background:'#0879c9'}}/>{route.source==='road'?'Road route':'Straight-line estimate'}</span>}</div>
  </div>;
}
