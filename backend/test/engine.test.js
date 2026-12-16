import test from "node:test";
import assert from "node:assert/strict";

import {
    DigitalTwinEngine
} from "../src/digitalTwin/engine.js";


function stationConfig(overrides = {}) {

    return {
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 4,
        depleted: 6,
        chargingSlots: 2,
        chargingMinutes: 10,
        maxWaitMinutes: 20,
        ...overrides
    };
}


function driver(
    id,
    minute = 0,
    stationId = "S01"
) {

    return {
        driverId: id,
        stationId,
        arrivalMinute: minute,
        status: "scheduled"
    };
}


const forecast = {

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

test("Engine initializes the virtual network", () => {

    const engine = new DigitalTwinEngine({
        stations: [
            stationConfig()
        ]
    });

    const result = engine.getResult();

    assert.equal(result.metrics.totalStations, 1);
    assert.equal(result.metrics.charged, 4);
    assert.equal(result.metrics.totalInventory, 10);

});


// TEST 2

test("Simulation advances the clock correctly", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    const result = engine.run(60);

    assert.equal(result.clock.currentMinute, 60);
    assert.equal(result.clock.running, false);
    assert.equal(result.history.length, 60);

});


// TEST 3

test("Engine processes immediate driver arrivals", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    engine.scheduleArrivals([
        driver("D01"),
        driver("D02")
    ]);

    const result = engine.run(1);

    assert.equal(result.metrics.arrived, 2);
    assert.equal(result.metrics.served, 2);
    assert.equal(result.metrics.waiting, 0);
    assert.equal(result.metrics.averageWaitMinutes, 0);

});


// TEST 4

test("Charging completion serves waiting drivers", () => {

    const engine = new DigitalTwinEngine({
        stations: [
            stationConfig({
                charged: 0,
                depleted: 10
            })
        ]
    });

    engine.scheduleArrivals([
        driver("D01")
    ]);

    const result = engine.run(11);

    assert.equal(result.metrics.served, 1);
    assert.equal(result.metrics.averageWaitMinutes, 10);
    assert.equal(result.metrics.expired, 0);

});


// TEST 5

test("Engine expires requests after waiting limit", () => {

    const engine = new DigitalTwinEngine({
        stations: [
            stationConfig({
                charged: 0,
                depleted: 10,
                chargingMinutes: 30
            })
        ]
    });

    engine.scheduleArrivals([
        driver("D01")
    ]);

    const result = engine.run(21);

    assert.equal(result.metrics.expired, 1);
    assert.equal(result.metrics.served, 0);
    assert.equal(result.metrics.waiting, 0);

});


// TEST 6

test("Network supports multiple stations", () => {

    const engine = new DigitalTwinEngine({

        stations: [

            stationConfig(),

            stationConfig({
                id: "S02",
                name: "Karol Bagh",
                charged: 6,
                depleted: 4
            })

        ]
    });

    engine.scheduleArrivals([
        driver("D01", 0, "S01"),
        driver("D02", 0, "S02")
    ]);

    const result = engine.run(1);

    assert.equal(result.metrics.totalStations, 2);
    assert.equal(result.metrics.served, 2);
    assert.equal(result.metrics.totalInventory, 20);

    assert.equal(
        result.stations[0].completedSwaps,
        1
    );

    assert.equal(
        result.stations[1].completedSwaps,
        1
    );

});


// TEST 7

test("Identical seeds reproduce complete simulations", () => {

    const a = new DigitalTwinEngine({
        stations: [stationConfig()],
        seed: 42
    });

    const b = new DigitalTwinEngine({
        stations: [stationConfig()],
        seed: 42
    });

    a.scheduleForecast(forecast);
    b.scheduleForecast(forecast);

    assert.deepEqual(
        a.run(60),
        b.run(60)
    );

});


// TEST 8

test("Battery conservation holds throughout simulation", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    engine.scheduleForecast(forecast);

    const result = engine.run(60);

    for (const state of result.history) {

        assert.equal(
            state.totalInventory,
            10
        );

        assert.ok(state.charged >= 0);
        assert.ok(state.depleted >= 0);
        assert.ok(state.charging >= 0);

    }

});


// TEST 9

test("Driver conservation holds throughout simulation", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    engine.scheduleForecast(forecast);

    const result = engine.run(60);

    for (const state of result.history) {

        assert.equal(

            state.arrived,

            state.served +
            state.expired +
            state.waiting

        );

        assert.equal(

            state.scheduledDrivers,

            state.arrived +
            state.pendingArrivals

        );
    }

});


// TEST 10

test("Future arrivals remain pending", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    engine.scheduleArrivals([
        driver("D01", 0),
        driver("D02", 60)
    ]);

    const result = engine.run(60);

    assert.equal(result.metrics.arrived, 1);
    assert.equal(result.metrics.pendingArrivals, 1);

});


// TEST 11

test("Engine rejects duplicate driver identifiers", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    assert.throws(

        () => engine.scheduleArrivals([
            driver("D01"),
            driver("D01")
        ]),

        /Duplicate driver ID/

    );

    assert.equal(
        engine.getMetrics().scheduledDrivers,
        0
    );

});


// TEST 12

test("Engine rejects invalid simulation durations", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    for (const value of [0, -1, 1.5, 1441]) {

        assert.throws(

            () => engine.run(value),

            /Invalid simulation duration/

        );

    }

});


// TEST 13

test("Engine prevents accidental repeated runs", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    engine.run(10);

    assert.throws(

        () => engine.run(10),

        /Simulation already started/

    );

});


// TEST 14

test("Engine rejects arrivals for unknown stations", () => {

    const engine = new DigitalTwinEngine({
        stations: [stationConfig()]
    });

    assert.throws(

        () => engine.scheduleArrivals([
            driver("D01", 0, "S99")
        ]),

        /Invalid driver arrival/

    );

});