import { SimulationClock } from "./clock.js";
import { VirtualStation } from "./station.js";
import { ChargingManager } from "./battery.js";
import { DriverArrivalEngine } from "./driver.js";
import { ScenarioSchedule } from "./scenarios.js";

import {
    EventQueue,
    DriverWaitingQueue
} from "./events.js";


export class DigitalTwinEngine {

    constructor({
    stations,
    seed = 42,
    disruptions = []
    } = {}) {

        if (
            !Array.isArray(stations) ||
            stations.length === 0
        ) {
            throw new Error("Stations are required");
        }

        this.clock = new SimulationClock();

        this.arrivalEngine =
            new DriverArrivalEngine(seed);

        this.events = new EventQueue();

        this.stations = new Map();

        this.driverIds = new Set();

        this.history = [];

        this.started = false;

        this.totalArrivals = 0;

        this.initialInventory = 0;


        // Initialize the virtual network

        for (const config of stations) {

            const station = new VirtualStation(config);

            if (this.stations.has(station.id)) {
                throw new Error("Duplicate station ID");
            }

            const charging = new ChargingManager(
                station,
                {
                    chargingSlots:
                        config.chargingSlots ??
                        Math.min(2, station.capacity),

                    chargingMinutes:
                        config.chargingMinutes ?? 30
                }
            );

            const queue = new DriverWaitingQueue(
                station,
                {
                    maxWaitMinutes:
                        config.maxWaitMinutes ?? 20
                }
            );

            this.stations.set(station.id, {
                station,
                charging,
                queue
            });

            this.initialInventory +=
                station.getInventory().total;
        }
        this.scenarios = new ScenarioSchedule(
        this.stations,
        disruptions
        );
    }


    // Schedule individual driver arrivals

    scheduleArrivals(arrivals) {

        if (this.started) {
            throw new Error("Simulation already started");
        }

        if (!Array.isArray(arrivals)) {
            throw new Error("Invalid arrivals");
        }

        const batchIds = new Set();


        // Validate the complete batch first

        for (const driver of arrivals) {

            if (
                !driver ||
                typeof driver.driverId !== "string" ||
                !driver.driverId.trim() ||
                !this.stations.has(driver.stationId) ||
                !Number.isSafeInteger(driver.arrivalMinute) ||
                driver.arrivalMinute < 0
            ) {
                throw new Error("Invalid driver arrival");
            }

            if (
                this.driverIds.has(driver.driverId) ||
                batchIds.has(driver.driverId)
            ) {
                throw new Error("Duplicate driver ID");
            }

            batchIds.add(driver.driverId);
        }


        // Add validated arrivals to event scheduler

        for (const driver of arrivals) {

            this.driverIds.add(driver.driverId);

            this.events.schedule({
                type: "driver-arrival",

                minute: driver.arrivalMinute,

                driver: {
                    ...driver,
                    status: "scheduled"
                }
            });
        }

        return arrivals.length;
    }


    // Convert ML forecasts into driver arrivals

    scheduleForecast(forecast, startMinute = 0) {

        if (this.started) {
            throw new Error("Simulation already started");
        }

        if (!this.stations.has(forecast?.station_id)) {
            throw new Error("Unknown forecast station");
        }

        const adjustedForecast =
        this.scenarios.adjustForecast(
        forecast,
        startMinute
        );

        const arrivals =
        this.arrivalEngine.generateFromForecast(
        adjustedForecast,
        startMinute
        );

        return this.scheduleArrivals(arrivals);
    }


    // Process one simulated minute

    processMinute() {

    const minute = this.clock.getTime();


    // 1. Apply scheduled disruptions

    this.scenarios.apply(minute);


    // 2. Process charging jobs

    for (const [id, unit] of this.stations) {

        if (this.scenarios.hasPower(id, minute)) {

            unit.charging.tick(minute);

        } else {

            unit.charging.pauseMinute(minute);

        }

    }


    // 3. Release scheduled driver arrivals

    const events = this.events.drain(minute);

    for (const event of events) {

        if (event.type === "driver-arrival") {

            const unit = this.stations.get(
                event.driver.stationId
            );

            unit.queue.enqueue(event.driver);

            this.totalArrivals++;

        }

    }


    // 4. Process ALL driver waiting queues

    for (const unit of this.stations.values()) {

        unit.queue.process(minute);

    }


    // 5. Start charging newly depleted batteries
    // ONLY when virtual power is available

    for (const [id, unit] of this.stations) {

        if (this.scenarios.hasPower(id, minute)) {

            unit.charging.tick(minute);

        }

    }


    // 6. Calculate network metrics

    const metrics = this.getMetrics();


    // 7. Verify battery conservation

    if (
        metrics.totalInventory !==
        this.initialInventory
    ) {

        throw new Error(
            "Battery conservation violation"
        );

    }


    // 8. Verify driver conservation

    if (
        metrics.arrived !==
        metrics.served +
        metrics.expired +
        metrics.waiting
    ) {

        throw new Error(
            `Driver conservation violation at minute ${minute}: ` +
            `arrived=${metrics.arrived}, ` +
            `served=${metrics.served}, ` +
            `expired=${metrics.expired}, ` +
            `waiting=${metrics.waiting}`
        );

    }


    // 9. Verify scheduled driver accounting

    if (
        metrics.scheduledDrivers !==
        metrics.arrived +
        metrics.pendingArrivals
    ) {

        throw new Error(
            "Scheduled driver conservation violation"
        );

    }


    // 10. Record simulation history

    this.history.push({
        minute,
        ...metrics
    });


    // 11. Advance simulation clock

    this.clock.advance(1);

}


