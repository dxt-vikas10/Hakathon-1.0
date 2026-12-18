import test from "node:test";
import assert from "node:assert/strict";

import {
    createOptimizationProblem,
    buildAllocation
} from "../src/optimization/problem.js";


function createStations() {

    return [
        {
            id: "S01",
            name: "Station 1",
            capacity: 10,
            charged: 4,
            depleted: 6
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


test("Optimization problem initializes correctly", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.equal(problem.totalCharged, 6);
    assert.equal(problem.totalInventory, 20);
    assert.equal(problem.maxTransfers, 3);

});


test("Valid redistribution preserves inventory", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = buildAllocation(problem, [3, 3]);

    assert.equal(result.transfersUsed, 1);
    assert.equal(result.totalCharged, 6);
    assert.equal(result.totalInventory, 20);

    assert.equal(result.stations[0].charged, 3);
    assert.equal(result.stations[0].depleted, 7);

    assert.equal(result.stations[1].charged, 3);
    assert.equal(result.stations[1].depleted, 7);

});


test("Original allocation requires zero transfers", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result = buildAllocation(problem, [4, 2]);

    assert.equal(result.transfersUsed, 0);

});


test("Allocation cannot create charged batteries", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => buildAllocation(problem, [5, 2]),
        /conservation violated/
    );

});


test("Negative inventory is rejected", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => buildAllocation(problem, [-1, 7]),
        /Invalid charged allocation/
    );

});


test("Transfer budget is respected", () => {

    const problem =
        createOptimizationProblem(createStations());

    assert.throws(
        () => buildAllocation(problem, [0, 6]),
        /Transfer budget exceeded/
    );

});


test("Duplicate station identifiers are rejected", () => {

    const stations = createStations();

    stations[1].id = "S01";

    assert.throws(
        () => createOptimizationProblem(stations),
        /Duplicate station ID/
    );

});


test("Original station configuration remains unchanged", () => {

    const stations = createStations();

    const problem =
        createOptimizationProblem(stations);

    buildAllocation(problem, [3, 3]);

    assert.equal(stations[0].charged, 4);
    assert.equal(stations[1].charged, 2);

});


test("Offline station inventory remains unchanged", () => {

    const stations = createStations();

    stations[0].online = false;

    const problem =
        createOptimizationProblem(stations);

    assert.throws(
        () => buildAllocation(problem, [3, 3]),
        /Cannot redistribute an offline station/
    );

});


test("Active charging is rejected", () => {

    const stations = createStations();

    stations[0].charging = 1;

    assert.throws(
        () => createOptimizationProblem(stations),
        /Active charging is not supported/
    );

});