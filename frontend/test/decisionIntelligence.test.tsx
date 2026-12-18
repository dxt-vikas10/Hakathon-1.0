// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import OperationsIntelligence from "../src/decisionIntelligence/OperationsIntelligence";
import { runDecisionReview, type DecisionResponse, type RiskEvidence } from "../src/decisionIntelligence/client";
import type { VirtualStation } from "../src/services/simulation";

vi.mock("../src/geospatial/StationMap",()=>({default:()=> <div aria-label="Mock station map"/>}));

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

const stations: VirtualStation[]=[
    {id:"S01",name:"Central",capacity:10,charged:8,depleted:2,online:true,chargingSlots:1,chargingMinutes:60,maxWaitMinutes:5},
    {id:"S02",name:"West",capacity:10,charged:2,depleted:8,online:true,chargingSlots:1,chargingMinutes:60,maxWaitMinutes:5}
];
const evidence=(frequency:number):RiskEvidence=>({
    frequency,occurrences:Math.round(frequency*10),trialCount:10,
    earliestMinute:frequency?0:null,medianFirstMinute:frequency?3:null,
    meanEventMinutes:frequency?10:0,severity:frequency>=.8?"critical":frequency>=.6?"high":frequency>=.3?"medium":frequency?"low":"none"
});
function fixture():DecisionResponse {
    const base={arrived:25,served:10,fulfillmentRate:.4,expired:6,totalQueueMinutes:40};
    const candidate={arrived:25,served:12,fulfillmentRate:.48,expired:5,totalQueueMinutes:35};
    const stationRisks=stations.map(s=>{
        const baseline={
            stationId:s.id,name:s.name,initialCharged:s.charged,initialOnline:true,
            capacity:10,riskScore:s.id==="S01"?40:100,severity:(s.id==="S01"?"medium":"critical") as "medium"|"critical",
            events:{stockout:evidence(s.id==="S01"?.4:1),queue:evidence(0),"station-outage":evidence(0)},
            meanPeakQueue:1,servedAcrossTrials:5,expiredAcrossTrials:3,waitingAcrossTrials:4
        };
        return {stationId:s.id,name:s.name,predictedDemand:5,baseline,candidate:{
            ...baseline,initialCharged:s.id==="S01"?5:5,
            events:{...baseline.events,stockout:evidence(s.id==="S01"?.6:.6)}
        }};
    });
    const alerts=[...stationRisks].reverse().map(s=>({
        ...s.baseline.events.stockout, id:`${s.stationId}:stockout`,stationId:s.stationId,stationName:s.name,
        type:"stockout" as const,title:"Online station stockout",explanation:`Evidence for ${s.name}`
    }));
    return {
        success:true,mode:"synthetic-decision-review",dataSource:"synthetic",horizonMinutes:60,
        forecastStart:"2026-12-18T08:00:00+05:30",seed:42,trialCount:10,queueThreshold:2,maxTransfers:3,
        stationRisks,alerts,
        allocations:{baseline:stations,candidate:stations.map(s=>({...s,charged:5,depleted:5}))},
        recommendations:{
            network:{action:"review-virtual-redistribution",status:"simulation-supported",
                title:"Review virtual redistribution candidate",explanation:"Paired evidence",
                transfersUsed:3,transfers:[{fromStationId:"S01",toStationId:"S02",batteries:3}],
                delta:{additionalServed:2,expiredReduced:1,queueMinutesReduced:5},regressedTrials:1,
                deteriorations:[{stationId:"S01",type:"stockout",before:.4,after:.6}]},
            advisory:alerts.map(a=>({alertId:a.id,stationId:a.stationId,action:"review-inventory",
                title:"Review inventory",explanation:"Advisory evidence",status:"advisory-not-evaluated"}))
        },
        benchmark:{trials:10,improved:5,tied:4,regressed:1,preferredPolicy:"optimized",baseline:base,optimized:candidate},
        trials:Array.from({length:10},(_,i)=>({seed:42+i,arrivalCount:3,arrivalScheduleHash:"a".repeat(64),
            outcome:"improved",baselineServed:1,candidateServed:2,conservationPassed:true}))
    };
}

it("runs risk review with edited controls and displays evidence and trade-offs",async()=>{
    const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
        if(url.endsWith("/simulation/stations"))return new Response(JSON.stringify({stations,count:2}));
        const body=JSON.parse(String(options?.body));
        expect(body.queueThreshold).toBe(3);
        expect(body.stations[0].charged).toBe(7);
        expect(body.stations[0].depleted).toBe(3);
        expect(body.disruptions[0].type).toBe("station-outage");
        const data=fixture();data.queueThreshold=3;
        return new Response(JSON.stringify(data));
    });
    vi.stubGlobal("fetch",fetcher);render(<OperationsIntelligence/>);
    const slider=await screen.findByLabelText("Central charged batteries");
    fireEvent.change(slider,{target:{value:"7"}});
    fireEvent.change(screen.getByLabelText("Queue threshold"),{target:{value:"3"}});
    fireEvent.change(screen.getByLabelText("First 15-minute disruption"),{target:{value:"station-outage"}});
    fireEvent.click(screen.getByRole("button",{name:"Generate risk review"}));
    expect(await screen.findByRole("heading",{name:"Prioritized early warnings"})).toBeTruthy();
    expect(screen.getByRole("heading",{name:"West · Online station stockout"})).toBeTruthy();
    expect(screen.getByRole("heading",{name:"Review virtual redistribution candidate"})).toBeTruthy();
    expect(screen.getByRole("button",{name:/Central → West/})).toBeTruthy();
    expect(screen.getByText("Trade-offs to review")).toBeTruthy();
    expect(screen.getByText(/S01 · Online stockout: 40% → 60%/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Severity"),{target:{value:"critical"}});
    expect(screen.queryByRole("heading",{name:"Central · Online station stockout"})).toBeNull();
    fireEvent.change(screen.getByLabelText("Queue threshold"),{target:{value:"4"}});
    expect(screen.queryByRole("heading",{name:"Prioritized early warnings"})).toBeNull();
});

it("does not invent alerts when none are observed",async()=>{
    const result=fixture();
    result.alerts=[];result.recommendations.advisory=[];
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>new Response(JSON.stringify(
        url.endsWith("/simulation/stations")?{stations,count:2}:result))));
    render(<OperationsIntelligence/>);
    await screen.findByLabelText("Central charged batteries");
    fireEvent.click(screen.getByRole("button",{name:"Generate risk review"}));
    expect(await screen.findByText(/No risk events were observed/)).toBeTruthy();
    expect(screen.getByText(/No alerts does not guarantee risk-free operations/)).toBeTruthy();
});

it("reports unavailable ML service without presenting false zero risk",async()=>{
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("/simulation/stations")
        ?new Response(JSON.stringify({stations,count:2}))
        :new Response(JSON.stringify({error:"ML forecast service unavailable"}),{status:503})));
    render(<OperationsIntelligence/>);
    await screen.findByLabelText("Central charged batteries");
    fireEvent.click(screen.getByRole("button",{name:"Generate risk review"}));
    expect((await screen.findByRole("alert")).textContent).toContain("ML forecast service unavailable");
    expect(screen.queryByRole("heading",{name:"Forecast risk review"})).toBeNull();
});

it("rejects malformed successful API responses",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({success:true}))));
    await expect(runDecisionReview({minutes:60,seed:42,trials:10,maxTransfers:3,queueThreshold:2}))
        .rejects.toThrow("Invalid decision review response");
});
