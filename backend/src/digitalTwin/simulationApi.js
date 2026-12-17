/**
 * SwapNexus AI - Digital Twin REST API
 */

import {
    getMLForecast,
    getMLHealth
} from "../mlClient.js";

import {
    runLiveSimulation
} from "./liveSimulation.js";

import {
    SUPPORTED_HORIZONS,
    DEFAULT_SEED,
    DEFAULT_HORIZON,
    getDefaultStations,
    getSupportedScenarios
} from "./config.js";


class SimulationInputError extends Error {}


function requireCondition(condition, message) {

    if (!condition) {
        throw new SimulationInputError(message);
    }

}


function isIntegerInRange(value, min, max) {

    return Number.isSafeInteger(value) &&
        value >= min &&
        value <= max;

}


function isObject(value) {

    return value !== null &&
        typeof value === "object" &&
        !Array.isArray(value);

}


// Validate virtual station configurations

function validateStations(input) {

    const defaults = getDefaultStations();

    if (input === undefined) {
        return defaults;
    }

    requireCondition(
        Array.isArray(input) &&
        input.length > 0 &&
        input.length <= defaults.length,
        "Invalid stations array"
    );

    const allowedFields = new Set([
        "id",
        "capacity",
        "charged",
        "depleted",
        "chargingSlots",
        "chargingMinutes",
        "maxWaitMinutes",
        "online"
    ]);

    const usedIds = new Set();

    return input.map(patch => {

        requireCondition(
            isObject(patch),
            "Invalid station configuration"
        );

        requireCondition(
            Object.keys(patch).every(
                key => allowedFields.has(key)
            ),
            "Unsupported station configuration field"
        );

        const original = defaults.find(
            station => station.id === patch.id
        );

        requireCondition(
            Boolean(original),
            "Unknown simulation station"
        );

        requireCondition(
            !usedIds.has(patch.id),
            "Duplicate station identifier"
        );

        usedIds.add(patch.id);

        const station = {
            ...original,
            ...patch
        };

        requireCondition(
            isIntegerInRange(
                station.capacity, 1, 100
            ),
            "Station capacity must be between 1 and 100"
        );

        requireCondition(
            isIntegerInRange(
                station.charged, 0, station.capacity
            ) &&
            isIntegerInRange(
                station.depleted, 0, station.capacity
            ),
            "Invalid battery inventory"
        );

        requireCondition(
            station.charged + station.depleted
                <= station.capacity,
            "Battery inventory exceeds station capacity"
        );

        requireCondition(
            isIntegerInRange(
                station.chargingSlots,
                1,
                station.capacity
            ),
            "Invalid charging slot count"
        );

        requireCondition(
            isIntegerInRange(
                station.chargingMinutes, 1, 1440
            ),
            "Invalid virtual charging duration"
        );

        requireCondition(
            isIntegerInRange(
                station.maxWaitMinutes, 1, 1440
            ),
            "Invalid maximum waiting time"
        );

        requireCondition(
            typeof station.online === "boolean",
            "Station online must be a boolean"
        );

        return station;

    });

}


// Validate disruption scenarios

function validateDisruptions(input, stations, minutes) {

    if (input === undefined) {
        return [];
    }

    requireCondition(
        Array.isArray(input) && input.length <= 20,
        "Disruptions must be an array of at most 20 items"
    );

    const stationIds = new Set(
        stations.map(station => station.id)
    );

    const supportedTypes = new Set(
        getSupportedScenarios().map(
            scenario => scenario.type
        )
    );

    return input.map(disruption => {

        requireCondition(
            isObject(disruption),
            "Invalid disruption"
        );

        requireCondition(
            supportedTypes.has(disruption.type),
            "Unsupported disruption type"
        );

        requireCondition(
            stationIds.has(disruption.stationId),
            "Unknown disruption station"
        );

        requireCondition(
            isIntegerInRange(
                disruption.startMinute, 0, minutes - 1
            ) &&
            isIntegerInRange(
                disruption.endMinute, 1, minutes
            ) &&
            disruption.endMinute > disruption.startMinute,
            "Invalid disruption time range"
        );

        const validated = {
            type: disruption.type,
            stationId: disruption.stationId,
            startMinute: disruption.startMinute,
            endMinute: disruption.endMinute
        };

        if (disruption.type === "demand-surge") {

            requireCondition(
                Number.isFinite(disruption.factor) &&
                disruption.factor >= 1 &&
                disruption.factor <= 5,
                "Demand surge factor must be between 1 and 5"
            );

            requireCondition(
                disruption.startMinute % 15 === 0 &&
                disruption.endMinute % 15 === 0,
                "Demand surges must align with 15-minute intervals"
            );

            validated.factor = disruption.factor;

        }

        return validated;

    });

}


