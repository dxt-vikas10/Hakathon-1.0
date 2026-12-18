import { createHash } from "node:crypto";
import { DigitalTwinEngine } from "../digitalTwin/engine.js";
import { DriverArrivalEngine } from "../digitalTwin/driver.js";
import { ScenarioSchedule } from "../digitalTwin/scenarios.js";
import { compareSimulations } from "../digitalTwin/metrics.js";
import { fetchSimulationForecasts } from "../digitalTwin/liveSimulation.js";
import { createOptimizationProblem } from "./problem.js";
import { optimizeAllocation } from "./allocator.js";

function operationalObjective(metrics) {
    return [
        metrics.arrived - metrics.served,
        metrics.expired,
        metrics.totalQueueMinutes
    ];
}

// Negative means the candidate improves on the reference.
function compareOperational(candidate, reference) {
    for (let i = 0; i < candidate.length; i++) {
        if (candidate[i] !== reference[i]) return Math.sign(candidate[i] - reference[i]);
    }
    return 0;
}

/** Generate arrivals once, from the same disruption-adjusted forecast. */
export function generateSharedArrivals(forecasts, seed) {
    const generator = new DriverArrivalEngine(seed);
    return forecasts.flatMap(forecast => generator.generateFromForecast(forecast, 0));
}

function runPolicy(stations, disruptions, seed, arrivals, minutes, captureStationHistory) {
    const engine = new DigitalTwinEngine({ stations, seed, disruptions });
    engine.scheduleArrivals(arrivals);
    return engine.run(minutes, { captureStationHistory });
}

export function evaluatePolicies({
    problem, plan, forecasts, disruptions, minutes, seed, captureStationHistory = false
}) {
    const arrivals = generateSharedArrivals(forecasts, seed);
    const baseline = runPolicy(problem.stations, disruptions, seed, arrivals, minutes, captureStationHistory);
    const optimized = runPolicy(
        plan.optimized.allocation.stations, disruptions, seed, arrivals, minutes, captureStationHistory
    );
    const comparison = compareSimulations(baseline, optimized);
    const reference = operationalObjective(comparison.reference);
    const candidate = operationalObjective(comparison.candidate);
    const order = compareOperational(candidate, reference);
    return {
        seed,
        arrivalCount: arrivals.length,
        arrivalScheduleHash: createHash("sha256")
            .update(JSON.stringify(arrivals)).digest("hex"),
        outcome: order < 0 ? "improved" : order > 0 ? "regressed" : "tied",
        preferredPolicy: order < 0 ? "optimized" : "baseline",
        baseline: comparison.reference,
        optimized: comparison.candidate,
        improvements: comparison.improvements,
        finalStations: { baseline: baseline.stations, optimized: optimized.stations },
        ...(captureStationHistory ? {
            stationHistory: { baseline: baseline.stationHistory, optimized: optimized.stationHistory }
        } : {})
    };
}

export function aggregateTrials(results) {
    const sums = policy => results.reduce((sum, result) => {
        const values = operationalObjective(result[policy]);
        return sum.map((value, i) => value + values[i]);
    }, [0, 0, 0]);
    const reference = sums("baseline");
    const candidate = sums("optimized");
    const totals = policy => {
        const metrics = results.map(result => result[policy]);
        const arrived = metrics.reduce((sum, m) => sum + m.arrived, 0);
        const served = metrics.reduce((sum, m) => sum + m.served, 0);
        return {
            arrived, served,
            fulfillmentRate: arrived ? served / arrived : null,
            expired: metrics.reduce((sum, m) => sum + m.expired, 0),
            totalQueueMinutes: metrics.reduce((sum, m) => sum + m.totalQueueMinutes, 0)
        };
    };
    return {
        trials: results.length,
        improved: results.filter(r => r.outcome === "improved").length,
        tied: results.filter(r => r.outcome === "tied").length,
        regressed: results.filter(r => r.outcome === "regressed").length,
        preferredPolicy: compareOperational(candidate, reference) < 0 ? "optimized" : "baseline",
        baseline: totals("baseline"),
        optimized: totals("optimized")
    };
}

/** Prepare a single validated forecast snapshot and initial virtual allocation. */
export async function prepareOptimizationExperiment({
    stations, minutes = 60, seed = 42, disruptions = [],
    maxTransfers = 3, forecastProvider
}) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
        throw new Error("Invalid random seed");
    }
    const problem = createOptimizationProblem(stations, { maxTransfers });
    // Validate the simulator configuration before contacting the ML service.
    new DigitalTwinEngine({ stations: problem.stations, seed, disruptions });
    const forecasts = await fetchSimulationForecasts(problem.stations, minutes, forecastProvider);
    const schedule = new ScenarioSchedule(new Map(problem.stations.map(s =>
        [s.id, { station: s }]
    )), disruptions);
    const adjusted = forecasts.map(forecast => schedule.adjustForecast(forecast, 0));
    const demandByStation = Object.fromEntries(adjusted.map(forecast => [
        forecast.station_id, forecast.total_predicted_demand
    ]));
    // Only forecast expectations determine the plan, not sampled arrivals.
    const plan = optimizeAllocation(problem, demandByStation);
    return { problem, forecasts, adjusted, demandByStation, plan };
}

/** Forecast-based candidate; paired synthetic simulations, not live operations. */
export async function runLiveOptimization({
    stations, minutes = 60, seed = 42, disruptions = [],
    maxTransfers = 3, trials = 3, forecastProvider
}) {
    if (!Number.isSafeInteger(trials) || trials < 1 || trials > 10) {
        throw new Error("Trials must be between 1 and 10");
    }
    const { problem, forecasts, adjusted, demandByStation, plan } =
        await prepareOptimizationExperiment({
            stations, minutes, seed, disruptions, maxTransfers, forecastProvider
        });
    const results = Array.from({ length: trials }, (_, i) => evaluatePolicies({
        problem, plan, forecasts: adjusted, disruptions, minutes,
        seed: (seed + i) >>> 0
    }));
    return {
        mode: "synthetic-paired-benchmark",
        horizonMinutes: minutes, seed, forecastStart: forecasts[0].forecast_start,
        dataSource: "synthetic", maxTransfers, disruptions,
        demandByStation, plan,
        primary: results[0],
        benchmark: aggregateTrials(results),
        trials: results.map(({ finalStations, ...result }) => result)
    };
}
