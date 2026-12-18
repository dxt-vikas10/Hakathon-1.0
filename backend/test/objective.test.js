import test from "node:test";

import assert from "node:assert/strict";

import {
    createOptimizationProblem
} from "../src/optimization/problem.js";

import {
    evaluateAllocation,
    evaluateBaseline,
    compareObjectives
} from "../src/optimization/objective.js";


function createProblem(options = {}) {

    return createOptimizationProblem(
        [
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
        ],
        options
    );

}


const demand = {
    S01: 4,
    S02: 6
};


test("Baseline objective is calculated correctly", () => {

    const problem = createProblem();

    const result =
        evaluateBaseline(problem, demand);

    assert.equal(
        result.objective.uncoveredDemand,
        4
    );

    assert.equal(
        result.objective.transfersUsed,
        0
    );

});


test("Redistribution improves objective", () => {

    const problem = createProblem();

    const result = evaluateAllocation(
        problem,
        [5, 5],
        demand
    );

    assert.equal(
        result.objective.uncoveredDemand,
        1
    );

    assert.equal(
        result.objective.transfersUsed,
        3
    );

});


test("Lower uncovered demand receives priority", () => {

    const a = {
        uncoveredDemand: 1,
        transfersUsed: 3
    };

    const b = {
        uncoveredDemand: 2,
        transfersUsed: 1
    };

    assert.equal(compareObjectives(a, b), -1);
    assert.equal(compareObjectives(b, a), 1);

});


test("Equal demand coverage prefers fewer transfers", () => {

    const a = {
        uncoveredDemand: 2,
        transfersUsed: 1
    };

    const b = {
        uncoveredDemand: 2,
        transfersUsed: 3
    };

    assert.equal(compareObjectives(a, b), -1);

});


test("Identical objectives are equal", () => {

    const objective = {
        uncoveredDemand: 2,
        transfersUsed: 1
    };

    assert.equal(
        compareObjectives(objective, objective),
        0
    );

});


test("Invalid allocations are rejected", () => {

    const problem = createProblem();

    assert.throws(
        () => evaluateAllocation(
            problem,
            [8, 5],
            demand
        ),
        /conservation violated/
    );

});


test("Demand beyond inventory is included", () => {

    const problem = createProblem();

    const result = evaluateBaseline(
        problem,
        {
            S01: 12,
            S02: 2
        }
    );

    assert.equal(
        result.objective.uncoveredDemand,
        4
    );

});


test("Objective calculations preserve original inventory", () => {

    const problem = createProblem();

    evaluateAllocation(
        problem,
        [5, 5],
        demand
    );

    assert.equal(
        problem.stations[0].charged,
        8
    );

    assert.equal(
        problem.stations[1].charged,
        2
    );

});


test("Zero transfer budget preserves baseline", () => {

    const problem = createProblem({
        maxTransfers: 0
    });

    const baseline =
        evaluateBaseline(problem, demand);

    assert.equal(
        baseline.objective.transfersUsed,
        0
    );

    assert.throws(
        () => evaluateAllocation(
            problem,
            [7, 3],
            demand
        ),
        /Transfer budget exceeded/
    );

});


test("Invalid objective values are rejected", () => {

    assert.throws(
        () => compareObjectives(
            {
                uncoveredDemand: -1,
                transfersUsed: 0
            },
            {
                uncoveredDemand: 2,
                transfersUsed: 1
            }
        ),
        /Invalid objective/
    );

});