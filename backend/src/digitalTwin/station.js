export class VirtualStation {

    constructor({
        id,
        name,
        capacity,
        charged,
        depleted = 0,
        online = true
    }) {

        // Validate station identity

        if (
            typeof id !== "string" ||
            !id.trim() ||
            typeof name !== "string" ||
            !name.trim()
        ) {
            throw new Error("Invalid station identity");
        }


        // Validate battery inventory

        if (
            ![capacity, charged, depleted].every(
                value =>
                    Number.isSafeInteger(value) &&
                    value >= 0
            ) ||
            capacity === 0
        ) {
            throw new Error("Invalid inventory");
        }


        if (charged + depleted > capacity) {
            throw new Error("Capacity exceeded");
        }


        if (typeof online !== "boolean") {
            throw new Error("Invalid station status");
        }


        // Station information

        this.id = id;
        this.name = name;
        this.capacity = capacity;


        // Battery inventory

       this.charged = charged;
       this.depleted = depleted;
       this.charging = 0;


        // Operational state

        this.online = online;


        // Performance counters

        this.completedSwaps = 0;
        this.unservedSwaps = 0;
    }


    // Process a driver request

    processSwap() {

        if (!this.online || this.charged === 0) {

            this.recordUnserved();

            return {
                success: false,
                stationId: this.id,
                reason: !this.online
                    ? "Station offline"
                    : "Battery stockout"
            };
        }


        // Give driver one charged battery

        this.charged--;


        // Receive one depleted battery

        this.depleted++;


        this.completedSwaps++;


        return {
            success: true,
            stationId: this.id,
            chargedRemaining: this.charged
        };
    }


    // Change station operational status

    setOnline(status) {

        if (typeof status !== "boolean") {
            throw new Error("Invalid station status");
        }

        this.online = status;
    }

    // charging
    startCharging() {

    if (!this.online || this.depleted === 0) {
        return false;
    }

    this.depleted--;
    this.charging++;

    return true;
}


    completeCharging() {

    if (this.charging === 0) {
        throw new Error("No battery is charging");
    }

    this.charging--;
    this.charged++;

    return true;
}
    // Calculate battery availability
    recordUnserved() {
    this.unservedSwaps++;
    }

    //
    getAvailability() {

        return this.charged / this.capacity;
    }


    // Calculate request service rate

    getServiceRate() {

        const total =
            this.completedSwaps +
            this.unservedSwaps;

        if (total === 0) {
            return null;
        }

        return this.completedSwaps / total;
    }


    // Return battery inventory

    getInventory() {

    const total =
        this.charged +
        this.depleted +
        this.charging;

    return {
        charged: this.charged,
        depleted: this.depleted,
        charging: this.charging,
        total,
        capacity: this.capacity,
        emptySlots: this.capacity - total
    };
    }

    // Return complete station state

    getState() {

        return {
            id: this.id,
            name: this.name,
            online: this.online,

            inventory: this.getInventory(),

            availability: this.getAvailability(),

            completedSwaps: this.completedSwaps,
            unservedSwaps: this.unservedSwaps,

            serviceRate: this.getServiceRate()
        };
    }
}