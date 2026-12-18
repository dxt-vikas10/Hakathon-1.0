import test from "node:test";
import assert from "node:assert/strict";
import { DigitalTwinEngine } from "../src/digitalTwin/engine.js";
import { classifyRisk, summarizeStationRisks } from "../src/decisionIntelligence/risk.js";
import { buildRiskAlerts, prioritizeAlerts } from "../src/decisionIntelligence/alerts.js";
import { createRecommendations } from "../src/decisionIntelligence/recommendations.js";
import { runDecisionIntelligence } from "../src/decisionIntelligence/service.js";
import { createDecisionApi, validateDecisionRequest } from "../src/decisionIntelligence/api.js";
import { createApp } from "../src/server.js";

const station = (id, charged, online = true) => ({
    id, name: id, capacity: 10, charged, depleted: 10-charged,
    online, chargingSlots: 1, chargingMinutes: 60, maxWaitMinutes: 5
});
const stations = () => [station("S01", 8), station("S02", 2)];
const sample = (s, patch = {}) => ({
    stationId: s.id, online: s.online, charged: s.charged,
    depleted: s.depleted, charging: 0, waiting: 0, served: 0, expired: 0, ...patch
});
const point = (minute, ...rows) => ({ minute, stations: rows });
const forecast = (id, minutes, demand = id === "S01" ? 0 : 4, offset = 0) => {
    const start = new Date(Date.parse("2026-12-18T08:00:00+05:30") + offset).toISOString();
    return { status: 200, data: {
        station_id: id, horizon_minutes: minutes, interval_minutes: 15,
        forecast_start: start, data_source: "synthetic", model: "mock",
        points: Array.from({length:minutes/15}, (_, i) => ({
            interval_start: new Date(Date.parse(start) + i*900000).toISOString(),
            predicted_demand: demand
        }))
    }};
};
const config = () => ({ stations: stations(), minutes: 30, trials: 3, seed: 42,
    forecastProvider: forecast });

test("station history capture is opt-in and preserves ordinary engine result", () => {
    const options = { stations: stations(), seed: 8 };
    const arrival = { driverId: "D1", stationId: "S02", arrivalMinute: 0 };
    const before = new DigitalTwinEngine(options);
    before.scheduleArrivals([arrival]);
    const original = before.run(4);
    const after = new DigitalTwinEngine(options);
    after.scheduleArrivals([arrival]);
    const { stationHistory, ...observed } = after.run(4, { captureStationHistory: true });
    assert.equal(original.stationHistory, undefined);
    assert.deepEqual(observed, original);
    assert.equal(stationHistory.length, 4);
    assert.equal(stationHistory[0].stations[1].served, 1);
    assert.equal(stationHistory[0].stations[1].charged, 1);
    assert.equal(stationHistory[3].minute, 3);
});

test("classification boundaries are deterministic", () => {
    assert.equal(classifyRisk(0, null), "none");
    assert.equal(classifyRisk(.2, 0), "low");
    assert.equal(classifyRisk(.3, 0), "medium");
    assert.equal(classifyRisk(.6, 10), "high");
    assert.equal(classifyRisk(.8, 15), "critical");
    assert.equal(classifyRisk(1, 16), "high");
    assert.throws(() => classifyRisk(1.1, 0));
    assert.throws(() => classifyRisk(.6, null));
});

test("event frequency counts trials rather than minutes; lead time is conditional", () => {
    const s = station("S01", 2);
    const full = (minute) => point(minute, sample(s));
    const empty = (minute) => point(minute, sample(s, {charged:0,depleted:10,waiting:3}));
    const risks = summarizeStationRisks([s], [
        [empty(0),empty(1),empty(2)],
        [full(0),full(1),empty(2)],
        [full(0),full(1),full(2)],
        [full(0),full(1),full(2)]
    ]);
    const risk = risks[0];
    assert.equal(risk.events.stockout.occurrences,2);
    assert.equal(risk.events.stockout.frequency,.5);
    assert.equal(risk.events.stockout.earliestMinute,0);
    assert.equal(risk.events.stockout.medianFirstMinute,1);
    assert.equal(risk.events.stockout.meanEventMinutes,1);
    assert.equal(risk.events.queue.frequency,.5);
    assert.equal(risk.riskScore,50); // not 100 from overlapping events
    assert.equal(risk.severity,"medium");
});

test("offline empty station is not mislabeled online stockout", () => {
    const s = station("S01", 0, false);
    const risk = summarizeStationRisks([s], [[point(0,sample(s))]])[0];
    assert.equal(risk.events.stockout.frequency,0);
    assert.equal(risk.events["station-outage"].frequency,1);
    assert.equal(risk.events["station-outage"].severity,"critical");
});

test("no event gives zero score and null timing", () => {
    const s = station("S01", 4);
    const risk = summarizeStationRisks([s], [[point(0,sample(s))]])[0];
    assert.equal(risk.riskScore,0);
    assert.equal(risk.severity,"none");
    assert.equal(risk.events.stockout.earliestMinute,null);
    assert.equal(risk.events.queue.medianFirstMinute,null);
    assert.deepEqual(buildRiskAlerts([risk], { queueThreshold:2 }), []);
});

