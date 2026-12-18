import {useEffect,useMemo,useState} from 'react';
import {Navigation, MapPin} from 'lucide-react';
import StationMap from '../geospatial/StationMap';
import {ROUTING_BASE, RouteSummary} from '../geospatial/DriverExperience';
import {estimateRoute, validCoordinate, type Coordinate, type GeoStation, type Route} from '../geospatial/model';
import {planRoute} from '../geospatial/routing';
import type {Candidate} from './client';

type Props={
    candidates:Candidate[];
    origin:Coordinate;
    target?:Candidate;
    onSelect?:(id:string)=>void;
    unavailable?:boolean;
    disabled?:boolean;
};

/** Use the ranking snapshot, never mix its amounts and coordinates with live markers. */
export function routingMapStations(candidates:Candidate[]):GeoStation[] {
    return candidates.filter(c=>validCoordinate(c.coordinate)).map(c=>({
        id:c.stationId,name:c.name,zone:'Demo locality',x:0,y:0,
        charged:c.charged,capacity:c.capacity,queue:c.queue,online:true,
        // This is an arrival-window demand estimate, not a full telemetry demand reading.
        demand:c.forecastDemandBeforeArrival??0,
        coordinate:c.coordinate,approximate:true
    }));
}

function MapView({stations,origin,target,enabled,onSelect,ranks}:{stations:GeoStation[];origin:Coordinate;
    target?:Candidate;enabled:boolean;onSelect?:Props['onSelect'];ranks:Record<string,number>}) {
    const [route,setRoute]=useState<Route>();
    const [loading,setLoading]=useState(false);
    const [error,setError]=useState('');
    useEffect(()=>{
        if(!enabled||!target) return;
        const controller=new AbortController();
        setLoading(true);
        const points=[origin,target.coordinate];
        const same=origin.lat===target.coordinate.lat&&origin.lon===target.coordinate.lon;
        const pending=same?Promise.resolve(estimateRoute(points)):planRoute(points,{baseUrl:ROUTING_BASE,signal:controller.signal});
        pending.then(r=>{if(!controller.signal.aborted)setRoute(r);})
            .catch(()=>{if(!controller.signal.aborted)setError('Route preview unavailable.');})
            .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
        return()=>controller.abort();
        // The parent intentionally remounts this scoped view whenever coordinates,
        // destination or consent change. A stale route cannot render on another target.
    },[]);
    return <>
        <StationMap stations={stations} selected={target?.stationId} onSelect={onSelect}
            origin={origin} route={enabled?route:undefined} routingRanks={ranks}/>
        {enabled&&target&&<>
            {origin.lat===target.coordinate.lat&&origin.lon===target.coordinate.lon
                ? <p className="geo-note">Same demo locality · 0 km estimate.</p>
                : <RouteSummary route={route} loading={loading}/> }
            {error&&<p role="alert" className="error">{error}</p>}
            {origin.lat===target.coordinate.lat&&origin.lon===target.coordinate.lon&&<p className="geo-note">Origin and destination share the same demo coordinate. No road request was made.</p>}
        </>}
    </>;
}

export default function RoutingMap({candidates,origin,target,onSelect,unavailable=false,disabled=false}:Props) {
    const [enabled,setEnabled]=useState(false);
    const stations=useMemo(()=>routingMapStations(candidates),[candidates]);
    const ranks=useMemo(()=>Object.fromEntries(candidates.map((c,i)=>[c.stationId,i+1])),[candidates]);
    const active=target&&validCoordinate(target.coordinate)&&stations.some(s=>s.id===target.stationId)&&!unavailable?target:undefined;
    const canPreview=!!active;
    // Origin changes are a new route; the key also separates successive targets.
    const key=JSON.stringify([origin.lat,origin.lon,active?.stationId,active?.coordinate.lat,active?.coordinate.lon,enabled&&canPreview]);
    return <section className="panel idr-map">
        <div className="idr-map-head"><div><h2><MapPin size={18}/> Recommended station map</h2>
            <p className="muted">Ranked eligible stations from the same recommendation snapshot. Pins show charged stock and rank.</p></div>
            {active&&<span className="idr-map-target">{active.name}</span>}
        </div>
        <MapView key={key} stations={stations} origin={origin} target={active} enabled={enabled&&canPreview}
            onSelect={disabled?undefined:onSelect} ranks={ranks}/>
        {!stations.length&&<p role="status" className="geo-note">No eligible destinations to plot.</p>}
        {unavailable&&<p role="status" className="idr-warning">Latest dashboard snapshot no longer confirms the destination or origin. Re-evaluate before using a route.</p>}
        <div className="idr-map-actions">
            {active?<button className="secondary" disabled={disabled} onClick={()=>setEnabled(v=>!v)}>
                <Navigation size={16}/>{enabled?'Hide road route':'Show road route'}
            </button>:<p className="geo-note">No active destination for a route preview.</p>}
            <p className="geo-note">{ROUTING_BASE?'Enabling the preview sends demo start and destination coordinates to the configured road routing service; destination changes update the preview.':'Road service disabled; the preview uses a straight-line estimate.'} No reservation, traffic, or battery-range guarantee. Road ETA is visual only; it does not change the forecast ranking.</p>
        </div>
    </section>;
}
