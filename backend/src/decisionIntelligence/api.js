import { getMLForecast } from "../mlClient.js";
import { validateOptimizationRequest } from "../optimization/optimizationApi.js";
import { runDecisionIntelligence } from "./service.js";

export function validateDecisionRequest(body = {}) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new Error("Request body must be an object");
    }
    const { queueThreshold = 2, trials = 10, ...optimization } = body;
    if (!Number.isSafeInteger(queueThreshold) || queueThreshold < 1 || queueThreshold > 100) {
        throw new Error("Queue threshold must be an integer between 1 and 100");
    }
    return { ...validateOptimizationRequest({ ...optimization, trials }), queueThreshold };
}

export function createDecisionApi({ forecastProvider = getMLForecast } = {}) {
    return async (method, pathname, body = {}) => {
        if (pathname !== "/decisions/review") {
            return { status: 404, data: { error: "Decision route not found" } };
        }
        if (method !== "POST") {
            return { status: 405, allow: "POST", data: { error: "Method not allowed" } };
        }
        let options;
        try {
            options = validateDecisionRequest(body);
        } catch (error) {
            return { status: 400, data: { error: error.message } };
        }
        try {
            const data = await runDecisionIntelligence({ ...options, forecastProvider });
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
            return { status: 500, data: { error: "Decision review failed" } };
        }
    };
}
