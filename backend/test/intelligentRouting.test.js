import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoutingApi, validateRoutingRequest } from '../src/routing/api.js';
import { checkStation, decideReroute, distanceKm, projectedArrivals, rankCandidates, HORIZON, POLICY } from '../src/routing/engine.js';
import { SwapDatabase } from '../src/db/database.js';
import { createApp } from '../src/server.js';
import { getConfig } from '../src/config.js';

const now=Date.parse('2026-12-18T08:00:00Z');
const origin={lat:28.6328,lon:77.2197};
const station=(id,patch={})=>({id,name:id,online:true,charged:20,capacity:40,queue:0,...patch});
const request={origin,radiusKm:20,maxQueueMinutes:30};
const forecast=(id,minutes,demand=2,start=now)=>({status:200,data:{
  station_id:id,horizon_minutes:minutes,interval_minutes:15,forecast_start:new Date(start).toISOString(),
  data_source:'synthetic',points:Array.from({length:minutes/15},(_,i)=>({interval_start:new Date(start+i*900000).toISOString(),predicted_demand:demand}))
}});
const route=(getStations,forecastProvider=async(id,m)=>forecast(id,m))=>createRoutingApi({getStations,forecastProvider,now:()=>now});
const candidate=(stationId,score)=>({stationId,score});
const journey=(stationId,rerouteCount=0,lastRerouteAt=null)=>({stationId,rerouteCount,lastRerouteAt});

