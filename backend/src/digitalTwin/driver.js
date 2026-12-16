export class SeededRandom {

    constructor(seed = 42) {

        if (
            !Number.isInteger(seed) ||
            seed < 0 ||
            seed > 4294967295
        ) {
            throw new Error("Invalid random seed");
        }

        this.state = seed;
    }


    next() {

        this.state = (
            Math.imul(1664525, this.state) +
            1013904223
        ) >>> 0;

        return this.state / 4294967296;
    }
}


// Generate a random number of arrivals

export function samplePoisson(lambda, random) {

    if (
        !Number.isFinite(lambda) ||
        lambda < 0 ||
        lambda > 100
    ) {
        throw new Error("Invalid expected demand");
    }

    if (lambda === 0) {
        return 0;
    }

    const limit = Math.exp(-lambda);

    let product = 1;
    let count = 0;

    do {

        count++;
        product *= random.next();

    } while (product > limit);

    return count - 1;
}


// Generate individual virtual driver arrivals

export class DriverArrivalEngine {

    constructor(seed = 42) {

        this.random = new SeededRandom(seed);

        this.nextDriverId = 1;
    }


    generateInterval({
        stationId,
        expectedDemand,
        startMinute,
        intervalMinutes = 15
    }) {

        if (
            typeof stationId !== "string" ||
            !stationId.trim()
        ) {
            throw new Error("Invalid station ID");
        }

        if (
            !Number.isSafeInteger(startMinute) ||
            startMinute < 0
        ) {
            throw new Error("Invalid start minute");
        }

        if (
            !Number.isSafeInteger(intervalMinutes) ||
            intervalMinutes <= 0
        ) {
            throw new Error("Invalid interval duration");
        }

        if (!Number.isSafeInteger(
            startMinute + intervalMinutes
        )) {
            throw new Error("Simulation time overflow");
        }


        const count = samplePoisson(
            expectedDemand,
            this.random
        );

        const arrivals = [];


        for (let i = 0; i < count; i++) {

            const arrivalMinute =
                startMinute +
                Math.floor(
                    this.random.next() *
                    intervalMinutes
                );

            arrivals.push({

                driverId:
                    "D" +
                    String(this.nextDriverId++)
                        .padStart(6, "0"),

                stationId,

                arrivalMinute,

                status: "scheduled"

            });
        }


        return arrivals.sort(
            (a, b) =>
                a.arrivalMinute - b.arrivalMinute
        );
    }


    // Convert ML prediction points into driver events

    generateFromForecast(
        forecast,
        startMinute = 0
    ) {

        if (
            !forecast ||
            !Array.isArray(forecast.points) ||
            forecast.points.length === 0
        ) {
            throw new Error("Invalid forecast");
        }

        if (
            !Number.isSafeInteger(startMinute) ||
            startMinute < 0
        ) {
            throw new Error("Invalid start minute");
        }

        const interval = forecast.interval_minutes;

        if (
            !Number.isSafeInteger(interval) ||
            interval <= 0
        ) {
            throw new Error("Invalid interval duration");
        }

        const arrivals = [];


        for (
            let i = 0;
            i < forecast.points.length;
            i++
        ) {

            const point = forecast.points[i];

            const events = this.generateInterval({

                stationId: forecast.station_id,

                expectedDemand:
                    point.predicted_demand,

                startMinute:
                    startMinute + i * interval,

                intervalMinutes: interval

            });

            arrivals.push(...events);
        }


        return arrivals.sort(
            (a, b) =>
                a.arrivalMinute - b.arrivalMinute
        );
    }
}