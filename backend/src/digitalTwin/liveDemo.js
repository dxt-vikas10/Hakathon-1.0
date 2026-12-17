/**
 * SwapNexus AI
 * Live ML-Driven Simulation Demo
 */

import {
    runLiveSimulation
} from "./liveSimulation.js";


const stations = [

    {
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 4,
        depleted: 6,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20
    },

    {
        id: "S02",
        name: "Karol Bagh",
        capacity: 10,
        charged: 2,
        depleted: 8,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20
    }

];


async function main() {

    console.log("\n====================================");

    console.log("SWAPNEXUS AI - LIVE DIGITAL TWIN");

    console.log("====================================\n");


    console.log("Requesting live ML forecasts...\n");


    const result = await runLiveSimulation({

        stations,

        minutes: 60,

        seed: 42

    });


    console.log("Forecast start:", result.forecastStart);

    console.log("Simulation horizon:", result.horizonMinutes);

    console.log("Random seed:", result.seed);


    console.log("\nML DEMAND FORECASTS");


    console.table(

        result.forecasts.map(forecast => ({

            station: forecast.station_id,

            model: forecast.model,

            dataSource: forecast.data_source,

            predictedDemand: Number(

                forecast.points.reduce(

                    (total, point) =>
                        total + point.predicted_demand,

                    0

                ).toFixed(2)

            ),

            intervals: forecast.points.length

        }))

    );


    console.log("\nNETWORK PERFORMANCE");

    console.table(result.simulation.metrics);


    console.log("\nSTATION PERFORMANCE");


    console.table(

        result.simulation.stations.map(station => ({

            station: station.id,

            name: station.name,

            charged: station.inventory.charged,

            depleted: station.inventory.depleted,

            charging: station.inventory.charging,

            served: station.completedSwaps,

            expired: station.unservedSwaps,

            waiting: station.queueState.waiting

        }))

    );


    console.log("\nADVANCED PERFORMANCE METRICS");

    console.table(result.advancedMetrics);


    console.log("\nSIMULATION TIMELINE");


    console.table(

        result.simulation.history

            .filter((row, index, history) =>

                row.minute % 10 === 0 ||

                index === history.length - 1

            )

            .map(row => ({

                minute: row.minute,

                arrived: row.arrived,

                served: row.served,

                expired: row.expired,

                waiting: row.waiting,

                charged: row.charged

            }))

    );


    console.log("\nLive simulation completed successfully.");

}


main().catch(error => {

    console.error("\nLive simulation failed:");

    console.error(error.message);

    process.exitCode = 1;

});