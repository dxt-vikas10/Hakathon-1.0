import { apiFetch } from '../auth/client';
import {validCoordinate, type Coordinate} from '../geospatial/model';

export type Journey = {stationId:string;rerouteCount:number;lastRerouteAt:number|null};
export type RoutingRequest = {origin:Coordinate;radiusKm:number;maxQueueMinutes:number;journey?:Journey};
export type Candidate = {
  stationId:string;name:string;coordinate:Coordinate;charged:number;capacity:number;queue:number;
  distanceKm:number;etaMinutes:number;queueMinutes:number;score:number;
  forecastDemandBeforeArrival:number|null;projectedChargedAtArrival:number|null;
  forecastStatus:'synthetic'|'unavailable';riskLevel:'low'|'watch'|'high'|'unknown';
  costBreakdown:Record<string,number>;
};
export type RoutingResult = {
  success:true;mode:'synthetic-routing';snapshotAt:number;horizonMinutes:number;
  forecastCoverage:{available:number;total:number};weights:Record<string,number>;
  policy:{minimumImprovement:number;cooldownMs:number;maxReroutes:number};
  recommended:Candidate|null;alternatives:Candidate[];
  excluded:{stationId:string;name:string;reason:string}[];
  evaluation:null|{action:'keep'|'reroute'|'no-alternative';reason:string;activeStationId:string|null;improvement:number|null;journey:Journey};
};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
function validCandidate(r:Candidate|null) {
  return !!r&&typeof r.stationId==='string'&&typeof r.name==='string'&&validCoordinate(r.coordinate)&&
    [r.charged,r.capacity,r.queue,r.distanceKm,r.etaMinutes,r.queueMinutes,r.score].every(finite)&&
    (r.projectedChargedAtArrival===null||finite(r.projectedChargedAtArrival))&&
    ['synthetic','unavailable'].includes(r.forecastStatus)&&['low','watch','high','unknown'].includes(r.riskLevel)&&
    !!r.costBreakdown&&Object.values(r.costBreakdown).every(finite);
}
export async function fetchRouting(input:RoutingRequest,signal?:AbortSignal):Promise<RoutingResult> {
  const timeout=AbortSignal.timeout(15000);
  const response=await apiFetch(input.journey?'/routing/reroute':'/routing/recommendations',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
    signal:signal?AbortSignal.any([signal,timeout]):timeout
  });
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(data?.error||'Routing service unavailable');
  if (data?.success!==true||data.mode!=='synthetic-routing'||!finite(data.snapshotAt)||
      (data.recommended!==null&&!validCandidate(data.recommended))||
      !Array.isArray(data.alternatives)||!data.alternatives.every(validCandidate)||
      !Array.isArray(data.excluded)||!finite(data.forecastCoverage?.available)||
      !finite(data.forecastCoverage?.total)||!finite(data.policy?.maxReroutes)||
      (input.journey&&(!data.evaluation||!['keep','reroute','no-alternative'].includes(data.evaluation.action)||
        typeof data.evaluation.journey?.stationId!=='string'||!finite(data.evaluation.journey.rerouteCount)))) {
    throw new Error('Invalid routing response');
  }
  return data;
}