    // Execute a complete simulation

    run(durationMinutes = 60, { captureStationHistory = false } = {}) {

        if (
            !Number.isSafeInteger(durationMinutes) ||
            durationMinutes <= 0 ||
            durationMinutes > 1440
        ) {
            throw new Error("Invalid simulation duration");
        }

        if (this.started) {
            throw new Error("Simulation already started");
        }

        if (typeof captureStationHistory !== "boolean") {
            throw new Error("Invalid station history option");
        }

        const stationHistory = captureStationHistory ? [] : null;
        this.started = true;

        this.clock.start();

        try {

            for (
                let i = 0;
                i < durationMinutes;
                i++
            ) {
                this.processMinute();

                // Opt-in, read-only observations after all minute events.
                if (stationHistory) {
                    stationHistory.push({
                        minute: i,
                        stations: Array.from(this.stations.values(), ({ station, queue }) => {
                            const inventory = station.getInventory();
                            const { waiting, served, expired } = queue.getState();
                            return {
                                stationId: station.id,
                                online: station.online,
                                charged: inventory.charged,
                                depleted: inventory.depleted,
                                charging: inventory.charging,
                                waiting, served, expired
                            };
                        })
                    });
                }
            }

        } finally {

            this.clock.pause();

        }

        const result = this.getResult();
        return stationHistory ? { ...result, stationHistory } : result;
    }


    // Aggregate network performance

    getMetrics() {

        let charged = 0;
        let depleted = 0;
        let charging = 0;

        let capacity = 0;

        let served = 0;
        let expired = 0;
        let waiting = 0;

        let onlineStations = 0;
        let stockoutStations = 0;

        let completedCharges = 0;

        let totalWaitMinutes = 0;


        for (const unit of this.stations.values()) {

            const inventory =
                unit.station.getInventory();

            const queue =
                unit.queue.getState();

            const chargeState =
                unit.charging.getState();


            charged += inventory.charged;

            depleted += inventory.depleted;

            charging += inventory.charging;

            capacity += inventory.capacity;


            served += queue.served;

            expired += queue.expired;

            waiting += queue.waiting;

            totalWaitMinutes += queue.totalWaitMinutes;


            completedCharges +=
                chargeState.completedCharges;


            if (unit.station.online) {

                onlineStations++;

                if (inventory.charged === 0) {
                    stockoutStations++;
                }
            }
        }


        const resolvedRequests = served + expired;

        return {

            scheduledDrivers: this.driverIds.size,

            arrived: this.totalArrivals,

            pendingArrivals:
                this.events.getState().pendingEvents,

            served,
            expired,
            waiting,

            charged,
            depleted,
            charging,

            totalInventory:
                charged + depleted + charging,

            capacity,

            totalStations: this.stations.size,

            onlineStations,

            stockoutStations,

            completedCharges,

            totalWaitMinutes,

            averageWaitMinutes:
                served > 0
                    ? totalWaitMinutes / served
                    : null,

            serviceRate:
                resolvedRequests > 0
                    ? served / resolvedRequests
                    : null,

            arrivalFulfillmentRate:
                this.totalArrivals > 0
                    ? served / this.totalArrivals
                    : null,

            batteryAvailability:
                charged / capacity
        };
    }


    // Return complete simulation results

    getResult() {

        return {

            clock: this.clock.getState(),

            disruptions: this.scenarios.getState(),

            metrics: this.getMetrics(),

            stations: Array.from(
                this.stations.values(),
                unit => ({

                    ...unit.station.getState(),

                    chargingState:
                        unit.charging.getState(),

                    queueState:
                        unit.queue.getState()

                })
            ),

            history: this.history.map(
                entry => ({ ...entry })
            )
        };
    }
}