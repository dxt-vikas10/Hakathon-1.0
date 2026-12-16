import test from "node:test";
import assert from "node:assert/strict";

import {
    SeededRandom,
    samplePoisson,
    DriverArrivalEngine
} from "../src/digitalTwin/driver.js";


const sampleForecast = {

    station_id: "S01",

    interval_minutes: 15,

    points: [
        { predicted_demand: 1.65 },
        { predicted_demand: 1.83 },
        { predicted_demand: 1.90 },
        { predicted_demand: 2.05 }
    ]

};


// TEST 1

test("Random generator is reproducible", () => {

    const a = new SeededRandom(42);
    const b = new SeededRandom(42);

    for (let i = 0; i < 100; i++) {

        assert.equal(a.next(), b.next());

    }

});


// TEST 2

test("Random values remain within valid range", () => {

    const random = new SeededRandom(42);

    for (let i = 0; i < 1000; i++) {

        const value = random.next();

        assert.ok(value >= 0);
        assert.ok(value < 1);

    }

});


// TEST 3

test("Zero demand produces zero arrivals", () => {

    const engine = new DriverArrivalEngine();

    const arrivals = engine.generateInterval({

        stationId: "S01",
        expectedDemand: 0,
        startMinute: 0

    });

    assert.equal(arrivals.length, 0);

});


// TEST 4

test("Driver arrival minutes stay inside interval", () => {

    const engine = new DriverArrivalEngine();

    const arrivals = engine.generateInterval({

        stationId: "S01",
        expectedDemand: 20,
        startMinute: 30,
        intervalMinutes: 15

    });

    assert.ok(arrivals.length > 0);

    for (const driver of arrivals) {

        assert.ok(driver.arrivalMinute >= 30);
        assert.ok(driver.arrivalMinute < 45);

        assert.equal(driver.stationId, "S01");
        assert.equal(driver.status, "scheduled");

    }

});


// TEST 5

test("Driver identifiers are unique", () => {

    const engine = new DriverArrivalEngine();

    const first = engine.generateInterval({

        stationId: "S01",
        expectedDemand: 20,
        startMinute: 0

    });

    const second = engine.generateInterval({

        stationId: "S02",
        expectedDemand: 20,
        startMinute: 15

    });

    const all = [...first, ...second];

    assert.ok(all.length > 0);

    const ids = new Set(
        all.map(driver => driver.driverId)
    );

    assert.equal(ids.size, all.length);

});


// TEST 6

test("Identical seeds reproduce arrival schedules", () => {

    const a = new DriverArrivalEngine(42);
    const b = new DriverArrivalEngine(42);

    assert.deepEqual(
        a.generateFromForecast(sampleForecast),
        b.generateFromForecast(sampleForecast)
    );

});


// TEST 7

test("Forecast generates sorted driver events", () => {

    const engine = new DriverArrivalEngine();

    const arrivals = engine.generateFromForecast(
        sampleForecast
    );

    assert.ok(arrivals.length > 0);

    for (let i = 0; i < arrivals.length; i++) {

        assert.ok(
            arrivals[i].arrivalMinute >= 0
        );

        assert.ok(
            arrivals[i].arrivalMinute < 60
        );

        if (i > 0) {

            assert.ok(
                arrivals[i].arrivalMinute >=
                arrivals[i - 1].arrivalMinute
            );

        }

    }

});


// TEST 8

test("Poisson sampler rejects invalid demand", () => {

    const random = new SeededRandom();

    for (const value of [-5, NaN, Infinity, 101]) {

        assert.throws(

            () => samplePoisson(value, random),

            /Invalid expected demand/

        );

    }

});


// TEST 9

test("Average sampled demand approaches expected demand", () => {

    const random = new SeededRandom(42);

    let total = 0;

    const samples = 10000;

    for (let i = 0; i < samples; i++) {

        total += samplePoisson(5, random);

    }

    const average = total / samples;

    assert.ok(
        Math.abs(average - 5) < 0.2
    );

});


// TEST 10

test("Forecast supports simulation time offsets", () => {

    const engine = new DriverArrivalEngine();

    const arrivals = engine.generateFromForecast(
        sampleForecast,
        120
    );

    assert.ok(arrivals.length > 0);

    for (const driver of arrivals) {

        assert.ok(driver.arrivalMinute >= 120);
        assert.ok(driver.arrivalMinute < 180);

    }

});