test("queue threshold changes forecast event detection", () => {
    const s = station("S01", 1);
    const histories = [[point(0,sample(s,{waiting:2}))]];
    assert.equal(summarizeStationRisks([s], histories, {queueThreshold:2})[0].events.queue.frequency, 1);
    assert.equal(summarizeStationRisks([s], histories, {queueThreshold:3})[0].events.queue.frequency, 0);
});

test("invalid or inconsistent timelines and inventories are rejected", () => {
    const s = station("S01", 2);
    for (const histories of [[], [[point(1,sample(s))]], [[point(0,sample(s,{charged:4}))]],
        [[point(0,{...sample(s),stationId:"S99"})]], [[point(0,sample(s)), point(1,sample(s))],[point(0,sample(s))]]]) {
        assert.throws(() => summarizeStationRisks([s],histories));
    }
    assert.throws(() => summarizeStationRisks([s], [[point(0,sample(s,{served:1})),point(1,sample(s))]]),/Non-monotonic/);
});

test("alerts are deduplicated by station and type and prioritized with evidence", () => {
    const s = station("S01",0);
    const risk = summarizeStationRisks([s], [[point(0,sample(s,{waiting:2})),point(1,sample(s,{waiting:2}))]])[0];
    const alerts = buildRiskAlerts([risk],{queueThreshold:2});
    assert.equal(alerts.length,2);
    assert.equal(new Set(alerts.map(a=>a.id)).size,2);
    assert.match(alerts.find(a=>a.type==="queue").explanation,/at least 2 waiting drivers/);
    for (const alert of alerts) {
        assert.equal(alert.severity,"critical");
        assert.equal(alert.occurrences,1);
        assert.equal(alert.earliestMinute,0);
    }
});

test("priority favors severity, urgency, then frequency and stable station ID", () => {
    const alerts = [
        {severity:"medium",earliestMinute:0,frequency:.5,stationId:"S01",type:"queue"},
        {severity:"critical",earliestMinute:5,frequency:1,stationId:"S02",type:"queue"},
        {severity:"critical",earliestMinute:0,frequency:.9,stationId:"S03",type:"queue"},
        {severity:"critical",earliestMinute:0,frequency:1,stationId:"S02",type:"queue"},
        {severity:"critical",earliestMinute:0,frequency:1,stationId:"S01",type:"queue"}
    ];
    assert.deepEqual(prioritizeAlerts(alerts).map(x=>x.stationId),["S01","S02","S03","S02","S01"]);
    assert.equal(alerts[0].severity,"medium");
});

test("decision review is deterministic with shared forecasts and paired arrival evidence", async () => {
    let calls = 0;
    const options = {...config(), forecastProvider: (id,minutes)=>{calls++;return forecast(id,minutes);}};
    const result = await runDecisionIntelligence(options);
    assert.equal(calls,2);
    assert.deepEqual(result,await runDecisionIntelligence(options));
    assert.equal(result.dataSource,"synthetic");
    assert.equal(result.methodology.calibrated,false);
    assert.equal(result.trialCount,3);
    assert.equal(result.stationRisks.length,2);
    assert.equal(result.benchmark.baseline.arrived,result.benchmark.optimized.arrived);
    assert.equal(result.benchmark.improved+result.benchmark.tied+result.benchmark.regressed,3);
    assert.ok(result.trials.every(t=>t.conservationPassed && /^[a-f0-9]{64}$/.test(t.arrivalScheduleHash)));
    assert.equal(result.stationRisks.reduce((sum,r)=>sum+r.baseline.servedAcrossTrials,0),result.benchmark.baseline.served);
    assert.equal(result.stationRisks.reduce((sum,r)=>sum+r.candidate.servedAcrossTrials,0),result.benchmark.optimized.served);
    assert.equal(result.trials[0].stationHistory,undefined);
    assert.equal(result.recommendations.network.status,"simulation-supported");
    assert.ok(result.alerts.length>0);
    assert.ok(result.recommendations.advisory.every(a=>a.status==="advisory-not-evaluated"));
});

test("zero transfer budget produces identical station risk and keeps baseline", async () => {
    const result = await runDecisionIntelligence({...config(),maxTransfers:0});
    assert.ok(result.stationRisks.every(s=>JSON.stringify(s.baseline)===JSON.stringify(s.candidate)));
    assert.equal(result.benchmark.tied,3);
    assert.equal(result.recommendations.network.status,"no-change");
    assert.equal(result.recommendations.network.transfersUsed,0);
});

test("disruption-adjusted demand and outage timing are explicit", async () => {
    const result = await runDecisionIntelligence({...config(),disruptions:[
        {type:"station-outage",stationId:"S01",startMinute:5,endMinute:15},
        {type:"demand-surge",stationId:"S02",startMinute:0,endMinute:15,factor:2}
    ]});
    const a = result.stationRisks.find(s=>s.stationId==="S01");
    const b = result.stationRisks.find(s=>s.stationId==="S02");
    assert.equal(a.baseline.events["station-outage"].earliestMinute,5);
    assert.equal(a.baseline.events["station-outage"].meanEventMinutes,10);
    assert.equal(b.predictedDemand,12);
    assert.equal(result.alerts.find(a=>a.id==="S01:station-outage").severity,"critical");
    assert.equal(result.recommendations.advisory.find(a=>a.alertId==="S01:station-outage").action,"review-availability");
});