// Validate the entire simulation request

export function validateSimulationRequest(body = {}) {

    requireCondition(
        isObject(body),
        "Request body must be an object"
    );

    const allowedFields = new Set([
        "minutes",
        "seed",
        "stations",
        "disruptions"
    ]);

    requireCondition(
        Object.keys(body).every(
            key => allowedFields.has(key)
        ),
        "Unsupported simulation request field"
    );

    const minutes = body.minutes === undefined
        ? DEFAULT_HORIZON
        : body.minutes;

    const seed = body.seed === undefined
        ? DEFAULT_SEED
        : body.seed;

    requireCondition(
        SUPPORTED_HORIZONS.includes(minutes),
        "Simulation duration must be 30, 60 or 120 minutes"
    );

    requireCondition(
        isIntegerInRange(seed, 0, 4294967295),
        "Seed must be an unsigned 32-bit integer"
    );

    const stations = validateStations(body.stations);

    const disruptions = validateDisruptions(
        body.disruptions,
        stations,
        minutes
    );

    return {
        minutes,
        seed,
        stations,
        disruptions
    };

}


// Create API handlers

export function createSimulationApi({

    forecastProvider = getMLForecast,

    healthProvider = getMLHealth

} = {}) {

    return async function handleSimulationApi(
        method,
        pathname,
        body = {}
    ) {

        const routes = {
            "/simulation/health": "GET",
            "/simulation/stations": "GET",
            "/simulation/scenarios": "GET",
            "/simulation/run": "POST"
        };

        if (!Object.hasOwn(routes, pathname)) {

            return {
                status: 404,
                data: {
                    error: "Simulation route not found"
                }
            };

        }

        if (routes[pathname] !== method) {

            return {
                status: 405,
                allow: routes[pathname],
                data: {
                    error: "Method not allowed"
                }
            };

        }


        // Simulation health endpoint

        if (pathname === "/simulation/health") {

            try {

                const ml = await healthProvider();

                const ready =
                    ml.status === 200 &&
                    ml.data?.model_loaded === true;

                return {
                    status: ready ? 200 : 503,
                    data: {
                        status: ready
                            ? "healthy"
                            : "unavailable",

                        engineReady: true,

                        mlServiceReady: ready,

                        model: ml.data?.model ?? null
                    }
                };

            } catch {

                return {
                    status: 503,
                    data: {
                        status: "unavailable",
                        engineReady: true,
                        mlServiceReady: false,
                        model: null
                    }
                };

            }

        }


        // Station configuration endpoint

        if (pathname === "/simulation/stations") {

            const stations = getDefaultStations();

            return {
                status: 200,
                data: {
                    count: stations.length,
                    stations
                }
            };

        }


        // Supported scenarios endpoint

        if (pathname === "/simulation/scenarios") {

            return {
                status: 200,
                data: {
                    supportedHorizons: SUPPORTED_HORIZONS,
                    scenarios: getSupportedScenarios()
                }
            };

        }


        // Run simulation endpoint

        try {

            const options =
                validateSimulationRequest(body);

            const result = await runLiveSimulation({

                ...options,

                forecastProvider

            });

            return {
                status: 200,
                data: {
                    success: true,
                    ...result
                }
            };

        } catch (error) {

            if (error instanceof SimulationInputError) {

                return {
                    status: 400,
                    data: {
                        error: error.message
                    }
                };

            }

            if (
                /^ML service request failed|^ML forecast failed/
                    .test(error.message)
            ) {

                return {
                    status: 503,
                    data: {
                        error: "ML forecast service unavailable"
                    }
                };

            }

            if (
                /^Invalid forecast|^Forecast time windows/
                    .test(error.message)
            ) {

                return {
                    status: 502,
                    data: {
                        error: "Invalid or inconsistent ML forecast"
                    }
                };

            }

            return {
                status: 500,
                data: {
                    error: "Simulation execution failed"
                }
            };

        }

    };

}