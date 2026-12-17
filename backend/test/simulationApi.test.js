import test, { before, after } from "node:test";

import assert from "node:assert/strict";

import { createApp } from "../src/server.js";

import {
    createSimulationApi
} from "../src/digitalTwin/simulationApi.js";


let app;

let baseUrl;

let mlAvailable = true;


// Mock ML service

async function forecastProvider(stationId, minutes) {

    if (!mlAvailable) {
        throw new Error("Connection refused");
    }

    const start = "2026-12-18T10:00:00+05:30";

    const startTime = Date.parse(start);

    const points = [];

    for (let i = 0; i < minutes / 15; i++) {

        points.push({

            interval_start: new Date(
                startTime + i * 15 * 60_000
            ).toISOString(),

            predicted_demand: 3

        });

    }

    return {

        status: 200,

        data: {

            station_id: stationId,

            model: "Random Forest",

            data_source: "synthetic",

            forecast_start: start,

            horizon_minutes: minutes,

            interval_minutes: 15,

            total_predicted_demand:
                points.length * 3,

            points

        }

    };

}


async function healthProvider() {

    return {

        status: mlAvailable ? 200 : 503,

        data: {

            model_loaded: mlAvailable,

            model: "Random Forest"

        }

    };

}


// Start isolated HTTP test server

before(async () => {

    const simulationApi = createSimulationApi({

        forecastProvider,

        healthProvider

    });

    app = createApp({

        db: {},

        config: {

            host: "127.0.0.1",

            port: 0,

            corsOrigin: "*",

            autoTick: false

        },

        simulationApi

    });

    const address = await app.start();

    baseUrl =
        `http://127.0.0.1:${address.port}`;

});


after(async () => {

    if (app) {
        await app.stop();
    }

});


// HTTP request helpers

async function get(path) {

    const response = await fetch(
        `${baseUrl}${path}`
    );

    return {

        status: response.status,

        data: await response.json()

    };

}


async function post(path, body) {

    const response = await fetch(
        `${baseUrl}${path}`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        }
    );

    return {

        status: response.status,

        data: await response.json()

    };

}


// TEST 1

test("Simulation health reports readiness", async () => {

    const result = await get("/simulation/health");

    assert.equal(result.status, 200);

    assert.equal(result.data.engineReady, true);

    assert.equal(result.data.mlServiceReady, true);

});


// TEST 2

test("Simulation health reports unavailable ML service", async () => {

    mlAvailable = false;

    try {

        const result = await get("/simulation/health");

        assert.equal(result.status, 503);

        assert.equal(result.data.mlServiceReady, false);

    } finally {

        mlAvailable = true;

    }

});


// TEST 3

test("Simulation API returns default stations", async () => {

    const result = await get("/simulation/stations");

    assert.equal(result.status, 200);

    assert.equal(result.data.count, 2);

    assert.equal(result.data.stations[0].id, "S01");

});


// TEST 4

test("Simulation API returns supported scenarios", async () => {

    const result = await get("/simulation/scenarios");

    assert.equal(result.status, 200);

    assert.equal(result.data.scenarios.length, 3);

    assert.deepEqual(

        result.data.supportedHorizons,

        [30, 60, 120]

    );

});


// TEST 5

test("Simulation API executes a live simulation", async () => {

    const result = await post("/simulation/run", {});

    assert.equal(result.status, 200);

    assert.equal(result.data.success, true);

    assert.equal(result.data.mode, "ml-driven");

    assert.equal(result.data.horizonMinutes, 60);

    assert.equal(result.data.forecasts.length, 2);

    assert.equal(

        result.data.advancedMetrics.conservationPassed,

        true

    );

});


// TEST 6

test("Simulation API supports custom station configurations", async () => {

    const result = await post("/simulation/run", {

        minutes: 30,

        seed: 42,

        stations: [

            {
                id: "S01",
                charged: 8,
                depleted: 2
            }

        ]

    });

    assert.equal(result.status, 200);

    assert.equal(result.data.horizonMinutes, 30);

    assert.equal(

        result.data.advancedMetrics.totalStations,

        1

    );

    assert.equal(

        result.data.advancedMetrics.totalInventory,

        10

    );

});


// TEST 7

test("Simulation API supports station outages", async () => {

    const result = await post("/simulation/run", {

        minutes: 60,

        disruptions: [

            {
                type: "station-outage",
                stationId: "S01",
                startMinute: 10,
                endMinute: 20
            }

        ]

    });

    assert.equal(result.status, 200);

    assert.equal(

        result.data.advancedMetrics.offlineStationMinutes,

        10

    );

});


// TEST 8

test("Simulation API rejects unsupported horizons", async () => {

    const result = await post("/simulation/run", {

        minutes: 45

    });

    assert.equal(result.status, 400);

});


// TEST 9

test("Simulation API rejects unknown stations", async () => {

    const result = await post("/simulation/run", {

        stations: [

            { id: "S99" }

        ]

    });

    assert.equal(result.status, 400);

});


// TEST 10

test("Simulation API rejects excessive inventory", async () => {

    const result = await post("/simulation/run", {

        stations: [

            {
                id: "S01",
                capacity: 10,
                charged: 9,
                depleted: 9
            }

        ]

    });

    assert.equal(result.status, 400);

});


// TEST 11

test("Simulation API rejects misaligned demand surges", async () => {

    const result = await post("/simulation/run", {

        disruptions: [

            {
                type: "demand-surge",
                stationId: "S01",
                startMinute: 5,
                endMinute: 25,
                factor: 2
            }

        ]

    });

    assert.equal(result.status, 400);

});


// TEST 12

test("Simulation API rejects malformed JSON", async () => {

    const response = await fetch(

        `${baseUrl}/simulation/run`,

        {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: "{invalid_json"

        }

    );

    assert.equal(response.status, 400);

});


// TEST 13

test("Simulation API rejects unsupported HTTP methods", async () => {

    const response = await fetch(

        `${baseUrl}/simulation/run`

    );

    assert.equal(response.status, 405);

    assert.equal(response.headers.get("allow"), "POST");

});


// TEST 14

test("Simulation API handles ML service failure", async () => {

    mlAvailable = false;

    try {

        const result = await post(

            "/simulation/run",

            {}

        );

        assert.equal(result.status, 503);

    } finally {

        mlAvailable = true;

    }

});