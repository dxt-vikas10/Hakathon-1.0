/**
 * SwapNexus AI
 * Live ML-Driven Digital Twin Simulation
 */

import {
    getMLForecast
} from "../mlClient.js";

import {
    DigitalTwinEngine
} from "./engine.js";

import {
    summarizeSimulation
} from "./metrics.js";


const SUPPORTED_HORIZONS = [30, 60, 120];

const INTERVAL_MINUTES = 15;


// Parse a timezone-aware forecast timestamp

function parseTimestamp(value) {

    if (
        typeof value !== "string" ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(value)
    ) {
        return NaN;
    }

    return Date.parse(value);

}


// Validate an ML forecast before simulation

export function validateForecast(
    forecast,
    stationId,
    minutes
) {

    const invalid = (message) => {

        throw new Error(
            `Invalid forecast for ${stationId}: ${message}`
        );

    };


    if (!forecast || typeof forecast !== "object") {

        invalid("Missing forecast data");

    }


    if (forecast.station_id !== stationId) {

        invalid("Station identifier mismatch");

    }


    if (forecast.horizon_minutes !== minutes) {

        invalid("Forecast horizon mismatch");

    }


    if (forecast.interval_minutes !== INTERVAL_MINUTES) {

        invalid("Unsupported forecast interval");

    }


    const startTime = parseTimestamp(
        forecast.forecast_start
    );


    if (!Number.isFinite(startTime)) {

        invalid("Invalid forecast start timestamp");

    }


    const expectedPoints =
        minutes / INTERVAL_MINUTES;


    if (
        !Array.isArray(forecast.points) ||
        forecast.points.length !== expectedPoints
    ) {

        invalid("Incorrect number of forecast points");

    }


    for (
        let index = 0;
        index < forecast.points.length;
        index++
    ) {

        const point = forecast.points[index];

        if (!point) {

            invalid(`Missing point at index ${index}`);

        }


        const demand = point.predicted_demand;


        if (
            !Number.isFinite(demand) ||
            demand < 0 ||
            demand > 100
        ) {

            invalid(`Invalid demand at index ${index}`);

        }


        const expectedTime =
            startTime +
            index * INTERVAL_MINUTES * 60_000;


        const actualTime = parseTimestamp(
            point.interval_start
        );


        if (actualTime !== expectedTime) {

            invalid(`Incorrect timestamp at index ${index}`);

        }

    }


    return startTime;

}


// Request one station forecast

async function fetchStationForecast(
    stationId,
    minutes,
    forecastProvider
) {

    let response;

    try {

        response = await forecastProvider(
            stationId,
            minutes
        );

    } catch (error) {

        throw new Error(

            `ML service request failed for ${stationId}: ` +
            error.message,

            { cause: error }

        );

    }


    if (response?.status !== 200) {

        throw new Error(

            `ML forecast failed for ${stationId}: ` +
            `HTTP ${response?.status ?? "unknown"}`

        );

    }


    const forecast = response.data;


    validateForecast(
        forecast,
        stationId,
        minutes
    );


    return forecast;

}


/** Fetch and validate one common forecast window for all policies. */
export async function fetchSimulationForecasts(
    stations, minutes, forecastProvider = getMLForecast
) {
    if (!SUPPORTED_HORIZONS.includes(minutes)) {
        throw new Error("Supported simulation horizons are 30, 60 and 120 minutes");
    }
    if (!Array.isArray(stations) || stations.length === 0) {
        throw new Error("At least one station is required");
    }
    if (typeof forecastProvider !== "function") {
        throw new Error("Invalid forecast provider");
    }
    // Retrieve all forecasts concurrently

    const forecasts = await Promise.all(

        stations.map(station =>

            fetchStationForecast(

                station.id,

                minutes,

                forecastProvider

            )

        )

    );


    // Ensure all forecasts describe the same time window

    const commonStartTime = parseTimestamp(
        forecasts[0].forecast_start
    );


    for (const forecast of forecasts) {

        if (
            parseTimestamp(forecast.forecast_start) !==
            commonStartTime
        ) {

            throw new Error(
                "Forecast time windows do not match across stations"
            );

        }

    }


    return forecasts;
}


// Main live simulation controller

export async function runLiveSimulation({

    stations,

    minutes = 60,

    seed = 42,

    disruptions = [],

    forecastProvider = getMLForecast

} = {}) {


    if (!SUPPORTED_HORIZONS.includes(minutes)) {

        throw new Error(
            "Supported simulation horizons are 30, 60 and 120 minutes"
        );

    }


    if (!Array.isArray(stations) || stations.length === 0) {

        throw new Error(
            "At least one station is required"
        );

    }


    if (typeof forecastProvider !== "function") {

        throw new Error(
            "Invalid forecast provider"
        );

    }


    // Initialize the virtual network

    const engine = new DigitalTwinEngine({

        stations,

        seed,

        disruptions

    });


    const forecasts = await fetchSimulationForecasts(
        stations, minutes, forecastProvider
    );


    // Generate reproducible driver arrival events

    for (const forecast of forecasts) {

        engine.scheduleForecast(forecast, 0);

    }


    // Execute the simulation

    const simulation = engine.run(minutes);


    // Evaluate the simulated network

    const advancedMetrics =
        summarizeSimulation(simulation);


    return {

        mode: "ml-driven",

        horizonMinutes: minutes,

        seed,

        forecastStart: forecasts[0].forecast_start,

        forecasts,

        simulation,

        advancedMetrics

    };

}