test('distance is finite, symmetric and zero at same coordinate',()=>{
  const target={lat:28.65,lon:77.19};
  assert.equal(distanceKm(origin,origin),0);
  assert.equal(distanceKm(origin,target),distanceKm(target,origin));
  assert.ok(distanceKm(origin,target)>3);
  assert.throws(()=>distanceKm(origin,{lat:91,lon:77}));
});
test('eligibility excludes offline, empty, malformed, out-of-radius, and over-limit stations',()=>{
  for(const [s,reason] of [
    [station('S01',{online:false}),'offline'],
    [station('S01',{charged:0}),'no-charged-batteries'],
    [station('S01',{queue:11}),'above-queue-limit'],
    [station('S01',{capacity:1}),'invalid-inventory'],
    [station('S99'),'missing-coordinates'],
    [station('S01',{lat:91,lon:77}),'missing-coordinates'],
    [station('S03'),'outside-radius']
  ]) assert.equal(checkStation(s,origin,10,30).reason,reason);
  assert.ok(checkStation(station('S01'),origin,10,30).station);
});
test('farther healthy stations can outrank nearest stock-stressed station',()=>{
  const options=[station('S01',{charged:1,queue:8}),station('S02',{charged:35,queue:0})]
    .map(s=>checkStation(s,origin,20,30));
  const ranked=rankCandidates(options,new Map(options.map(c=>[c.station.id,forecast(c.station.id,HORIZON).data])),now);
  assert.equal(ranked[0].stationId,'S02');
  assert.equal(ranked[1].riskLevel,'high');
  assert.ok(ranked[0].score<ranked[1].score);
  assert.ok(Math.abs(Object.values(ranked[0].costBreakdown).reduce((a,b)=>a+b,0)-ranked[0].score)<.06);
});
test('forecasts only accumulate expected arrivals over overlapping intervals',()=>{
  const f=forecast('S01',HORIZON,6,now-5*60000).data;
  assert.equal(projectedArrivals(f,20,now),8);
  assert.equal(projectedArrivals(f,116,now),null);
  assert.equal(projectedArrivals(f,0,now),0);
  assert.equal(projectedArrivals(forecast('S01',HORIZON,6,now-16*60000).data,20,now),null);
  assert.equal(projectedArrivals(forecast('S01',HORIZON,6,now+60000).data,20,now),8);
  assert.equal(projectedArrivals(forecast('S01',HORIZON,6,now+16*60000).data,20,now),null);
});
test('invalid, missing, non-synthetic and failed forecasts get unknown conservative costs',async()=>{
  const st=[station('S01'),station('S02'),station('S05'),station('S09')];
  const api=route(()=>st,async(id,m)=>{
    if(id==='S01')throw Error('offline');
    if(id==='S02')return {status:200,data:{station_id:id}};
    if(id==='S05')return {...forecast(id,m),data:{...forecast(id,m).data,data_source:'unknown'}};
    return forecast(id,m);
  });
  const {data}=await api('POST','/routing/recommendations',request);
  assert.equal(data.forecastCoverage.available,1);
  const ranked=[data.recommended,...data.alternatives];
  for(const c of ranked.filter(r=>r.stationId!=='S09')) {
    assert.equal(c.forecastStatus,'unavailable');assert.equal(c.riskLevel,'unknown');
    assert.equal(c.projectedChargedAtArrival,null);assert.equal(c.costBreakdown.risk,20);
  }
});
test('recommendation and alternatives are sorted, deterministic, non-mutating and expose excluded stations',async()=>{
  const stations=[station('S02'),station('S01'),station('S05',{online:false})];
  const before=structuredClone(stations),calls=[];
  const api=route(()=>stations,async(id,m)=>{calls.push(id);return forecast(id,m)});
  const a=await api('POST','/routing/recommendations',request);
  const b=await api('POST','/routing/alternatives',request);
  assert.deepEqual(a,b);assert.equal(a.status,200);
  assert.equal(a.data.recommended.stationId,'S01');assert.equal(a.data.alternatives[0].stationId,'S02');
  assert.equal(a.data.excluded[0].reason,'offline');
  assert.deepEqual(stations,before);assert.ok(!calls.includes('S05'));
});
test('no eligible candidates returns an empty recommendation without calling ML',async()=>{
  const api=route(()=>[station('S01',{charged:0})],()=>{throw Error('unexpected forecast')});
  const {data}=await api('POST','/routing/recommendations',request);
  assert.equal(data.recommended,null);assert.deepEqual(data.alternatives,[]);
});
test('route validation rejects bad inputs, paths, methods and unknown journey stations',async()=>{
  const api=route(()=>[station('S01')]);
  for(const body of [{},{origin:{lat:'28',lon:77}},{origin,radiusKm:41},{origin,maxQueueMinutes:-1}])
    assert.equal((await api('POST','/routing/recommendations',body)).status,400);
  assert.equal((await api('GET','/routing/recommendations')).status,405);
  assert.equal((await api('POST','/routing/unknown',request)).status,404);
  assert.equal((await api('POST','/routing/reroute',{...request,journey:journey('S99')})).status,400);
  assert.throws(()=>validateRoutingRequest({...request,journey:journey('S01',1,null)},true,now));
  assert.throws(()=>validateRoutingRequest({...request,journey:journey('S01',1,now+1)},true,now));
});
test('soft reroute respects minimum improvement, cooldown and reroute limit',()=>{
  const rows=[candidate('S02',10),candidate('S01',30)];
  assert.equal(decideReroute(rows,journey('S01'),now).action,'reroute');
  assert.equal(decideReroute(rows,journey('S01',1,now-1),now).reason,'cooldown');
  assert.equal(decideReroute(rows,journey('S01',POLICY.maxReroutes,now-120000),now).reason,'reroute-limit');
  assert.equal(decideReroute([candidate('S02',20),candidate('S01',24)],journey('S01'),now).reason,'small-improvement');
  assert.equal(decideReroute(rows,journey('S02'),now).reason,'current-best');
  const result=decideReroute(rows,journey('S01',1,now-90000),now);
  assert.deepEqual(result.journey,journey('S02',2,now));
});
test('hard reroute bypasses cooldown but never retains an ineligible destination',()=>{
  const rows=[candidate('S02',10)];
  assert.equal(decideReroute(rows,journey('S01',1,now),now).reason,'current-station-ineligible');
  const capped=decideReroute(rows,journey('S01',3,now),now);
  assert.equal(capped.action,'no-alternative');assert.equal(capped.activeStationId,null);
  assert.equal(decideReroute([],journey('S01'),now).activeStationId,null);
});
test('API re-evaluates current station using latest state without changing database inventory',async()=>{
  const db=new SwapDatabase(':memory:');
  const app=createApp({db,config:getConfig({PORT:'0',AUTO_TICK:'false'}),routingApi:route(()=>db.listStations())});
  const bound=await app.start(),base='http://'+bound.host+':'+bound.port;
  const post=async(body,path)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  try {
    const original=db.listStations();
    const r=await post(request,'/routing/recommendations');assert.equal(r.status,200);
    const data=await r.json();assert.ok(data.recommended);
    assert.deepEqual(db.listStations(),original);
    const id=data.recommended.stationId;db.updateStation(id,{...db.getStation(id),online:false});
    const updated=db.listStations();
    const reroute=await post({...request,journey:journey(id)},'/routing/reroute');
    assert.equal(reroute.status,200);
    const evaluation=(await reroute.json()).evaluation;
    assert.equal(evaluation.action,'reroute');assert.notEqual(evaluation.activeStationId,id);
    assert.deepEqual(db.listStations(),updated);
  } finally {await app.stop();db.close();}
});
