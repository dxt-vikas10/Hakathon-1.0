import test from "node:test";
import assert from "node:assert/strict";
import { createOptimizationProblem } from "../src/optimization/problem.js";
import { verifyTransferPlan } from "../src/optimization/constraints.js";
import { optimizeAllocation } from "../src/optimization/allocator.js";
import { runLiveOptimization } from "../src/optimization/evaluator.js";
import { createOptimizationApi } from "../src/optimization/optimizationApi.js";
import { createApp } from "../src/server.js";

const station = (id, charged, online = true) => ({
    id, name: id, capacity: 10, charged, depleted: 10 - charged, online,
    chargingSlots: 1, chargingMinutes: 60, maxWaitMinutes: 5
});
const stations = () => [station("S01", 8), station("S02", 2)];
const problem = () => createOptimizationProblem(stations(), { maxTransfers: 3 });
const transfer = (fromStationId, toStationId, batteries) => ({
    fromStationId, toStationId, batteries
});
function mockForecast(id, minutes, demand = id === "S01" ? 0 : 4) {
    const start = "2026-12-18T08:00:00+05:30";
    return {
        status: 200, data: {
            station_id: id, forecast_start: start, horizon_minutes: minutes,
            interval_minutes: 15, model: "mock", data_source: "synthetic",
            points: Array.from({length: minutes / 15}, (_, i) => ({
                interval_start: new Date(Date.parse(start) + i * 900000).toISOString(),
                predicted_demand: demand
            }))
        }
    };
}

test("transfer replay independently verifies allocation", () => {
    const p = problem();
    const plan = optimizeAllocation(p, { S01: 4, S02: 6 });
    const check = verifyTransferPlan(p, plan.transfers, plan.optimized.allocation);
    assert.equal(check.valid, true);
    assert.equal(check.transfersUsed, 3);
    assert.deepEqual(check.stations.map(s => s.charged), [5, 5]);
});

test("transfer replay rejects self, unknown and non-integer transfers", () => {
    for (const t of [transfer("S01", "S01", 1), transfer("S99", "S02", 1),
        transfer("S01", "S02", 0), transfer("S01", "S02", 1.5)]) {
        assert.throws(() => verifyTransferPlan(problem(), [t]));
    }
});

test("transfer replay enforces cumulative budget", () => {
    assert.throws(() => verifyTransferPlan(problem(), [
        transfer("S01", "S02", 2), transfer("S01", "S02", 2)
    ]), /budget/);
});

test("transfer replay rejects unavailable depleted inventory", () => {
    const p = createOptimizationProblem([station("S01", 8), station("S02", 10)]);
    assert.throws(() => verifyTransferPlan(p, [transfer("S01", "S02", 1)]), /inventory/);
});

test("transfer replay rejects offline and relay transfers", () => {
    const p = createOptimizationProblem([station("S01", 8), station("S02", 2, false)]);
    assert.throws(() => verifyTransferPlan(p, [transfer("S01", "S02", 1)]), /offline/);
    assert.throws(() => verifyTransferPlan(problem(), [
        transfer("S01", "S02", 1), transfer("S02", "S01", 1)
    ]), /circular/);
});

test("transfer replay catches mismatched candidate inventory", () => {
    const p = problem();
    const plan = optimizeAllocation(p, { S01: 4, S02: 6 });
    assert.throws(() => verifyTransferPlan(p, [], plan.optimized.allocation), /match/);
});

test("paired benchmark fetches once and is reproducible", async () => {
    let calls = 0;
    const options = { stations: stations(), minutes: 30, trials: 3, seed: 42,
        forecastProvider: (id, minutes) => { calls++; return mockForecast(id, minutes); } };
    const first = await runLiveOptimization(options);
    assert.equal(calls, 2);
    assert.deepEqual(first, await runLiveOptimization(options));
    assert.equal(first.benchmark.trials, 3);
    assert.equal(first.benchmark.improved + first.benchmark.tied + first.benchmark.regressed, 3);
    for (const trial of first.trials) {
        assert.equal(trial.baseline.arrived, trial.optimized.arrived);
        assert.equal(trial.arrivalCount, trial.baseline.arrived);
        assert.equal(trial.baseline.conservationPassed, true);
        assert.equal(trial.optimized.conservationPassed, true);
        assert.equal(trial.baseline.totalInventory, 20);
        assert.equal(trial.optimized.totalInventory, 20);
        assert.match(trial.arrivalScheduleHash, /^[a-f0-9]{64}$/);
    }
    assert.equal(first.plan.transfersUsed, 3);
    assert.ok(first.primary.optimized.served >= first.primary.baseline.served);
});

