import test from "node:test";

import assert from "node:assert/strict";

import {
    runLiveSimulation,
    validateForecast
} from "../src/digitalTwin/liveSimulation.js";


// Virtual test network

const stations = [

    {
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 4,
        depleted: 6,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20
    },

    {
        id: "S02",
        name: "Karol Bagh",
        capacity: 10,
        charged: 2,
        depleted: 8,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20
    }

];


// Generate a mock ML response

function createForecast(

    stationId,

    minutes,

    demand = 3,

    start = "2026-12-14T10:00:00+05:30"

) {

    const points = [];

    const startTime = Date.parse(start);


    for (let i = 0; i < minutes / 15; i++) {

        const timestamp = new Date(
            startTime + i * 15 * 60_000
        ).toISOString();


        points.push({

            interval_start: timestamp,

            predicted_demand: demand

        });

    }


    return {

        station_id: stationId,

        model: "Random Forest",

        data_source: "synthetic",

        forecast_start: start,

        horizon_minutes: minutes,

        interval_minutes: 15,

        total_predicted_demand:
            demand * points.length,

        points

    };

}


// Mock provider avoids requiring a running Python server

async function mockForecastProvider(
    stationId,
    minutes
) {

    return {

        status: 200,

        data: createForecast(
            stationId,
            minutes
        )

    };

}


// TEST 1

test("Live simulation retrieves forecasts for all stations", async () => {

    const requestedStations = [];


    const result = await runLiveSimulation({

        stations,

        minutes: 60,

        forecastProvider: async (id, minutes) => {

            requestedStations.push(id);

            return mockForecastProvider(id, minutes);

        }

    });


    assert.deepEqual(

        requestedStations.sort(),

        ["S01", "S02"]

    );

    assert.equal(result.forecasts.length, 2);

    assert.equal(result.horizonMinutes, 60);

    assert.equal(
        result.simulation.clock.currentMinute,
        60
    );

    assert.equal(
        result.advancedMetrics.conservationPassed,
        true
    );

});


// TEST 2

test("Live simulations are reproducible", async () => {

    const options = {

        stations,

        minutes: 60,

        seed: 42,

        forecastProvider: mockForecastProvider

    };


    const first = await runLiveSimulation(options);

    const second = await runLiveSimulation(options);


    assert.deepEqual(first, second);

});


// TEST 3

test("Zero predicted demand generates zero arrivals", async () => {

    const result = await runLiveSimulation({

        stations,

        minutes: 30,

        forecastProvider: async (id, minutes) => ({

            status: 200,

            data: createForecast(
                id,
                minutes,
                0
            )

        })

    });


    assert.equal(
        result.advancedMetrics.arrived,
        0
    );

    assert.equal(
        result.advancedMetrics.served,
        0
    );

    assert.equal(
        result.advancedMetrics.fulfillmentRate,
        null
    );

});


// TEST 4

test("Live simulation rejects unsuccessful HTTP responses", async () => {

    await assert.rejects(

        () => runLiveSimulation({

            stations,

            forecastProvider: async () => ({

                status: 503,

                data: {
                    detail: "Service unavailable"
                }

            })

        }),

        /ML forecast failed/

    );

});


// TEST 5

test("Live simulation handles ML connection errors", async () => {

    await assert.rejects(

        () => runLiveSimulation({

            stations,

            forecastProvider: async () => {

                throw new Error("Connection refused");

            }

        }),

        /ML service request failed/

    );

});


// TEST 6

test("Forecast validation rejects negative demand", () => {

    const forecast = createForecast(
        "S01",
        60,
        -5
    );


    assert.throws(

        () => validateForecast(
            forecast,
            "S01",
            60
        ),

        /Invalid demand/

    );

});


// TEST 7

test("Forecast validation rejects incorrect station identifiers", () => {

    const forecast = createForecast(
        "S02",
        60
    );


    assert.throws(

        () => validateForecast(
            forecast,
            "S01",
            60
        ),

        /Station identifier mismatch/

    );

});


// TEST 8

test("Live simulation rejects mismatched forecast windows", async () => {

    await assert.rejects(

        () => runLiveSimulation({

            stations,

            minutes: 60,

            forecastProvider: async (id, minutes) => ({

                status: 200,

                data: createForecast(

                    id,

                    minutes,

                    3,

                    id === "S01"

                        ? "2026-12-14T10:00:00+05:30"

                        : "2026-12-14T10:15:00+05:30"

                )

            })

        }),

        /Forecast time windows do not match/

    );

});


// TEST 9

test("Forecast validation rejects incorrect interval timestamps", () => {

    const forecast = createForecast(
        "S01",
        60
    );


    forecast.points[1].interval_start =
        forecast.points[0].interval_start;


    assert.throws(

        () => validateForecast(
            forecast,
            "S01",
            60
        ),

        /Incorrect timestamp/

    );

});


// TEST 10

test("Live simulation rejects unsupported horizons", async () => {

    await assert.rejects(

        () => runLiveSimulation({

            stations,

            minutes: 45,

            forecastProvider: mockForecastProvider

        }),

        /Supported simulation horizons/

    );

});