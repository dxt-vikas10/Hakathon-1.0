import { DigitalTwinEngine } from "./engine.js";
import {
    summarizeSimulation
} from "./metrics.js";




const engine = new DigitalTwinEngine({

    seed: 42,

    stations: [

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

    ]

});


// Previously recorded ML prediction for S01

engine.scheduleForecast({

    station_id: "S01",

    interval_minutes: 15,

    points: [
        { predicted_demand: 1.65 },
        { predicted_demand: 1.83 },
        { predicted_demand: 1.90 },
        { predicted_demand: 2.05 }
    ]

});


// Illustrative high-demand scenario for S02

engine.scheduleForecast({

    station_id: "S02",

    interval_minutes: 15,

    points: [
        { predicted_demand: 6 },
        { predicted_demand: 8 },
        { predicted_demand: 9 },
        { predicted_demand: 7 }
    ]

});


const result = engine.run(60);


console.log("\n================================");

console.log("SWAPNEXUS AI - DIGITAL TWIN");

console.log("================================\n");

console.log("Simulation time:");

console.table(result.clock);

console.log("\nNetwork performance:");

console.table(result.metrics);

console.log("\nStation performance:");

console.table(

    result.stations.map(station => ({

        station: station.id,

        name: station.name,

        charged: station.inventory.charged,

        depleted: station.inventory.depleted,

        charging: station.inventory.charging,

        served: station.completedSwaps,

        expired: station.unservedSwaps,

        waiting: station.queueState.waiting,

        serviceRate:

            station.serviceRate === null

                ? "N/A"

                : (
                    station.serviceRate * 100
                ).toFixed(2) + "%"

    }))

);


console.log("\nSimulation timeline:");

console.table(

    result.history.filter(

        row =>
            row.minute % 10 === 0 ||
            row.minute === 59

    ).map(row => ({

        minute: row.minute,

        arrived: row.arrived,

        served: row.served,

        expired: row.expired,

        waiting: row.waiting,

        charged: row.charged,

        charging: row.charging

    }))

);


console.log("\nSimulation completed successfully.");
console.log("\n================================");
console.log("ADVANCED PERFORMANCE METRICS");
console.log("================================\n");

const advancedMetrics =
    summarizeSimulation(result);

console.table(advancedMetrics);