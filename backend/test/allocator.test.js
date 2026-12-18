import test from "node:test";

import assert from "node:assert/strict";

import {
    createOptimizationProblem
} from "../src/optimization/problem.js";

import {
    optimizeAllocation
} from "../src/optimization/allocator.js";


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


const demand = {
    S01: 4,
    S02: 6
};


test("Optimizer reduces uncovered demand", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result =
        optimizeAllocation(problem, demand);

    assert.equal(
        result.improvement.uncoveredDemandBefore,
        4
    );

    assert.equal(
        result.improvement.uncoveredDemandAfter,
        1
    );

    assert.equal(
        result.improvement.reductionPercentage,
        75
    );

});


test("Optimizer generates a correct transfer plan", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result =
        optimizeAllocation(problem, demand);

    assert.deepEqual(result.transfers, [
        {
            fromStationId: "S01",
            toStationId: "S02",
            batteries: 3
        }
    ]);

});


test("Optimizer respects transfer budget", () => {

    const problem =
        createOptimizationProblem(
            createStations(),
            { maxTransfers: 2 }
        );

    const result =
        optimizeAllocation(problem, demand);

    assert.equal(result.transfersUsed, 2);
    assert.equal(result.remainingBudget, 0);

});


test("Zero transfer budget prevents redistribution", () => {

    const problem =
        createOptimizationProblem(
            createStations(),
            { maxTransfers: 0 }
        );

    const result =
        optimizeAllocation(problem, demand);

    assert.equal(result.transfers.length, 0);
    assert.equal(result.improvement.reduction, 0);

});


test("Optimizer preserves battery inventory", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result =
        optimizeAllocation(problem, demand);

    const stations =
        result.optimized.allocation.stations;

    const totalInventory = stations.reduce(
        (sum, station) =>
            sum + station.charged + station.depleted,
        0
    );

    const totalCharged = stations.reduce(
        (sum, station) =>
            sum + station.charged,
        0
    );

    assert.equal(totalInventory, 20);

    assert.equal(totalCharged, 10);

});


test("Balanced network generates no transfers", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result =
        optimizeAllocation(problem, {
            S01: 8,
            S02: 2
        });

    assert.equal(result.transfersUsed, 0);

    assert.equal(
        result.improvement.uncoveredDemandAfter,
        0
    );

});


test("Optimizer handles multiple receiver stations", () => {

    const problem = createOptimizationProblem(
        [
            {
                id: "S01",
                name: "Station 1",
                capacity: 20,
                charged: 12,
                depleted: 8
            },
            {
                id: "S02",
                name: "Station 2",
                capacity: 10,
                charged: 3,
                depleted: 7
            },
            {
                id: "S03",
                name: "Station 3",
                capacity: 10,
                charged: 6,
                depleted: 4
            }
        ],
        { maxTransfers: 6 }
    );

    const result = optimizeAllocation(problem, {
        S01: 6,
        S02: 8,
        S03: 7
    });

    assert.equal(result.transfers.length, 2);

    assert.equal(result.transfersUsed, 6);

    assert.equal(
        result.improvement.uncoveredDemandAfter,
        0
    );

});


test("Optimizer handles no available surplus", () => {

    const problem =
        createOptimizationProblem(createStations());

    const result =
        optimizeAllocation(problem, {
            S01: 10,
            S02: 10
        });

    assert.equal(result.transfersUsed, 0);

    assert.equal(
        result.improvement.reduction,
        0
    );

});


test("Offline station cannot act as donor", () => {

    const stations = createStations();

    stations[0].online = false;

    const problem =
        createOptimizationProblem(stations);

    const result =
        optimizeAllocation(problem, demand);

    assert.equal(result.transfers.length, 0);

});


test("Optimizer does not mutate original stations", () => {

    const stations = createStations();

    const problem =
        createOptimizationProblem(stations);

    optimizeAllocation(problem, demand);

    assert.equal(stations[0].charged, 8);
    assert.equal(stations[1].charged, 2);

    assert.equal(problem.stations[0].charged, 8);
    assert.equal(problem.stations[1].charged, 2);

});