/**
 * SwapNexus AI - Python ML Service Client
 */

async function requestML(endpoint, params = {}) {

    const baseUrl =
        process.env.ML_SERVICE_URL ||
        'http://127.0.0.1:8001';

    const url = new URL(endpoint, baseUrl);

    for (const [key, value] of Object.entries(params)) {

        url.searchParams.set(
            key,
            String(value)
        );

    }

    const response = await fetch(url, {

        method: 'GET',

        headers: {
            'Accept': 'application/json'
        },

        signal: AbortSignal.timeout(5000)

    });

    const data = await response.json();

    return {
        status: response.status,
        data
    };

}


// Request demand prediction

export function getMLForecast(stationId, minutes) {

    return requestML('/predict', {

        station_id: stationId,
        minutes

    });

}


// Request model performance

export function getMLMetrics() {

    return requestML('/metrics');

}


// Check Python service health

export function getMLHealth() {

    return requestML('/health');

}