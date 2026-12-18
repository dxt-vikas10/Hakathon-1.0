import { prepareOptimizationExperiment, evaluatePolicies, aggregateTrials } from "../optimization/evaluator.js";
import { summarizeStationRisks } from "./risk.js";
import { buildRiskAlerts } from "./alerts.js";
import { createRecommendations } from "./recommendations.js";

/** Forecast-conditional risk review with identical demand samples per policy. */
export async function runDecisionIntelligence({
    stations, minutes = 60, seed = 42, disruptions = [],
    maxTransfers = 3, trials = 10, queueThreshold = 2, forecastProvider
}) {
    if (!Number.isSafeInteger(trials) || trials < 1 || trials > 10) {
        throw new Error("Trials must be between 1 and 10");
    }
    if (!Number.isSafeInteger(queueThreshold) || queueThreshold < 1 || queueThreshold > 100) {
        throw new Error("Invalid queue threshold");
    }
    const experiment = await prepareOptimizationExperiment({
            stations, minutes, seed, disruptions, maxTransfers, forecastProvider
        });
    return reviewPreparedExperiment({minutes, seed, disruptions, maxTransfers, trials, queueThreshold}, experiment);
}

// Reuse the exact prepared forecast and allocation when composing a larger workflow.
export function reviewPreparedExperiment({minutes, seed, disruptions, maxTransfers, trials, queueThreshold},
    {problem, forecasts, adjusted, demandByStation, plan}) {
    const results = Array.from({ length: trials }, (_, index) => evaluatePolicies({
        problem, plan, forecasts: adjusted, disruptions, minutes,
        seed: (seed + index) >>> 0, captureStationHistory: true
    }));
    const baseline = summarizeStationRisks(
        problem.stations, results.map(r => r.stationHistory.baseline), { queueThreshold }
    );
    const candidate = summarizeStationRisks(
        plan.optimized.allocation.stations,
        results.map(r => r.stationHistory.optimized), { queueThreshold }
    );
    const candidateById = new Map(candidate.map(s => [s.stationId, s]));
    const stationRisks = baseline.map(s => ({
        stationId: s.stationId, name: s.name,
        predictedDemand: demandByStation[s.stationId],
        baseline: s, candidate: candidateById.get(s.stationId)
    }));
    const alerts = buildRiskAlerts(baseline, { queueThreshold });
    const benchmark = aggregateTrials(results);
    const recommendations = createRecommendations(alerts, plan, benchmark, stationRisks);

    return {
        mode: "synthetic-decision-review", dataSource: "synthetic",
        horizonMinutes: minutes, forecastStart: forecasts[0].forecast_start, seed,
        trialCount: trials, queueThreshold, maxTransfers, disruptions,
        methodology: {
            observation: "end-of-minute",
            riskMeasure: "empirical-event-frequency",
            score: "round(100 * maximum event frequency)",
            calibrated: false,
            thresholds: {
                critical: "frequency >= 0.8 and earliest observed minute <= 15",
                high: "frequency >= 0.6 otherwise",
                medium: "frequency >= 0.3 otherwise",
                low: "positive frequency below 0.3"
            }
        },
        stationRisks, alerts, recommendations, benchmark,
        allocations: {
            baseline: plan.baseline.allocation.stations,
            candidate: plan.optimized.allocation.stations
        },
        // Compact evidence; internal station histories and driver IDs stay server-side.
        trials: results.map(r => ({
            seed: r.seed, arrivalCount: r.arrivalCount, arrivalScheduleHash: r.arrivalScheduleHash,
            outcome: r.outcome,
            baselineServed: r.baseline.served, candidateServed: r.optimized.served,
            conservationPassed: r.baseline.conservationPassed && r.optimized.conservationPassed
        })),
        plan: {
            transfers: plan.transfers, transfersUsed: plan.transfersUsed,
            improvement: plan.improvement
        }
    };
}
