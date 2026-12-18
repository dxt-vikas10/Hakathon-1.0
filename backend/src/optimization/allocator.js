import { verifyTransferPlan } from "./constraints.js";

/**
 * SwapNexus AI
 * Constraint-Aware Greedy Battery Allocation
 */

import {
    evaluateAllocation,
    evaluateBaseline,
    compareObjectives
} from "./objective.js";


export function optimizeAllocation(
    problem,
    demandByStation
) {

    // Evaluate the original configuration

    const baseline = evaluateBaseline(
        problem,
        demandByStation
    );

    // Create independent candidate allocation

    const chargedCounts = problem.stations.map(
        station => station.charged
    );

    // Map station IDs to allocation indices

    const stationIndices = new Map(
        problem.stations.map(
            (station, index) => [station.id, index]
        )
    );

    // Copy donor and receiver information

    const donors = baseline.analysis.donors.map(
        station => ({
            stationId: station.stationId,
            remaining: station.surplus
        })
    );

    const receivers = baseline.analysis.receivers.map(
        station => ({
            stationId: station.stationId,
            remaining: station.shortage
        })
    );

    let remainingBudget = problem.maxTransfers;

    let donorIndex = 0;
    let receiverIndex = 0;

    const transfers = [];


    // Greedy redistribution loop

    while (
        donorIndex < donors.length &&
        receiverIndex < receivers.length &&
        remainingBudget > 0
    ) {

        const donor = donors[donorIndex];

        const receiver = receivers[receiverIndex];

        // Number of virtual batteries to redistribute

        const quantity = Math.min(
            donor.remaining,
            receiver.remaining,
            remainingBudget
        );

        const sourceIndex =
            stationIndices.get(donor.stationId);

        const destinationIndex =
            stationIndices.get(receiver.stationId);

        // Update candidate inventory

        chargedCounts[sourceIndex] -= quantity;

        chargedCounts[destinationIndex] += quantity;

        // Update remaining quantities

        donor.remaining -= quantity;

        receiver.remaining -= quantity;

        remainingBudget -= quantity;

        // Record transfer plan

        transfers.push({
            fromStationId: donor.stationId,
            toStationId: receiver.stationId,
            batteries: quantity
        });

        // Advance exhausted donor

        if (donor.remaining === 0) {
            donorIndex++;
        }

        // Advance satisfied receiver

        if (receiver.remaining === 0) {
            receiverIndex++;
        }

    }


    // Validate and evaluate optimized allocation

    const optimized = evaluateAllocation(
        problem,
        chargedCounts,
        demandByStation
    );

    // Defensive check against worse allocations

    if (
        compareObjectives(
            optimized.objective,
            baseline.objective
        ) > 0
    ) {

        throw new Error(
            "Optimization produced a worse allocation"
        );

    }

    verifyTransferPlan(problem, transfers, optimized.allocation);

    const before =
        baseline.objective.uncoveredDemand;

    const after =
        optimized.objective.uncoveredDemand;

    const reduction = before - after;

    const reductionPercentage =
        before === 0
            ? 0
            : Number(
                ((reduction / before) * 100).toFixed(2)
            );


    return {

        algorithm: "constraint-aware-greedy",

        baseline,

        optimized,

        transfers,

        transfersUsed:
            optimized.objective.transfersUsed,

        remainingBudget,

        improvement: {
            uncoveredDemandBefore: before,
            uncoveredDemandAfter: after,
            reduction,
            reductionPercentage
        }

    };

}