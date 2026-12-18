import { getMLForecast } from '../mlClient.js';
import { validateForecast } from '../digitalTwin/liveSimulation.js';
import { checkStation, decideReroute, HORIZON, isCoordinate, POLICY, rankCandidates, WEIGHTS } from './engine.js';

export const ROUTING_PATHS = ['/routing/recommendations','/routing/alternatives','/routing/reroute'];
function requireInput(condition,message) { if (!condition) throw new Error(message); }
export function validateRoutingRequest(body, reroute, now) {
  requireInput(body && typeof body==='object' && !Array.isArray(body),'Request body must be an object');
  const {origin,radiusKm=20,maxQueueMinutes=30,journey}=body;
  requireInput(isCoordinate(origin),'Origin must contain valid latitude and longitude');
  requireInput(Number.isFinite(radiusKm) && radiusKm>=1 && radiusKm<=40,'Radius must be between 1 and 40 km');
  requireInput(Number.isInteger(maxQueueMinutes) && maxQueueMinutes>=0 && maxQueueMinutes<=60,'Queue limit must be between 0 and 60 minutes');
  if (reroute) {
    requireInput(journey && typeof journey.stationId==='string' && /^S\d{2}$/.test(journey.stationId),'Invalid current station');
    requireInput(Number.isInteger(journey.rerouteCount) && journey.rerouteCount>=0 && journey.rerouteCount<=POLICY.maxReroutes,'Invalid reroute count');
    requireInput(journey.lastRerouteAt===null || Number.isSafeInteger(journey.lastRerouteAt) &&
      journey.lastRerouteAt>=0 && journey.lastRerouteAt<=now,'Invalid last reroute time');
    requireInput((journey.rerouteCount===0)===(journey.lastRerouteAt===null),'Inconsistent reroute history');
  }
  return {origin:{lat:origin.lat,lon:origin.lon},radiusKm,maxQueueMinutes,journey};
}
export function createRoutingApi({getStations,forecastProvider=getMLForecast,now=Date.now}) {
  return async (method,path,body={})=>{
    if (!ROUTING_PATHS.includes(path)) return {status:404,data:{error:'Routing route not found'}};
    if (method!=='POST') return {status:405,allow:'POST',data:{error:'Method not allowed'}};
    const reroute=path==='/routing/reroute', timestamp=now();
    let input;
    try { input=validateRoutingRequest(body,reroute,timestamp); }
    catch(error) { return {status:400,data:{error:error.message}}; }
    const stations=getStations();
    if (reroute && !stations.some(s=>s.id===input.journey.stationId))
      return {status:400,data:{error:'Unknown current station'}};
    const checked=stations.map(s=>checkStation(s,input.origin,input.radiusKm,input.maxQueueMinutes));
    const eligible=checked.filter(s=>s.station), excluded=checked.filter(s=>!s.station);
    const forecasts=new Map();
    // Bounded parallel batches; failure or malformed forecasts are visible, not treated as zero demand.
    for(let i=0;i<eligible.length;i+=5) {
      await Promise.all(eligible.slice(i,i+5).map(async c=>{
        try {
          const result=await forecastProvider(c.station.id,HORIZON);
          if (result?.status===200 && result.data?.data_source==='synthetic') {
            validateForecast(result.data,c.station.id,HORIZON);
            forecasts.set(c.station.id,result.data);
          }
        } catch { /* conservative unavailable cost */ }
      }));
    }
    const ranked=rankCandidates(eligible,forecasts,timestamp);
    const evaluation=reroute?decideReroute(ranked,input.journey,timestamp):null;
    const available=ranked.filter(s=>s.forecastStatus==='synthetic').length;
    return {status:200,data:{
      success:true,mode:'synthetic-routing',snapshotAt:timestamp,horizonMinutes:HORIZON,
      forecastCoverage:{available,total:ranked.length}, weights:WEIGHTS,policy:POLICY,
      recommended:ranked[0]??null,alternatives:ranked.slice(1),excluded,evaluation,
      methodology:{travel:'straight-line at assumed 25 km/h',queue:'current queue × assumed 3 minutes',
        risk:'heuristic stockout pressure, not a probability',inventory:'no assumed replenishment',
        forecast:'first forecast bucket proxies at most 15 minutes before forecast start'}
    }};
  };
}
