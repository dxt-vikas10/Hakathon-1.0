import { getMLForecast } from '../mlClient.js';
import { validateDecisionRequest } from '../decisionIntelligence/api.js';
import { reviewPreparedExperiment } from '../decisionIntelligence/service.js';
import { prepareOptimizationExperiment } from '../optimization/evaluator.js';
import { validateRoutingRequest } from '../routing/api.js';
import { checkStation, decideReroute, rankCandidates, HORIZON } from '../routing/engine.js';

function rankAllocation(stations, forecasts, risks, route, disruptions, start) {
    const checked = stations.map(station => checkStation({
        ...station, queue: 0,
        online: station.online && !disruptions.some(d => d.type === 'station-outage' &&
            d.stationId === station.id && d.startMinute === 0)
    }, route.origin, route.radiusKm, route.maxQueueMinutes));
    const ranked = rankCandidates(checked.filter(item => item.station), forecasts, start)
        .map(candidate => ({...candidate, simulatedRisk: risks.get(candidate.stationId)}));
    return {
        recommended: ranked[0] ?? null,
        alternatives: ranked.slice(1),
        excluded: checked.filter(item => !item.station)
    };
}

export function createUnifiedApi({forecastProvider = getMLForecast, now = Date.now} = {}) {
    return async (method, path, body = {}) => {
        if (path !== '/intelligence/review') return {status:404,data:{error:'Intelligence route not found'}};
        if (method !== 'POST') return {status:405,allow:'POST',data:{error:'Method not allowed'}};
        let options, route, currentStationId;
        try {
            if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Request body must be an object');
            const {routing, ...decision} = body;
            if (decision.minutes !== undefined && decision.minutes !== HORIZON) throw new Error('Unified review uses a 120-minute horizon');
            options = validateDecisionRequest({...decision, minutes:HORIZON});
            if (!routing || typeof routing !== 'object' || Array.isArray(routing)) throw new Error('Routing criteria required');
            if (Object.keys(routing).some(key=>!['origin','radiusKm','maxQueueMinutes','currentStationId'].includes(key))) throw new Error('Unsupported routing field');
            route = validateRoutingRequest(routing, false, now());
            currentStationId = routing.currentStationId ?? null;
            if (currentStationId !== null && !options.stations.some(s=>s.id===currentStationId)) throw new Error('Current destination must be a virtual station');
        } catch (error) {
            return {status:400,data:{error:error.message}};
        }
        try {
            // One forecast per station, one common window, one paired experiment.
            const prepared = await prepareOptimizationExperiment({...options,forecastProvider});
            const start = Date.parse(prepared.forecasts[0].forecast_start);
            if (Math.abs(start-now()) > 15*60_000 ||
                prepared.forecasts.some(f=>f.data_source!=='synthetic' || typeof f.model!=='string' ||
                    f.model!==prepared.forecasts[0].model)) {
                return {status:502,data:{error:'Forecasts must be fresh, synthetic, and from the same model'}};
            }
            const decision = reviewPreparedExperiment(options, prepared);
            const forecasts = new Map(prepared.adjusted.map(f=>[f.station_id,f]));
            const selectedPolicy = decision.recommendations.network.action === 'review-virtual-redistribution' ? 'optimized' : 'baseline';
            const baselineRisks = new Map(decision.stationRisks.map(s=>[s.stationId,s.baseline.riskScore]));
            const chosenRisks = new Map(decision.stationRisks.map(s=>[s.stationId,
                selectedPolicy==='optimized'?s.candidate.riskScore:s.baseline.riskScore]));
            const baseline = rankAllocation(prepared.problem.stations, forecasts, baselineRisks, route, options.disruptions, start);
            const selectedStations = selectedPolicy==='optimized'
                ? prepared.plan.optimized.allocation.stations : prepared.problem.stations;
            const selected = rankAllocation(selectedStations, forecasts, chosenRisks, route, options.disruptions, start);
            const evaluation = currentStationId===null ? null : decideReroute(
                [selected.recommended,...selected.alternatives].filter(Boolean),
                {stationId:currentStationId,rerouteCount:0,lastRerouteAt:null},start);
            return {status:200,data:{
                success:true,mode:'synthetic-unified-review',dataSource:'synthetic',
                forecastStart:decision.forecastStart,horizonMinutes:HORIZON,model:prepared.forecasts[0].model,
                selectedPolicy,decision,
                forecast:prepared.adjusted.map(f=>({stationId:f.station_id,predictedDemand:f.total_predicted_demand,
                    points:f.points.map(p=>({intervalStart:p.interval_start,predictedDemand:p.predicted_demand}))})),
                routing:{scope:'virtual-initial-allocation',origin:route.origin,baseline,selected,evaluation},
                limitations:[
                    'Virtual S01/S02 scenario, not the live network. No inventory writes or reservations.',
                    'Only initial battery exchange was evaluated in paired trials; routing impact was not simulated.',
                    'Routing is a minute-zero advisory using initial queue zero, current outage state and adjusted demand; not a road ETA or battery range guarantee. Later outages and charging are not modeled in the route score.',
                    'Risk scores are empirical synthetic trial frequencies, not calibrated probabilities. Routing cost uses its existing heuristic; the empirical risk score is shown separately.'
                ]
            }};
        } catch (error) {
            if (/^ML service request failed|^ML forecast failed/.test(error.message)) return {status:503,data:{error:'ML forecast service unavailable'}};
            if (/^Invalid forecast|^Forecast time windows/.test(error.message)) return {status:502,data:{error:'Invalid or inconsistent ML forecast'}};
            if (/^Invalid adjusted demand|^Demand surge must align/.test(error.message)) return {status:400,data:{error:'Invalid combined disruption demand'}};
            return {status:500,data:{error:'Unified intelligence review failed'}};
        }
    };
}
