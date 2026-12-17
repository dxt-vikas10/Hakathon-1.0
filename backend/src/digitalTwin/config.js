/**
 * SwapNexus AI - Virtual Simulation Configuration
 */

export const SUPPORTED_HORIZONS = [30, 60, 120];

export const DEFAULT_SEED = 42;

export const DEFAULT_HORIZON = 60;

const DEFAULT_STATIONS = [
    {
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 4,
        depleted: 6,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20,
        online: true
    },
    {
        id: "S02",
        name: "Karol Bagh",
        capacity: 10,
        charged: 2,
        depleted: 8,
        chargingSlots: 2,
        chargingMinutes: 30,
        maxWaitMinutes: 20,
        online: true
    }
];

const SCENARIOS = [
    {
        type: "station-outage",
        name: "Station Outage",
        description: "Temporarily stops battery swaps.",
        example: {
            type: "station-outage",
            stationId: "S01",
            startMinute: 10,
            endMinute: 25
        }
    },
    {
        type: "power-outage",
        name: "Power Interruption",
        description: "Pauses virtual battery charging.",
        example: {
            type: "power-outage",
            stationId: "S02",
            startMinute: 15,
            endMinute: 30
        }
    },
    {
        type: "demand-surge",
        name: "Demand Surge",
        description: "Increases expected driver arrivals.",
        example: {
            type: "demand-surge",
            stationId: "S02",
            startMinute: 15,
            endMinute: 30,
            factor: 2
        }
    }
];

export function getDefaultStations() {
    return DEFAULT_STATIONS.map(station => ({
        ...station
    }));
}

export function getSupportedScenarios() {
    return structuredClone(SCENARIOS);
}