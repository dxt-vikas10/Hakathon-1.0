// Predictive station selection for the synthetic Delhi NCR network.
// Coordinates are locality centroids, matching frontend/src/geospatial/model.ts.
const localities = {
  S01: {lat:28.6328,lon:77.2197}, S02: {lat:28.6519,lon:77.1909},
  S03: {lat:28.5921,lon:77.0460}, S04: {lat:28.5245,lon:77.2066},
  S05: {lat:28.6345,lon:77.2766}, S06: {lat:28.5708,lon:77.3260},
  S07: {lat:28.7382,lon:77.0822}, S08: {lat:28.6733,lon:77.2890},
  S09: {lat:28.5672,lon:77.2100}, S10: {lat:28.6058,lon:77.2968}
};
export const HORIZON = 120;
export const WEIGHTS = Object.freeze({
  travel: .25, queue: .25, risk: .20, availability: .10, forecast: .10, distance: .05, capacity: .05
});
export const POLICY = Object.freeze({ minimumImprovement: 8, cooldownMs: 60_000, maxReroutes: 3 });
const clamp = n => Math.max(0, Math.min(1,n));
const round = n => Math.round(n*100)/100;
export const isCoordinate = p => Boolean(p && typeof p === 'object' &&
  Number.isFinite(p.lat) && Math.abs(p.lat)<=90 && Number.isFinite(p.lon) && Math.abs(p.lon)<=180);
export function stationCoordinate(s) {
  if (isCoordinate(s)) return {lat:s.lat,lon:s.lon};
  return s.lat === undefined && s.lon === undefined && Object.hasOwn(localities,s.id) ? localities[s.id] : null;
}
export function distanceKm(a,b) {
  if (!isCoordinate(a) || !isCoordinate(b)) throw new RangeError('Invalid coordinates');
  const rad = n => n*Math.PI/180;
  const h = Math.sin(rad(b.lat-a.lat)/2)**2 +
    Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lon-a.lon)/2)**2;
  return 6371.0088*2*Math.asin(Math.sqrt(clamp(h)));
}
export function checkStation(s, origin, radiusKm, maxQueueMinutes) {
  const coordinate = stationCoordinate(s);
  let reason = null;
  if (!coordinate) reason = 'missing-coordinates';
  else if (s.online !== true) reason = 'offline';
  else if (!Number.isInteger(s.charged) || !Number.isInteger(s.capacity) || !Number.isInteger(s.queue) ||
           s.charged<0 || s.capacity<1 || s.charged>s.capacity || s.queue<0) reason = 'invalid-inventory';
  else if (s.charged===0) reason = 'no-charged-batteries';
  if (reason) return {stationId:s.id,name:s.name,reason};
  const distance = distanceKm(origin,coordinate);
  const queueMinutes = s.queue*3; // demo service rate; not observed real waiting time
  if (distance>radiusKm) reason='outside-radius';
  else if (queueMinutes>maxQueueMinutes) reason='above-queue-limit';
  if (reason) return {stationId:s.id,name:s.name,reason};
  return {station:s,coordinate,distance,etaMinutes:distance/25*60,queueMinutes};
}
// Expected arrivals through arrival time, proportionally allocating 15-minute forecast intervals.
// The Python model begins at the next 15-minute boundary. Use its first bucket
// as a proxy for the short initial gap (at most 15 minutes); do not extrapolate past the horizon.
export function projectedArrivals(forecast, etaMinutes, now) {
  if (!forecast) return null;
  const start=Date.parse(forecast.forecast_start), end=start+HORIZON*60_000;
  const arrival=now+etaMinutes*60_000;
  // Forecasts farther than one interval from the snapshot are not usable.
  if (!Number.isFinite(start) || Math.abs(start-now)>15*60_000 || arrival>end) return null;
  const initialGap=Math.max(0,Math.min(start,arrival)-now);
  const gapProxy=forecast.points[0].predicted_demand*initialGap/(15*60_000);
  return forecast.points.reduce((sum,p,i)=>{
    const from=start+i*15*60_000, to=from+15*60_000;
    const overlap=Math.max(0,Math.min(to,arrival)-Math.max(from,now));
    return sum+p.predicted_demand*overlap/(15*60_000);
  },gapProxy);
}
export function scoreCandidate(candidate,forecast,now) {
  const {station:s,coordinate,distance,etaMinutes,queueMinutes}=candidate;
  const predicted=projectedArrivals(forecast,etaMinutes,now);
  const pressure=predicted===null?null:s.queue+predicted;
  const risk=pressure===null?1:clamp(pressure/s.charged);
  const costs={
    travel:clamp(etaMinutes/120), queue:clamp(queueMinutes/60), risk,
    availability:1-s.charged/s.capacity, forecast:predicted===null?1:clamp(predicted/s.capacity),
    distance:clamp(distance/40), capacity:1-clamp(s.capacity/100)
  };
  const score=round(100*Object.entries(WEIGHTS).reduce((sum,[key,weight])=>sum+costs[key]*weight,0));
  return {
    stationId:s.id,name:s.name,coordinate,charged:s.charged,capacity:s.capacity,queue:s.queue,
    distanceKm:round(distance),etaMinutes:round(etaMinutes),queueMinutes,score,
    forecastDemandBeforeArrival:predicted===null?null:round(predicted),
    projectedChargedAtArrival:pressure===null?null:round(Math.max(0,s.charged-pressure)),
    forecastStatus:predicted===null?'unavailable':'synthetic',
    riskLevel:predicted===null?'unknown':risk>=1?'high':risk>=.65?'watch':'low',
    costBreakdown:Object.fromEntries(Object.entries(costs).map(([key,value])=>[key,round(value*100*WEIGHTS[key])]))
  };
}
export function rankCandidates(candidates, forecasts, now) {
  return candidates.map(c=>scoreCandidate(c,forecasts.get(c.station.id),now))
    .sort((a,b)=>a.score-b.score || a.distanceKm-b.distanceKm || a.stationId.localeCompare(b.stationId));
}
export function decideReroute(ranked, journey, now) {
  const current=ranked.find(r=>r.stationId===journey.stationId), best=ranked[0];
  const outcome=(action,reason,active,update=false)=>({
    action,reason,activeStationId:active?.stationId??null,
    improvement:current&&best?round(current.score-best.score):null,
    journey:{stationId:active?.stationId??journey.stationId,
      rerouteCount:journey.rerouteCount+(update?1:0),
      lastRerouteAt:update?now:journey.lastRerouteAt}
  });
  if (!best) return outcome('no-alternative','no-eligible-stations',null);
  if (!current) return journey.rerouteCount>=POLICY.maxReroutes
    ?outcome('no-alternative','reroute-limit-current-unavailable',null)
    :outcome('reroute','current-station-ineligible',best,true);
  if (current.stationId===best.stationId) return outcome('keep','current-best',current);
  if (journey.rerouteCount>=POLICY.maxReroutes) return outcome('keep','reroute-limit',current);
  if (current.score-best.score<POLICY.minimumImprovement) return outcome('keep','small-improvement',current);
  if (journey.lastRerouteAt!==null && now-journey.lastRerouteAt<POLICY.cooldownMs) return outcome('keep','cooldown',current);
  return outcome('reroute','better-ranked-station',best,true);
}
