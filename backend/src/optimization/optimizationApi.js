import { getMLForecast } from "../mlClient.js";
import { validateSimulationRequest } from "../digitalTwin/simulationApi.js";
import { runLiveOptimization } from "./evaluator.js";

export function validateOptimizationRequest(body = {}) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new Error("Request body must be an object");
    }
    const { maxTransfers = 3, trials = 3, ...simulation } = body;
    if (!Number.isSafeInteger(maxTransfers) || maxTransfers < 0 || maxTransfers > 200) {
        throw new Error("Transfer budget must be an integer between 0 and 200");
    }
    if (!Number.isSafeInteger(trials) || trials < 1 || trials > 10) {
        throw new Error("Trials must be an integer between 1 and 10");
    }
    return { ...validateSimulationRequest(simulation), maxTransfers, trials };
}

export function createOptimizationApi({ forecastProvider = getMLForecast } = {}) {
    return async (method, pathname, body = {}) => {
        if (pathname !== "/optimization/run") {
            return { status: 404, data: { error: "Optimization route not found" } };
        }
        if (method !== "POST") {
            return { status: 405, allow: "POST", data: { error: "Method not allowed" } };
        }
        let options;
        try {
            options = validateOptimizationRequest(body);
        } catch (error) {
            return { status: 400, data: { error: error.message } };
        }
        try {
            const data = await runLiveOptimization({ ...options, forecastProvider });
            return { status: 200, data: { success: true, ...data } };
        } catch (error) {
            if (/^ML service request failed|^ML forecast failed/.test(error.message)) {
                return { status: 503, data: { error: "ML forecast service unavailable" } };
            }
            if (/^Invalid forecast|^Forecast time windows/.test(error.message)) {
                return { status: 502, data: { error: "Invalid or inconsistent ML forecast" } };
            }
            if (/^Invalid adjusted demand|^Demand surge must align/.test(error.message)) {
                return { status: 400, data: { error: "Combined disruption demand exceeds the supported forecast range" } };
            }
            return { status: 500, data: { error: "Optimization execution failed" } };
        }
    };
}
