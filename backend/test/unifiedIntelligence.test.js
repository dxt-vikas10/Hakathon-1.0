import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnifiedApi } from '../src/unifiedIntelligence/api.js';
import { createApp } from '../src/server.js';
import { SwapDatabase } from '../src/db/database.js';
import { getConfig } from '../src/config.js';
import { allowedRole } from '../src/auth/api.js';

const start=Date.parse('2026-12-18T08:00:00+05:30');
const input=()=>({minutes:120,seed:42,trials:3,maxTransfers:3,queueThreshold:2,
    stations:[{id:'S01',charged:8,depleted:2},{id:'S02',charged:2,depleted:8}],
    routing:{origin:{lat:28.6328,lon:77.2197},radiusKm:20,maxQueueMinutes:30,currentStationId:'S02'}});
const forecast=(id,minutes,delta=0)=>({status:200,data:{
    station_id:id, horizon_minutes:minutes,interval_minutes:15,data_source:'synthetic',model:'test-model',
    forecast_start:new Date(start+delta).toISOString(),
    points:Array.from({length:minutes/15},(_,i)=>({interval_start:new Date(start+delta+i*900000).toISOString(),
        predicted_demand:id==='S01'?0:4}))
}});
function build(provider=forecast){return createUnifiedApi({forecastProvider:provider,now:()=>start-600000});}

test('shared forecast fetched once per station and consistent policy and risk evidence',async()=>{
    const calls=[];
    const api=build((id,minutes)=>{calls.push([id,minutes]);return forecast(id,minutes);});
    const {status,data}=await api('POST','/intelligence/review',input());
    assert.equal(status,200);
    assert.deepEqual(calls.sort(),[['S01',120],['S02',120]]);
    assert.equal(data.forecast[1].predictedDemand,data.decision.stationRisks[1].predictedDemand);
    assert.equal(data.selectedPolicy,data.decision.recommendations.network.action==='review-virtual-redistribution'?'optimized':'baseline');
    for(const c of [data.routing.selected.recommended,...data.routing.selected.alternatives].filter(Boolean)){
        const risk=data.decision.stationRisks.find(s=>s.stationId===c.stationId);
        const chosen=data.selectedPolicy==='optimized'?risk.candidate:risk.baseline;
        assert.equal(c.charged,chosen.initialCharged);
        assert.equal(c.simulatedRisk,chosen.riskScore);
    }
    assert.ok(data.decision.trials.every(t=>t.conservationPassed));
    const {baseline,candidate}=data.decision.allocations;
    assert.equal(data.decision.recommendations.network.transfersUsed,3);
    assert.deepEqual(baseline.map(s=>[s.charged,s.depleted]),[[8,2],[2,8]]);
    assert.deepEqual(candidate.map(s=>[s.charged,s.depleted]),[[5,5],[5,5]]);
    for(const s of candidate){
        const risk=data.decision.stationRisks.find(r=>r.stationId===s.id);
        assert.equal(s.charged,risk.candidate.initialCharged);
    }
});

test('zero budget retains baseline and outage makes destination ineligible',async()=>{
    const body=input();
    body.maxTransfers=0;
    body.disruptions=[{type:'station-outage',stationId:'S02',startMinute:0,endMinute:30}];
    const {status,data}=await build()('POST','/intelligence/review',body);
    assert.equal(status,200);
    assert.equal(data.selectedPolicy,'baseline');
    assert.deepEqual(data.routing.selected,data.routing.baseline);
    assert.deepEqual(data.decision.allocations.baseline,data.decision.allocations.candidate);
    assert.equal(data.routing.selected.excluded.find(s=>s.stationId==='S02').reason,'offline');
    assert.equal(data.routing.evaluation.action,'reroute');
    assert.equal(data.routing.evaluation.activeStationId,'S01');
});

test('surge uses the same adjusted demand for all stages',async()=>{
    const body=input();
    body.disruptions=[{type:'demand-surge',stationId:'S02',startMinute:0,endMinute:30,factor:2}];
    const {status,data}=await build()('POST','/intelligence/review',body);
    assert.equal(status,200);
    assert.equal(data.forecast.find(f=>f.stationId==='S02').predictedDemand,40);
    assert.equal(data.decision.stationRisks.find(s=>s.stationId==='S02').predictedDemand,40);
});

test('invalid input, unavailable, stale, mixed or mismatched forecast fail visibly',async()=>{
    const api=build();
    assert.equal((await api('GET','/intelligence/review')).status,405);
    assert.equal((await api('POST','/intelligence/review',{...input(),minutes:60})).status,400);
    assert.equal((await api('POST','/intelligence/review',{...input(),routing:{origin:{lat:100,lon:20}}})).status,400);
    assert.equal((await build(()=>({status:503}))('POST','/intelligence/review',input())).status,503);
    assert.equal((await build((id,m)=>forecast(id,m,3600000))('POST','/intelligence/review',input())).status,502);
    assert.equal((await build((id,m)=>forecast(id,m,id==='S02'?900000:0))('POST','/intelligence/review',input())).status,502);
    assert.equal((await build((id,m)=>{const f=forecast(id,m);f.data.model=id;return f;})('POST','/intelligence/review',input())).status,502);
});

test('role permissions and actual server route preserve database inventory',async()=>{
    assert.equal(allowedRole({role:'operator'},'POST','/intelligence/review'),true);
    assert.equal(allowedRole({role:'driver'},'POST','/intelligence/review'),false);
    assert.equal(allowedRole({role:'operator'},'POST','/intelligence/other'),false);
    const db=new SwapDatabase(':memory:');
    const app=createApp({db,config:getConfig({PORT:'0',AUTO_TICK:'false'}),unifiedApi:build()});
    try{
        const before=db.listStations();
        const {host,port}=await app.start();
        const r=await fetch(`http://${host}:${port}/intelligence/review`,{method:'POST',
            headers:{'Content-Type':'application/json'},body:JSON.stringify(input())});
        assert.equal(r.status,200);
        assert.equal((await r.json()).mode,'synthetic-unified-review');
        assert.deepEqual(db.listStations(),before);
    }finally{await app.stop();db.close();}
});
