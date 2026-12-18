import { apiFetch } from '../auth/client';
import type { DecisionRequest, DecisionResponse } from '../decisionIntelligence/client';
import type { Candidate, RoutingResult } from '../intelligentRouting/client';
import {validCoordinate, type Coordinate} from '../geospatial/model';

export type UnifiedRequest = DecisionRequest & {routing:{
    origin:Coordinate; radiusKm:number; maxQueueMinutes:number; currentStationId:string|null;
}};
export type UnifiedCandidate = Candidate & {simulatedRisk:number};
type Ranking = {
    recommended:UnifiedCandidate|null; alternatives:UnifiedCandidate[];
    excluded:{stationId:string;name:string;reason:string}[];
};
export type UnifiedResult = {
    success:true; mode:'synthetic-unified-review'; dataSource:'synthetic'; model:string;
    forecastStart:string; horizonMinutes:120; selectedPolicy:'baseline'|'optimized';
    decision:DecisionResponse;
    forecast:{stationId:string;predictedDemand:number;points:{intervalStart:string;predictedDemand:number}[]}[];
    routing:{scope:'virtual-initial-allocation';origin:Coordinate;baseline:Ranking;selected:Ranking;
        evaluation:RoutingResult['evaluation']};
    limitations:string[];
};
const finite = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v);
const count=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
function validCandidate(v:UnifiedCandidate|null) {
    return !!v && typeof v.stationId==='string' && typeof v.name==='string' && validCoordinate(v.coordinate) &&
        [v.score,v.charged,v.etaMinutes,v.simulatedRisk].every(finite);
}
function validRanking(r:Ranking|undefined) {
    return !!r && (r.recommended===null||validCandidate(r.recommended)) &&
        Array.isArray(r.alternatives) && r.alternatives.every(validCandidate) &&
        Array.isArray(r.excluded) && r.excluded.every(e=>typeof e?.name==='string'&&typeof e.reason==='string');
}
export async function runUnifiedReview(request:UnifiedRequest, signal:AbortSignal):Promise<UnifiedResult> {
    const response=await apiFetch('/intelligence/review',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),
        signal:AbortSignal.any([signal,AbortSignal.timeout(25000)])
    });
    const data=await response.json().catch(()=>null);
    if (!response.ok) throw new Error(data?.error||'Unified review failed');
    const d:UnifiedResult=data;
    const decision=d?.decision;
    if(d?.success!==true || d.mode!=='synthetic-unified-review'||d.dataSource!=='synthetic'||
        d.horizonMinutes!==120||typeof d.model!=='string'||!Number.isFinite(Date.parse(d.forecastStart))||
        !['baseline','optimized'].includes(d.selectedPolicy)||!Array.isArray(d.forecast)||
        d.forecast.length!==request.stations?.length||
        !d.forecast.every(f=>typeof f.stationId==='string'&&finite(f.predictedDemand)&&Array.isArray(f.points)&&f.points.length===8&&
            f.points.every(p=>finite(p.predictedDemand)&&p.predictedDemand>=0&&Number.isFinite(Date.parse(p.intervalStart))))||
        decision?.trialCount!==request.trials||!Array.isArray(decision.stationRisks)||
        !decision.stationRisks.every(s=>s&&typeof s.name==='string'&&typeof s.stationId==='string'&&finite(s.baseline?.riskScore)&&finite(s.candidate?.riskScore)&&
            finite(s.baseline?.initialCharged)&&finite(s.candidate?.initialCharged))||
        !Array.isArray(decision.alerts)||!decision.alerts.every(a=>typeof a.title==='string'&&finite(a.frequency))||
        !decision.benchmark?.baseline||!decision.benchmark?.optimized||
        !count(decision.benchmark.baseline.served)||!count(decision.benchmark.optimized.served)||
        decision.benchmark.trials!==request.trials||!count(decision.benchmark.regressed)||decision.benchmark.regressed>request.trials||
        !decision.recommendations?.network||!Array.isArray(decision.recommendations.network.transfers)||
        !count(decision.recommendations.network.transfersUsed)||decision.recommendations.network.transfersUsed>request.maxTransfers||
        !decision.recommendations.network.transfers.every(t=>t&&typeof t.fromStationId==='string'&&typeof t.toStationId==='string'&&count(t.batteries)&&t.batteries>0)||
        decision.recommendations.network.transfers.reduce((sum,t)=>sum+t.batteries,0)!==decision.recommendations.network.transfersUsed||
        !validCoordinate(d.routing?.origin)||!validRanking(d.routing?.baseline)||!validRanking(d.routing?.selected)||
        (request.routing.currentStationId!==null&&!['keep','reroute','no-alternative'].includes(d.routing?.evaluation?.action??''))||
        !Array.isArray(d.limitations)||!d.limitations.every(s=>typeof s==='string')) throw new Error('Invalid unified review response');
    return d;
}
