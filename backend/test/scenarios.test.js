import test from "node:test";
import assert from "node:assert/strict";

import {
    DigitalTwinEngine
} from "../src/digitalTwin/engine.js";


function createEngine(
    disruptions = [],
    overrides = {}
) {

    return new DigitalTwinEngine({

        seed: 42,

        stations: [{
            id: "S01",
            name: "Connaught Place",
            capacity: 10,
            charged: 4,
            depleted: 6,
            chargingSlots: 2,
            chargingMinutes: 5,
            maxWaitMinutes: 20,
            ...overrides
        }],

        disruptions
    });
}


function driver(id, minute = 0) {

    return {
        driverId: id,
        stationId: "S01",
        arrivalMinute: minute
    };
}


const forecast = {

    station_id: "S01",

    interval_minutes: 15,

    points: [
        { predicted_demand: 4 },
        { predicted_demand: 5 },
        { predicted_demand: 6 },
        { predicted_demand: 7 }
    ]
};


// TEST 1

test("Station outage activates at scheduled minute", () => {

    const engine = createEngine([{
        type: "station-outage",
        stationId: "S01",
        startMinute: 5,
        endMinute: 10
    }]);

    const result = engine.run(15);

    assert.equal(
        result.history[4].onlineStations, 1
    );

    assert.equal(
        result.history[5].onlineStations, 0
    );

    assert.equal(
        result.history[9].onlineStations, 0
    );

});


// TEST 2

test("Station automatically recovers after outage", () => {

    const engine = createEngine([{
        type: "station-outage",
        stationId: "S01",
        startMinute: 5,
        endMinute: 10
    }]);

    const result = engine.run(15);

    assert.equal(
        result.history[10].onlineStations, 1
    );

    assert.equal(
        result.stations[0].online, true
    );

});


// TEST 3

test("Waiting drivers are served after station recovery", () => {

    const engine = createEngine([{
        type: "station-outage",
        stationId: "S01",
        startMinute: 0,
        endMinute: 10
    }]);

    engine.scheduleArrivals([
        driver("D01")
    ]);

    const result = engine.run(11);

    assert.equal(result.metrics.served, 1);

    assert.equal(
        result.metrics.averageWaitMinutes, 10
    );

});


// TEST 4

test("Long outage causes request expiration", () => {

    const engine = createEngine([{
        type: "station-outage",
        stationId: "S01",
        startMinute: 0,
        endMinute: 30
    }]);

    engine.scheduleArrivals([
        driver("D01")
    ]);

    const result = engine.run(25);

    assert.equal(result.metrics.expired, 1);
    assert.equal(result.metrics.served, 0);

});


// TEST 5

test("Power interruption delays active charging jobs", () => {

    const engine = createEngine([{
        type: "power-outage",
        stationId: "S01",
        startMinute: 2,
        endMinute: 5
    }]);

    const result = engine.run(9);

    assert.equal(
        result.history[5].completedCharges, 0
    );

    assert.equal(
        result.history[7].completedCharges, 0
    );

    assert.equal(
        result.history[8].completedCharges, 2
    );

});


// TEST 6

test("Power interruption prevents new charging jobs", () => {

    const engine = createEngine([{
        type: "power-outage",
        stationId: "S01",
        startMinute: 0,
        endMinute: 10
    }]);

    const result = engine.run(10);

    assert.equal(result.metrics.charging, 0);
    assert.equal(result.metrics.completedCharges, 0);

});


// TEST 7

test("Demand surge adjusts expected demand", () => {

    const engine = createEngine([{
        type: "demand-surge",
        stationId: "S01",
        startMinute: 15,
        endMinute: 45,
        factor: 2
    }]);

    const adjusted =
        engine.scenarios.adjustForecast(forecast);

    assert.deepEqual(

        adjusted.points.map(
            point => point.predicted_demand
        ),

        [4, 10, 12, 7]

    );

    assert.equal(
        adjusted.total_predicted_demand, 33
    );

});


// TEST 8

test("Demand surge preserves original forecast", () => {

    const engine = createEngine([{
        type: "demand-surge",
        stationId: "S01",
        startMinute: 0,
        endMinute: 60,
        factor: 2
    }]);

    engine.scenarios.adjustForecast(forecast);

    assert.deepEqual(

        forecast.points.map(
            point => point.predicted_demand
        ),

        [4, 5, 6, 7]

    );

});


// TEST 9

test("Invalid disruption duration is rejected", () => {

    assert.throws(

        () => createEngine([{
            type: "station-outage",
            stationId: "S01",
            startMinute: 30,
            endMinute: 10
        }]),

        /Invalid disruption duration/

    );

});


// TEST 10

test("Unknown disruption station is rejected", () => {

    assert.throws(

        () => createEngine([{
            type: "power-outage",
            stationId: "S99",
            startMinute: 0,
            endMinute: 10
        }]),

        /Invalid disruption/

    );

});


// TEST 11

test("Disruptions preserve battery inventory", () => {

    const engine = createEngine([

        {
            type: "station-outage",
            stationId: "S01",
            startMinute: 5,
            endMinute: 15
        },

        {
            type: "power-outage",
            stationId: "S01",
            startMinute: 20,
            endMinute: 35
        }

    ]);

    engine.scheduleForecast(forecast);

    const result = engine.run(60);

    for (const state of result.history) {

        assert.equal(state.totalInventory, 10);

        assert.equal(
            state.arrived,
            state.served +
            state.expired +
            state.waiting
        );

    }

});


// TEST 12

test("Overlapping outages do not restore station early", () => {

    const engine = createEngine([

        {
            type: "station-outage",
            stationId: "S01",
            startMinute: 0,
            endMinute: 10
        },

        {
            type: "station-outage",
            stationId: "S01",
            startMinute: 5,
            endMinute: 20
        }

    ]);

    const result = engine.run(21);

    assert.equal(
        result.history[10].onlineStations, 0
    );

    assert.equal(
        result.history[19].onlineStations, 0
    );

    assert.equal(
        result.history[20].onlineStations, 1
    );

});


// TEST 13

test("Initially offline station remains offline", () => {

    const engine = createEngine(
        [],
        { online: false }
    );

    const result = engine.run(10);

    assert.equal(result.metrics.onlineStations, 0);

});


// TEST 14

test("Misaligned demand surge is rejected", () => {

    const engine = createEngine([{
        type: "demand-surge",
        stationId: "S01",
        startMinute: 5,
        endMinute: 20,
        factor: 2
    }]);

    assert.throws(

        () => engine.scheduleForecast(forecast),

        /Demand surge must align/

    );

});