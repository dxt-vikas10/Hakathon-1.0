export class ChargingManager {

    constructor(station, {
        chargingSlots = 2,
        chargingMinutes = 30
    } = {}) {

        if (
            !Number.isSafeInteger(chargingSlots) ||
            chargingSlots <= 0 ||
            chargingSlots > station.capacity
        ) {
            throw new Error("Invalid charging slots");
        }

        if (
            !Number.isSafeInteger(chargingMinutes) ||
            chargingMinutes <= 0
        ) {
            throw new Error("Invalid charging duration");
        }

        this.station = station;
        this.chargingSlots = chargingSlots;
        this.chargingMinutes = chargingMinutes;

        this.jobs = [];
        this.completedCharges = 0;
        this.lastMinute = 0;
        this.lastPowerOutageMinute = -1;
    }


    tick(currentMinute) {

        if (
            !Number.isSafeInteger(currentMinute) ||
            currentMinute < this.lastMinute
        ) {
            throw new Error("Invalid simulation time");
        }

        const finishMinute =
            currentMinute + this.chargingMinutes;

        if (!Number.isSafeInteger(finishMinute)) {
            throw new Error("Charging time overflow");
        }

        this.lastMinute = currentMinute;

        let completed = 0;
        let started = 0;


        // Complete eligible charging jobs

        const remainingJobs = [];

        for (const job of this.jobs) {

            if (job.finishMinute <= currentMinute) {

                this.station.completeCharging();

                this.completedCharges++;
                completed++;

            } else {

                remainingJobs.push(job);

            }
        }

        this.jobs = remainingJobs;


        // Start new jobs when slots are available

        while (
            this.station.online &&
            this.station.depleted > 0 &&
            this.jobs.length < this.chargingSlots
        ) {

            if (!this.station.startCharging()) {
                break;
            }

            this.jobs.push({
                startMinute: currentMinute,
                finishMinute
            });

            started++;
        }


        return {
            minute: currentMinute,
            started,
            completed,
            activeJobs: this.jobs.length
        };
    }


    getState() {

        return {
            stationId: this.station.id,

            chargingSlots: this.chargingSlots,

            chargingMinutes: this.chargingMinutes,

            activeJobs: this.jobs.length,

            availableSlots:
                this.chargingSlots - this.jobs.length,

            completedCharges: this.completedCharges,

            jobs: this.jobs.map(job => ({ ...job }))
        };
    }
    pauseMinute(currentMinute) {

    if (
        !Number.isSafeInteger(currentMinute) ||
        currentMinute < this.lastMinute ||
        currentMinute === this.lastPowerOutageMinute
    ) {
        throw new Error("Invalid power outage minute");
    }

    if (this.jobs.some(
        job => !Number.isSafeInteger(
            job.finishMinute + 1
        )
    )) {
        throw new Error("Charging time overflow");
    }

    // Extend each virtual charging job
    // by one simulated minute.

    for (const job of this.jobs) {

        job.finishMinute++;

    }

    this.lastMinute = currentMinute;

    this.lastPowerOutageMinute = currentMinute;

    return {
        minute: currentMinute,
        started: 0,
        completed: 0,
        activeJobs: this.jobs.length,
        powerAvailable: false
    };
    }
}