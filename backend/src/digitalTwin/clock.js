export class SimulationClock {

    constructor(startMinute = 0) {

        if (
            !Number.isSafeInteger(startMinute) ||
            startMinute < 0
        ) {
            throw new Error("Invalid starting time");
        }

        this.startMinute = startMinute;
        this.currentMinute = startMinute;
        this.running = false;
    }


    start() {
        this.running = true;
    }


    pause() {
        this.running = false;
    }


    advance(minutes = 1) {

        if (
            !Number.isSafeInteger(minutes) ||
            minutes <= 0
        ) {
            throw new Error("Invalid time interval");
        }

        if (!this.running) {
            return this.currentMinute;
        }

        if (!Number.isSafeInteger(
            this.currentMinute + minutes
        )) {
            throw new Error("Simulation time overflow");
        }

        this.currentMinute += minutes;

        return this.currentMinute;
    }


    reset() {
        this.currentMinute = this.startMinute;
        this.running = false;
    }


    getTime() {
        return this.currentMinute;
    }


    getFormattedTime() {

        const hours = Math.floor(
            this.currentMinute / 60
        );

        const minutes = this.currentMinute % 60;

        return (
            String(hours).padStart(2, "0") +
            ":" +
            String(minutes).padStart(2, "0")
        );
    }


    getState() {

        return {
            currentMinute: this.currentMinute,
            formattedTime: this.getFormattedTime(),
            running: this.running
        };
    }
}