test("recommendation rejects an operationally regressing exchange", async () => {
    const result = await runDecisionIntelligence({...config(),seed:7,trials:5,
        forecastProvider:(id,minutes)=>forecast(id,minutes,id==="S01"?2:4),
        disruptions:[{type:"station-outage",stationId:"S02",startMinute:0,endMinute:30}]
    });
    assert.ok(result.plan.transfersUsed>0);
    assert.ok(result.benchmark.regressed>0);
    assert.equal(result.recommendations.network.action,"keep-baseline");
    assert.equal(result.recommendations.network.status,"not-supported");
    assert.ok(result.recommendations.network.delta.additionalServed<0);
});

test("recommendation reports adverse station risks even when candidate is aggregate preferred", () => {
    const event = frequency => ({frequency});
    const result = createRecommendations([], {transfersUsed:1,transfers:[]}, {
        preferredPolicy:"optimized",regressed:1,
        baseline:{served:2,expired:2,totalQueueMinutes:10},
        optimized:{served:3,expired:1,totalQueueMinutes:8}
    }, [{
        stationId:"S01",baseline:{events:{stockout:event(.1)}},candidate:{events:{stockout:event(.3)}}
    }]);
    assert.equal(result.network.status,"simulation-supported");
    assert.deepEqual(result.network.deteriorations,[{stationId:"S01",type:"stockout",before:.1,after:.3}]);
    assert.equal(result.network.regressedTrials,1);
});

test("zero demand and no outage can have no alerts", async () => {
    const result = await runDecisionIntelligence({...config(),forecastProvider:(id,m)=>forecast(id,m,0)});
    assert.equal(result.alerts.length,0);
    assert.equal(result.benchmark.baseline.fulfillmentRate,null);
    assert.equal(result.recommendations.network.status,"no-change");
});

test("strict request constraints and default parameters", () => {
    const options = validateDecisionRequest({});
    assert.equal(options.trials,10);
    assert.equal(options.queueThreshold,2);
    for (const input of [{queueThreshold:0},{queueThreshold:1.5},{queueThreshold:101},{trials:11},
        {maxTransfers:-1},{minutes:31},{seed:-1},{stations:[{id:"S99"}]},{unexpected:true}]) {
        assert.throws(()=>validateDecisionRequest(input));
    }
});

test("API validates before forecast, handles method and unknown routes", async () => {
    let calls=0;
    const api=createDecisionApi({forecastProvider:(id,minutes)=>{calls++;return forecast(id,minutes);}});
    assert.equal((await api("POST","/decisions/review",{queueThreshold:0})).status,400);
    assert.equal((await api("GET","/decisions/review")).status,405);
    assert.equal((await api("POST","/decisions/missing")).status,404);
    assert.equal(calls,0);
});

test("API surfaces unavailable, invalid and inconsistent forecast sources", async () => {
    const unavailable=createDecisionApi({forecastProvider:()=>{throw Error("unavailable");}});
    assert.equal((await unavailable("POST","/decisions/review",{})).status,503);
    const malformed=createDecisionApi({forecastProvider:()=>({status:200,data:{}})});
    assert.equal((await malformed("POST","/decisions/review",{})).status,502);
    const mismatched=createDecisionApi({forecastProvider:(id,m)=>forecast(id,m,1,id==="S02"?900000:0)});
    assert.equal((await mismatched("POST","/decisions/review",{})).status,502);
});

test("combined excessive demand surge returns validation error", async () => {
    const api=createDecisionApi({forecastProvider:(id,m)=>forecast(id,m,50)});
    const result=await api("POST","/decisions/review",{minutes:30,disruptions:[
        {type:"demand-surge",stationId:"S02",startMinute:0,endMinute:15,factor:3}
    ]});
    assert.equal(result.status,400);
});

test("HTTP decision review succeeds, sets Allow header and rejects malformed JSON", async t => {
    const app=createApp({db:{},config:{host:"127.0.0.1",port:0,corsOrigin:"*",autoTick:false},
        decisionApi:createDecisionApi({forecastProvider:forecast})});
    const address=await app.start();
    t.after(()=>app.stop());
    const url=`http://127.0.0.1:${address.port}/decisions/review`;
    const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({minutes:30,trials:2,queueThreshold:1})});
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.success,true);
    assert.equal(data.mode,"synthetic-decision-review");
    assert.equal(data.trialCount,2);
    assert.equal(data.queueThreshold,1);
    const bad=await fetch(url,{method:"POST",body:"{"});
    assert.equal(bad.status,400);
    const wrong=await fetch(url);
    assert.equal(wrong.status,405);
    assert.equal(wrong.headers.get("allow"),"POST");
});
