/**
 * SwapNexus AI
 * Mathematical Optimization Problem
 *
 * Pre-simulation inventory redistribution.
 */

export function createOptimizationProblem(
    stations,
    { maxTransfers = 3 } = {}
) {

    if (!Array.isArray(stations) || stations.length === 0) {
        throw new Error("At least one station is required");
    }

    if (
        !Number.isSafeInteger(maxTransfers) ||
        maxTransfers < 0
    ) {
        throw new Error("Invalid transfer budget");
    }

    const stationIds = new Set();

    let totalCharged = 0;
    let totalInventory = 0;

    const normalizedStations = stations.map(station => {

        if (!station || typeof station !== "object") {
            throw new Error("Invalid station");
        }

        const {
            id,
            name,
            capacity,
            charged,
            depleted = 0,
            online = true,
            charging = 0
        } = station;

        // Validate station identity

        if (
            typeof id !== "string" ||
            !id.trim() ||
            typeof name !== "string" ||
            !name.trim()
        ) {
            throw new Error("Invalid station identity");
        }

        if (stationIds.has(id)) {
            throw new Error(`Duplicate station ID: ${id}`);
        }

        stationIds.add(id);

        // Validate inventory

        if (
            ![capacity, charged, depleted].every(
                value =>
                    Number.isSafeInteger(value) &&
                    value >= 0
            ) ||
            capacity === 0
        ) {
            throw new Error("Invalid station inventory");
        }

        if (charged + depleted > capacity) {
            throw new Error("Station capacity exceeded");
        }

        if (typeof online !== "boolean") {
            throw new Error("Invalid station status");
        }

        // Optimization occurs before simulation starts

        if (charging !== 0) {
            throw new Error(
                "Active charging is not supported"
            );
        }

        totalCharged += charged;
        totalInventory += charged + depleted;

        if (!Number.isSafeInteger(totalInventory)) {
            throw new Error("Network inventory too large");
        }

        return {
            ...station,
            depleted,
            online,
            charging
        };

    });

    return {
        stations: normalizedStations,
        totalCharged,
        totalInventory,
        maxTransfers
    };

}


// Build and validate a candidate allocation

export function buildAllocation(
    problem,
    chargedCounts
) {

    if (
        !Array.isArray(chargedCounts) ||
        chargedCounts.length !== problem.stations.length
    ) {
        throw new Error("Invalid allocation size");
    }

    let allocatedCharged = 0;
    let transfersUsed = 0;

    const stations = problem.stations.map((station, index) => {

        const charged = chargedCounts[index];

        const inventory =
            station.charged + station.depleted;

        if (
            !Number.isSafeInteger(charged) ||
            charged < 0 ||
            charged > inventory
        ) {
            throw new Error("Invalid charged allocation");
        }

        // Initially offline stations remain unchanged

        if (!station.online && charged !== station.charged) {
            throw new Error(
                "Cannot redistribute an offline station"
            );
        }

        allocatedCharged += charged;

        // Count only received charged batteries

        transfersUsed += Math.max(
            0,
            charged - station.charged
        );

        return {
            ...station,
            charged,
            depleted: inventory - charged
        };

    });

    // Charged batteries must be conserved

    if (allocatedCharged !== problem.totalCharged) {
        throw new Error("Charged battery conservation violated");
    }

    // Respect the permitted redistribution budget

    if (transfersUsed > problem.maxTransfers) {
        throw new Error("Transfer budget exceeded");
    }

    return {
        stations,
        transfersUsed,
        totalCharged: problem.totalCharged,
        totalInventory: problem.totalInventory
    };

}