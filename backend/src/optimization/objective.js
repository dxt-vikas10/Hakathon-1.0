/**
 * SwapNexus AI
 * Mathematical Objective Function
 */

import {
    buildAllocation
} from "./problem.js";

import {
    analyzeInventory
} from "./inventory.js";


// Evaluate a candidate allocation

export function evaluateAllocation(
    problem,
    chargedCounts,
    demandByStation
) {

    // Validate the proposed allocation

    const allocation = buildAllocation(
        problem,
        chargedCounts
    );

    // Analyze inventory after redistribution

    const analysis = analyzeInventory(
        {
            ...problem,
            stations: allocation.stations
        },
        demandByStation
    );

    // Calculate uncovered initial demand

    const uncoveredDemand =
        analysis.totalShortage +
        analysis.totalUnallocatableDemand;

    if (!Number.isSafeInteger(uncoveredDemand)) {
        throw new Error("Objective value too large");
    }

    return {

        allocation,

        analysis,

        objective: {
            uncoveredDemand,
            transfersUsed: allocation.transfersUsed
        }

    };

}


// Compare two objectives
//
// -1 means A is better
//  0 means both are equal
//  1 means B is better

export function compareObjectives(a, b) {

    for (const objective of [a, b]) {

        if (
            !objective ||
            !Number.isSafeInteger(objective.uncoveredDemand) ||
            !Number.isSafeInteger(objective.transfersUsed) ||
            objective.uncoveredDemand < 0 ||
            objective.transfersUsed < 0
        ) {
            throw new Error("Invalid objective");
        }

    }

    // Primary objective: uncovered demand

    if (a.uncoveredDemand < b.uncoveredDemand) {
        return -1;
    }

    if (a.uncoveredDemand > b.uncoveredDemand) {
        return 1;
    }

    // Secondary objective: transfer count

    if (a.transfersUsed < b.transfersUsed) {
        return -1;
    }

    if (a.transfersUsed > b.transfersUsed) {
        return 1;
    }

    return 0;

}


// Evaluate original station configuration

export function evaluateBaseline(
    problem,
    demandByStation
) {

    const originalAllocation =
        problem.stations.map(
            station => station.charged
        );

    return evaluateAllocation(
        problem,
        originalAllocation,
        demandByStation
    );

}