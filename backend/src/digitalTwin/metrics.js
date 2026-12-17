function ratio(numerator, denominator) {

    return denominator > 0
        ? numerator / denominator
        : null;

}


function difference(before, after) {

    if (before === null || after === null) {
        return null;
    }

    return after - before;
}


// Analyze one complete digital twin simulation

export function summarizeSimulation(result) {

    if (
        !result ||
        !result.metrics ||
        !Array.isArray(result.history) ||
        result.history.length === 0 ||
        !Array.isArray(result.stations) ||
        result.stations.length === 0
    ) {
        throw new Error("Invalid simulation result");
    }

    const history = result.history;

    const final = result.metrics;

    const durationMinutes = history.length;


    // The engine records one observation per minute.

    if (!history.every(
        (row, index) => row.minute === index
    )) {
        throw new Error("Invalid simulation timeline");
    }


    let totalStationMinutes = 0;
    let onlineStationMinutes = 0;
    let stockoutStationMinutes = 0;

    let totalAvailability = 0;

    let occupiedChargingSlotMinutes = 0;

    let totalQueueMinutes = 0;
    let peakQueueLength = 0;

    let minimumChargedInventory = Infinity;

    let networkStockoutMinutes = 0;

    let conservationPassed = true;


    // Total installed virtual charging slots

    const installedChargingSlots =
        result.stations.reduce(

            (total, station) =>

                total +
                station.chargingState.chargingSlots,

            0

        );


    const initialInventory =
        history[0].totalInventory;


    // Analyze every simulated minute

    for (const row of history) {

        totalStationMinutes +=
            row.totalStations;

        onlineStationMinutes +=
            row.onlineStations;

        stockoutStationMinutes +=
            row.stockoutStations;


        totalAvailability +=
            row.batteryAvailability;


        occupiedChargingSlotMinutes +=
            row.charging;


        totalQueueMinutes += row.waiting;

        peakQueueLength = Math.max(
            peakQueueLength,
            row.waiting
        );


        minimumChargedInventory = Math.min(
            minimumChargedInventory,
            row.charged
        );


        if (row.charged === 0) {

            networkStockoutMinutes++;

        }


        // Validate simulation invariants

        if (
            row.totalInventory !==
                initialInventory ||

            row.totalInventory !==
                row.charged +
                row.depleted +
                row.charging ||

            row.arrived !==
                row.served +
                row.expired +
                row.waiting ||

            row.scheduledDrivers !==
                row.arrived +
                row.pendingArrivals
        ) {

            conservationPassed = false;

        }

    }


    const offlineStationMinutes =
        totalStationMinutes -
        onlineStationMinutes;


    const unavailableStationMinutes =
        offlineStationMinutes +
        stockoutStationMinutes;


    const installedChargingSlotMinutes =
        installedChargingSlots *
        durationMinutes;


    return {

        // Simulation information

        durationMinutes,

        totalStations: final.totalStations,

        scheduledDrivers: final.scheduledDrivers,

        arrived: final.arrived,

        served: final.served,

        expired: final.expired,

        waiting: final.waiting,

        pendingArrivals: final.pendingArrivals,


        // Service performance

        resolvedServiceRate: ratio(
            final.served,
            final.served + final.expired
        ),

        fulfillmentRate: ratio(
            final.served,
            final.arrived
        ),

        expiredRequestRate: ratio(
            final.expired,
            final.arrived
        ),

        pendingQueueRate: ratio(
            final.waiting,
            final.arrived
        ),


        // Station reliability

        totalStationMinutes,

        onlineStationMinutes,

        offlineStationMinutes,

        stockoutStationMinutes,

        unavailableStationMinutes,

        stationUptime: ratio(
            onlineStationMinutes,
            totalStationMinutes
        ),

        onlineStockoutRate: ratio(
            stockoutStationMinutes,
            onlineStationMinutes
        ),

        stationServiceAvailability: ratio(
            totalStationMinutes -
                unavailableStationMinutes,
            totalStationMinutes
        ),

        networkStockoutMinutes,


        // Inventory performance

        averageBatteryAvailability:
            totalAvailability /
            durationMinutes,

        minimumChargedInventory,

        finalChargedInventory:
            final.charged,

        totalInventory:
            final.totalInventory,


        // Charging performance

        installedChargingSlots,

        installedChargingSlotMinutes,

        occupiedChargingSlotMinutes,

        chargingUtilization: ratio(
            occupiedChargingSlotMinutes,
            installedChargingSlotMinutes
        ),

        completedCharges:
            final.completedCharges,


        // Queue performance

        peakQueueLength,

        totalQueueMinutes,

        averageQueueLength:
            totalQueueMinutes /
            durationMinutes,

        averageWaitMinutes: ratio(
            final.totalWaitMinutes,
            final.served
        ),


        // Integrity validation

        conservationPassed

    };

}


// Compare two equivalent simulation scenarios

export function compareSimulations(
    referenceResult,
    candidateResult
) {

    const reference =
        summarizeSimulation(referenceResult);

    const candidate =
        summarizeSimulation(candidateResult);


    // Basic comparability checks

    if (
        reference.durationMinutes !==
            candidate.durationMinutes ||

        reference.totalStations !==
            candidate.totalStations ||

        reference.scheduledDrivers !==
            candidate.scheduledDrivers ||

        reference.arrived !==
            candidate.arrived
    ) {
        throw new Error(
            "Simulation scenarios are not comparable"
        );
    }


    if (
        !reference.conservationPassed ||
        !candidate.conservationPassed
    ) {
        throw new Error(
            "Simulation conservation checks failed"
        );
    }


    const fulfillmentChange = difference(
        reference.fulfillmentRate,
        candidate.fulfillmentRate
    );


    return {

        reference,

        candidate,


        improvements: {

            additionalServedDrivers:
                candidate.served -
                reference.served,

            expiredRequestsReduced:
                reference.expired -
                candidate.expired,

            waitingDriversReduced:
                reference.waiting -
                candidate.waiting,

            fulfillmentChangePercentagePoints:

                fulfillmentChange === null

                    ? null

                    : fulfillmentChange * 100,

            averageWaitMinutesReduced:
                difference(
                    candidate.averageWaitMinutes,
                    reference.averageWaitMinutes
                ),

            peakQueueReduced:
                reference.peakQueueLength -
                candidate.peakQueueLength,

            stockoutStationMinutesReduced:

                reference.stockoutStationMinutes -
                candidate.stockoutStationMinutes,

            relativeFulfillment: ratio(
                candidate.served,
                reference.served
            )

        }

    };

}