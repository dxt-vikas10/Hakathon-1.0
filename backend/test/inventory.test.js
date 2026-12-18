import test from "node:test";
import assert from "node:assert/strict";

import {
    createOptimizationProblem
} from "../src/optimization/problem.js";

import {
    analyzeInventory
} from "../src/optimization/inventory.js";


function createStations() {

    return [
        {
            id: "S01",
            name: "Station 1",
            capacity: 10,
            charged: 8,
            depleted: 2
        },
        {
            id: "S02",
            name: "Station 2",
            capacity: 10,
            charged: 2,
            depleted: 8
        }
    ];

}


test("Station shortages are detected correctly", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = analyzeInventory(problem, {
        S01: 4,
        S02: 6
    });

    assert.equal(result.totalShortage, 4);

    assert.equal(
        result.receivers[0].stationId,
        "S02"
    );

});


test("Station surplus is detected correctly", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = analyzeInventory(problem, {
        S01: 4,
        S02: 6
    });

    assert.equal(result.totalSurplus, 4);

    assert.equal(
        result.donors[0].stationId,
        "S01"
    );

});


test("Balanced stations require no redistribution", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = analyzeInventory(problem, {
        S01: 8,
        S02: 2
    });

    assert.equal(result.totalShortage, 0);
    assert.equal(result.totalSurplus, 0);
    assert.equal(result.transferableBatteries, 0);

});


test("Fractional demand is rounded upward", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = analyzeInventory(problem, {
        S01: 4.2,
        S02: 5.1
    });

    assert.equal(
        result.stations[0].requiredBatteries,
        5
    );

    assert.equal(
        result.stations[1].requiredBatteries,
        6
    );

});


test("Transferable batteries respect transfer budget", () => {

    const problem =
        createOptimizationProblem(
            createStations(),
            { maxTransfers: 2 }
        );

    const result = analyzeInventory(problem, {
        S01: 4,
        S02: 6
    });

    assert.equal(result.transferableBatteries, 2);
    assert.equal(result.remainingShortage, 2);

});


test("Targets respect existing station inventory", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = analyzeInventory(problem, {
        S01: 4,
        S02: 20
    });

    assert.equal(
        result.stations[1].targetCharged,
        10
    );

    assert.equal(result.totalUnallocatableDemand, 10);

});


test("Offline stations cannot donate batteries", () => {

    const stations = createStations();

    stations[0].online = false;

    const problem =
        createOptimizationProblem(stations);

    const result = analyzeInventory(problem, {
        S01: 4,
        S02: 6
    });

    assert.equal(result.donors.length, 0);
    assert.equal(result.transferableBatteries, 0);

    assert.equal(
        result.stations[0].classification,
        "offline"
    );

});


test("Negative demand is rejected", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => analyzeInventory(problem, {
            S01: -1,
            S02: 6
        }),
        /Invalid predicted demand/
    );

});


test("Missing station demand is rejected", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => analyzeInventory(problem, {
            S01: 4
        }),
        /Missing demand/
    );

});


test("Unknown station forecasts are rejected", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => analyzeInventory(problem, {
            S01: 4,
            S02: 6,
            S99: 10
        }),
        /Unknown forecast station/
    );

});