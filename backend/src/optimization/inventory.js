/**
 * SwapNexus AI
 * Shortage and Surplus Detection Engine
 */

export function analyzeInventory(problem, demandByStation) {

    if (
        !demandByStation ||
        typeof demandByStation !== "object" ||
        Array.isArray(demandByStation)
    ) {
        throw new Error("Invalid demand data");
    }

    const stationIds = new Set(
        problem.stations.map(station => station.id)
    );

    // Reject unknown station forecasts

    for (const stationId of Object.keys(demandByStation)) {

        if (!stationIds.has(stationId)) {
            throw new Error(
                `Unknown forecast station: ${stationId}`
            );
        }

    }

    let totalShortage = 0;
    let totalSurplus = 0;
    let totalUnallocatableDemand = 0;

    const stations = problem.stations.map(station => {

        if (!Object.hasOwn(demandByStation, station.id)) {
            throw new Error(
                `Missing demand for station: ${station.id}`
            );
        }

        const predictedDemand =
            demandByStation[station.id];

        // Validate predicted demand

        if (
            !Number.isFinite(predictedDemand) ||
            predictedDemand < 0 ||
            !Number.isSafeInteger(Math.ceil(predictedDemand))
        ) {
            throw new Error("Invalid predicted demand");
        }

        const inventory =
            station.charged + station.depleted;

        // Round the forecast upward

        const requiredBatteries =
            Math.ceil(predictedDemand);

        // Respect available inventory

        const targetCharged = station.online
            ? Math.min(requiredBatteries, inventory)
            : 0;

        // Offline stations cannot donate or receive

        const shortage = station.online
            ? Math.max(0, targetCharged - station.charged)
            : 0;

        const surplus = station.online
            ? Math.max(0, station.charged - targetCharged)
            : 0;

        // Demand not coverable through initial allocation

        const unallocatableDemand =
            requiredBatteries - targetCharged;

        let classification = "balanced";

        if (!station.online) {

            classification = "offline";

        } else if (shortage > 0) {

            classification = "shortage";

        } else if (surplus > 0) {

            classification = "surplus";

        }

        totalShortage += shortage;
        totalSurplus += surplus;
        totalUnallocatableDemand += unallocatableDemand;

        if (!Number.isSafeInteger(totalUnallocatableDemand)) {
            throw new Error("Network demand too large");
        }

        return {
            stationId: station.id,
            name: station.name,
            online: station.online,
            charged: station.charged,
            inventory,
            predictedDemand,
            requiredBatteries,
            targetCharged,
            shortage,
            surplus,
            unallocatableDemand,
            classification
        };

    });

    // Stations that can donate batteries

    const donors = stations
        .filter(station => station.surplus > 0)
        .sort((a, b) => b.surplus - a.surplus);

    // Stations that require batteries

    const receivers = stations
        .filter(station => station.shortage > 0)
        .sort((a, b) => b.shortage - a.shortage);

    // Maximum useful redistribution

    const transferableBatteries = Math.min(
        totalShortage,
        totalSurplus,
        problem.maxTransfers
    );

    return {
        stations,
        donors,
        receivers,
        totalShortage,
        totalSurplus,
        totalUnallocatableDemand,
        transferableBatteries,

        remainingShortage:
            totalShortage - transferableBatteries
    };

}