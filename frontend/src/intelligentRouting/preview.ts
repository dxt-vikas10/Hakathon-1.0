// Public preview only. Implements the existing conservative no-forecast ranking.
// Never used as a fallback for an authenticated API failure.
import { haversine, locateStations, validCoordinate } from '../geospatial/model';
import type { Station } from '../services/network';
import type { Candidate, RoutingRequest, RoutingResult } from './client';

const weights = {travel:.25,queue:.25,risk:.20,availability:.10,forecast:.10,distance:.05,capacity:.05};
const policy = {minimumImprovement:8,cooldownMs:60_000,maxReroutes:3};
const clamp = (n:number) => Math.max(0,Math.min(1,n));
const round = (n:number) => Math.round(n*100)/100;

export function previewRouting(stations:Station[],input:RoutingRequest,now=Date.now()):RoutingResult {
  if (!validCoordinate(input.origin)||!Number.isFinite(input.radiusKm)||input.radiusKm<1||input.radiusKm>40||
      !Number.isFinite(input.maxQueueMinutes)||input.maxQueueMinutes<0||input.maxQueueMinutes>60) throw Error('Invalid preview criteria');
  const mapped = new Map(locateStations(stations).map(s=>[s.id,s.coordinate]));
  const excluded:RoutingResult['excluded']=[];
  const candidates:Candidate[]=[];
  for(const s of stations){
    const coordinate=mapped.get(s.id);
    let reason='';
    if(!coordinate)reason='missing-coordinates';
    else if(!s.online)reason='offline';
    else if(![s.charged,s.capacity,s.queue].every(Number.isInteger)||s.capacity<1||s.charged<0||s.charged>s.capacity||s.queue<0)reason='invalid-inventory';
    else if(!s.charged)reason='no-charged-batteries';
    const distance=coordinate?haversine(input.origin,coordinate):0;
    const eta=distance/25*60, queueMinutes=s.queue*3;
    if(!reason&&distance>input.radiusKm)reason='outside-radius';
    else if(!reason&&queueMinutes>input.maxQueueMinutes)reason='above-queue-limit';
    if(reason||!coordinate){excluded.push({stationId:s.id,name:s.name,reason:reason||'missing-coordinates'});continue;}
    const costs={travel:clamp(eta/120),queue:clamp(queueMinutes/60),risk:1,availability:1-s.charged/s.capacity,forecast:1,distance:clamp(distance/40),capacity:1-clamp(s.capacity/100)};
    const parts=Object.keys(weights) as (keyof typeof weights)[];
    const score=round(100*parts.reduce((n,k)=>n+weights[k]*costs[k],0));
    candidates.push({stationId:s.id,name:s.name,coordinate,charged:s.charged,capacity:s.capacity,queue:s.queue,distanceKm:round(distance),etaMinutes:round(eta),queueMinutes,score,
      forecastDemandBeforeArrival:null,projectedChargedAtArrival:null,forecastStatus:'unavailable',riskLevel:'unknown',
      costBreakdown:Object.fromEntries(parts.map(k=>[k,round(100*costs[k]*weights[k])]))});
  }
  candidates.sort((a,b)=>a.score-b.score||a.distanceKm-b.distanceKm||a.stationId.localeCompare(b.stationId));
  const best=candidates[0];
  let evaluation:RoutingResult['evaluation']=null;
  const j=input.journey;
  if(j){
    const current=candidates.find(c=>c.stationId===j.stationId);
    const result=(action:'keep'|'reroute'|'no-alternative',reason:string,active?:Candidate):NonNullable<RoutingResult['evaluation']>=>({
      action,reason,activeStationId:active?.stationId??null,improvement:current&&best?round(current.score-best.score):null,
      journey:{stationId:active?.stationId??j.stationId,rerouteCount:j.rerouteCount+(action==='reroute'?1:0),lastRerouteAt:action==='reroute'?now:j.lastRerouteAt}
    });
    if(!best)evaluation=result('no-alternative','no-eligible-stations');
    else if(!current)evaluation=j.rerouteCount>=policy.maxReroutes?result('no-alternative','reroute-limit-current-unavailable'):result('reroute','current-station-ineligible',best);
    else if(current.stationId===best.stationId)evaluation=result('keep','current-best',current);
    else if(j.rerouteCount>=policy.maxReroutes)evaluation=result('keep','reroute-limit',current);
    else if(current.score-best.score<policy.minimumImprovement)evaluation=result('keep','small-improvement',current);
    else if(j.lastRerouteAt!==null&&now-j.lastRerouteAt<policy.cooldownMs)evaluation=result('keep','cooldown',current);
    else evaluation=result('reroute','better-ranked-station',best);
  }
  return {success:true,mode:'synthetic-routing',snapshotAt:now,horizonMinutes:120,forecastCoverage:{available:0,total:candidates.length},weights,policy,recommended:best??null,alternatives:candidates.slice(1),excluded,evaluation};
}