test("zero budget yields identical simulated metrics", async () => {
    const result = await runLiveOptimization({
        stations: stations(), minutes: 30, trials: 2, maxTransfers: 0,
        forecastProvider: mockForecast
    });
    assert.deepEqual(result.primary.baseline, result.primary.optimized);
    assert.equal(result.benchmark.tied, 2);
    assert.equal(result.benchmark.preferredPolicy, "baseline");
});

test("surge-adjusted forecasts are used for planning and paired trials", async () => {
    const result = await runLiveOptimization({
        stations: stations(), minutes: 30, trials: 1, forecastProvider: mockForecast,
        disruptions: [{ type: "demand-surge", stationId: "S02", startMinute: 0, endMinute: 15, factor: 2 }]
    });
    assert.equal(result.demandByStation.S02, 12);
    assert.equal(result.primary.baseline.arrived, result.primary.optimized.arrived);
});

test("a station outage is evaluated with identical driver counts", async () => {
    const result = await runLiveOptimization({
        stations: stations(), minutes: 30, trials: 1, forecastProvider: mockForecast,
        disruptions: [{ type: "station-outage", stationId: "S02", startMinute: 0, endMinute: 30 }]
    });
    assert.equal(result.primary.baseline.served, 0);
    assert.equal(result.primary.optimized.served, 0);
    assert.equal(result.primary.outcome, "tied");
    assert.equal(result.primary.preferredPolicy, "baseline");
});

test("zero forecast demand preserves meaningful null fulfillment rate", async () => {
    const result = await runLiveOptimization({
        stations: stations(), minutes: 30, trials: 1,
        forecastProvider: (id, minutes) => mockForecast(id, minutes, 0)
    });
    assert.equal(result.plan.transfersUsed, 0);
    assert.equal(result.benchmark.baseline.fulfillmentRate, null);
    assert.equal(result.benchmark.optimized.fulfillmentRate, null);
});

test("benchmark aggregates actual trial metrics including regressions", async () => {
    // The candidate can hurt service with delayed charging/outage even when
    // its static objective improves. Aggregate must report the observed results.
    const result = await runLiveOptimization({
        stations: stations(), minutes: 30, trials: 5, seed: 7,
        forecastProvider: (id, minutes) => mockForecast(id, minutes, id === "S01" ? 2 : 4),
        disruptions: [{ type: "station-outage", stationId: "S02", startMinute: 0, endMinute: 30 }]
    });
    assert.equal(result.benchmark.baseline.served,
        result.trials.reduce((sum, t) => sum + t.baseline.served, 0));
    assert.equal(result.benchmark.optimized.served,
        result.trials.reduce((sum, t) => sum + t.optimized.served, 0));
    assert.equal(result.benchmark.regressed, result.trials.filter(t => t.outcome === "regressed").length);
    assert.ok(result.benchmark.regressed > 0);
    assert.equal(result.benchmark.preferredPolicy, "baseline");
});

test("optimization REST API validates inputs before making ML calls", async () => {
    let calls = 0;
    const api = createOptimizationApi({ forecastProvider: (...args) => { calls++; return mockForecast(...args); } });
    for (const body of [{ maxTransfers: -1 }, { trials: 11 }, { minutes: 32 },
        { stations: [{ id: "unknown" }] }, { unexpected: true }]) {
        assert.equal((await api("POST", "/optimization/run", body)).status, 400);
    }
    assert.equal(calls, 0);
    assert.equal((await api("GET", "/optimization/run")).status, 405);
    assert.equal((await api("POST", "/optimization/missing")).status, 404);
});

test("optimization REST API maps unavailable and inconsistent forecasts", async () => {
    const unavailable = createOptimizationApi({ forecastProvider: () => { throw Error("offline"); } });
    assert.equal((await unavailable("POST", "/optimization/run", {})).status, 503);
    const invalid = createOptimizationApi({ forecastProvider: () => ({ status: 200, data: {} }) });
    assert.equal((await invalid("POST", "/optimization/run", {})).status, 502);
});

test("HTTP route supports success, malformed JSON and method errors", async t => {
    const app = createApp({
        db: {}, config: { host: "127.0.0.1", port: 0, corsOrigin: "*", autoTick: false },
        optimizationApi: createOptimizationApi({ forecastProvider: mockForecast })
    });
    const address = await app.start();
    t.after(() => app.stop());
    const url = `http://127.0.0.1:${address.port}/optimization/run`;
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: 30, trials: 1, stations: [{ id: "S01", charged: 8, depleted: 2 }, { id: "S02" }] }) });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.success, true);
    assert.equal(data.mode, "synthetic-paired-benchmark");
    assert.equal(data.benchmark.trials, 1);
    const malformed = await fetch(url, { method: "POST", body: "{" });
    assert.equal(malformed.status, 400);
    const wrongMethod = await fetch(url);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get("allow"), "POST");
});
