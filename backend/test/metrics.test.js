import test from "node:test";

import assert from "node:assert/strict";

import {
    DigitalTwinEngine
} from "../src/digitalTwin/engine.js";

import {

    summarizeSimulation,
    compareSimulations

} from "../src/digitalTwin/metrics.js";


// Create reproducible test scenarios

function runSimulation({

    disruptions = [],

    arrivals = [],

    duration = 4,

    overrides = {}

} = {}) {

    const engine = new DigitalTwinEngine({

        seed: 42,

        stations: [{

            id: "S01",

            name: "Connaught Place",

            capacity: 4,

            charged: 1,

            depleted: 3,

            chargingSlots: 1,

            chargingMinutes: 2,

            maxWaitMinutes: 3,

            ...overrides

        }],

        disruptions

    });

    engine.scheduleArrivals(arrivals);

    return engine.run(duration);

}


function driver(id, minute = 0) {

    return {

        driverId: id,

        stationId: "S01",

        arrivalMinute: minute

    };

}


const arrivals = [

    driver("D01", 0),

    driver("D02", 0),

    driver("D03", 1),

    driver("D04", 3)

];


// TEST 1

test("Metrics calculate driver fulfillment", () => {

    const result = runSimulation({ arrivals });

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.arrived, 4);

    assert.equal(metrics.served, 2);

    assert.equal(metrics.waiting, 2);

    assert.equal(metrics.fulfillmentRate, 0.5);

    assert.equal(metrics.pendingQueueRate, 0.5);

});


// TEST 2

test("Zero demand produces undefined service rates", () => {

    const result = runSimulation();

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.arrived, 0);

    assert.equal(metrics.fulfillmentRate, null);

    assert.equal(metrics.expiredRequestRate, null);

    assert.equal(metrics.averageWaitMinutes, null);

});


// TEST 3

test("Metrics calculate station uptime", () => {

    const result = runSimulation({

        disruptions: [{

            type: "station-outage",

            stationId: "S01",

            startMinute: 1,

            endMinute: 3

        }]

    });

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.totalStationMinutes, 4);

    assert.equal(metrics.onlineStationMinutes, 2);

    assert.equal(metrics.offlineStationMinutes, 2);

    assert.equal(metrics.stationUptime, 0.5);

});


// TEST 4

test("Metrics calculate stockout duration", () => {

    const result = runSimulation({ arrivals });

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.stockoutStationMinutes, 4);

    assert.equal(metrics.networkStockoutMinutes, 4);

    assert.equal(metrics.onlineStockoutRate, 1);

    assert.equal(metrics.minimumChargedInventory, 0);

});


// TEST 5

test("Metrics calculate charging utilization", () => {

    const result = runSimulation({ arrivals });

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.installedChargingSlots, 1);

    assert.equal(metrics.installedChargingSlotMinutes, 4);

    assert.equal(metrics.occupiedChargingSlotMinutes, 4);

    assert.equal(metrics.chargingUtilization, 1);

    assert.equal(metrics.completedCharges, 1);

});


// TEST 6

test("Metrics calculate queue performance", () => {

    const result = runSimulation({ arrivals });

    const metrics = summarizeSimulation(result);

    assert.equal(metrics.peakQueueLength, 2);

    assert.equal(metrics.averageQueueLength, 1.5);

    assert.equal(metrics.averageWaitMinutes, 1);

    assert.equal(metrics.conservationPassed, true);

});


// TEST 7

test("Metrics compare reference and disrupted scenarios", () => {

    const common = {

        arrivals: [

            driver("D01", 0),

            driver("D02", 1)

        ],

        overrides: {

            capacity: 2,

            charged: 2,

            depleted: 0,

            chargingMinutes: 30,

            maxWaitMinutes: 2

        }

    };

    const reference = runSimulation(common);

    const candidate = runSimulation({

        ...common,

        disruptions: [{

            type: "station-outage",

            stationId: "S01",

            startMinute: 0,

            endMinute: 3

        }]

    });

    const comparison = compareSimulations(

        reference,

        candidate

    );

    assert.equal(comparison.reference.served, 2);

    assert.equal(comparison.candidate.served, 0);

    assert.equal(comparison.candidate.expired, 2);

    assert.equal(

        comparison.improvements.additionalServedDrivers,

        -2

    );

    assert.equal(

        comparison.improvements
            .fulfillmentChangePercentagePoints,

        -100

    );

    assert.equal(

        comparison.improvements.relativeFulfillment,

        0

    );

});


// TEST 8

test("Comparison rejects unequal demand scenarios", () => {

    const reference = runSimulation();

    const candidate = runSimulation({ arrivals });

    assert.throws(

        () => compareSimulations(

            reference,

            candidate

        ),

        /Simulation scenarios are not comparable/

    );

});


// TEST 9

test("Zero reference fulfillment produces null ratio", () => {

    const reference = runSimulation();

    const candidate = runSimulation();

    const comparison = compareSimulations(

        reference,

        candidate

    );

    assert.equal(

        comparison.improvements.relativeFulfillment,

        null

    );

    assert.equal(

        comparison.improvements
            .fulfillmentChangePercentagePoints,

        null

    );

});


// TEST 10

test("Metrics reject missing simulation history", () => {

    assert.throws(

        () => summarizeSimulation({

            history: [],

            metrics: {},

            stations: []

        }),

        /Invalid simulation result/

    );

});