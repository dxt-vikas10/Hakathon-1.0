export class EventQueue {

    constructor() {
        this.events = [];
        this.lastMinute = -1;
    }

    schedule(event) {

        if (
            !event ||
            typeof event.type !== "string" ||
            !event.type.trim() ||
            !Number.isSafeInteger(event.minute) ||
            event.minute < 0 ||
            event.minute < this.lastMinute
        ) {
            throw new Error("Invalid simulation event");
        }

        this.events.push({ ...event });

        this.events.sort(
            (a, b) => a.minute - b.minute
        );
    }

    drain(currentMinute) {

        if (
            !Number.isSafeInteger(currentMinute) ||
            currentMinute < 0 ||
            currentMinute < this.lastMinute
        ) {
            throw new Error("Invalid simulation time");
        }

        this.lastMinute = currentMinute;

        const ready = [];
        const pending = [];

        for (const event of this.events) {

            if (event.minute <= currentMinute) {
                ready.push(event);
            } else {
                pending.push(event);
            }

        }

        this.events = pending;

        return ready;
    }

    getState() {

        return {
            pendingEvents: this.events.length,

            nextEventMinute:
                this.events[0]?.minute ?? null
        };
    }
}


export class DriverWaitingQueue {

    constructor(station, {
        maxWaitMinutes = 20
    } = {}) {

        if (
            !Number.isSafeInteger(maxWaitMinutes) ||
            maxWaitMinutes <= 0
        ) {
            throw new Error("Invalid waiting limit");
        }

        this.station = station;
        this.maxWaitMinutes = maxWaitMinutes;

        this.queue = [];
        this.driverIds = new Set();

        this.served = 0;
        this.expired = 0;

        this.totalWaitMinutes = 0;
        this.totalExpiredWaitMinutes = 0;

        this.lastMinute = -1;
    }


    enqueue(driver) {

        if (
            !driver ||
            typeof driver.driverId !== "string" ||
            !driver.driverId.trim() ||
            driver.stationId !== this.station.id ||
            !Number.isSafeInteger(driver.arrivalMinute) ||
            driver.arrivalMinute < 0 ||
            driver.arrivalMinute < this.lastMinute
        ) {
            throw new Error("Invalid driver");
        }

        if (this.driverIds.has(driver.driverId)) {
            throw new Error("Duplicate driver");
        }

        this.driverIds.add(driver.driverId);

        this.queue.push({
            ...driver,
            status: "waiting"
        });

        // Oldest arrival receives priority.

        this.queue.sort(
            (a, b) =>
                a.arrivalMinute - b.arrivalMinute
        );
    }


    process(currentMinute) {

        if (
            !Number.isSafeInteger(currentMinute) ||
            currentMinute < 0 ||
            currentMinute < this.lastMinute
        ) {
            throw new Error("Invalid simulation time");
        }

        this.lastMinute = currentMinute;

        const served = [];
        const expired = [];
        const remaining = [];


        // Step A: Expire drivers who have waited
        // for their maximum allowed duration.

        for (const driver of this.queue) {

            const waitMinutes =
                currentMinute - driver.arrivalMinute;

            if (waitMinutes >= this.maxWaitMinutes) {

                expired.push({
                    ...driver,
                    status: "expired",
                    exitMinute: currentMinute,
                    waitMinutes
                });

                this.expired++;

                this.totalExpiredWaitMinutes +=
                    waitMinutes;

                this.station.recordUnserved();

            } else {

                remaining.push(driver);

            }
        }

        this.queue = remaining;


        // Step B: Serve waiting drivers in FIFO order.

        while (
            this.queue.length > 0 &&
            this.station.online &&
            this.station.charged > 0
        ) {

            const driver = this.queue[0];

            if (driver.arrivalMinute > currentMinute) {
                break;
            }

            const result = this.station.processSwap();

            if (!result.success) {
                break;
            }

            this.queue.shift();

            const waitMinutes =
                currentMinute - driver.arrivalMinute;

            served.push({
                ...driver,
                status: "served",
                servedMinute: currentMinute,
                waitMinutes
            });

            this.served++;

            this.totalWaitMinutes += waitMinutes;
        }


        return {
            minute: currentMinute,
            served,
            expired,
            waiting: this.queue.filter(
                driver =>
                    driver.arrivalMinute <= currentMinute
            ).length
        };
    }


    getState() {

        return {

            stationId: this.station.id,

            waiting: this.queue.filter(
                driver =>
                    driver.arrivalMinute <= this.lastMinute
            ).length,

            queued: this.queue.length,

            served: this.served,

            expired: this.expired,

            maxWaitMinutes: this.maxWaitMinutes,

            totalWaitMinutes:
                this.totalWaitMinutes,

            totalExpiredWaitMinutes:
                this.totalExpiredWaitMinutes,

            averageWaitMinutes:
                this.served > 0
                    ? this.totalWaitMinutes / this.served
                    : null,

            drivers: this.queue.map(
                driver => ({ ...driver })
            )
        };
    }
}