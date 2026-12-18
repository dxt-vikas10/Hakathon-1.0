import { apiFetch } from '../auth/client';


export type ForecastDuration = 30 | 60 | 120;


export interface ForecastPoint {
    interval_start: string;
    time: string;
    predicted_demand: number;
}


export interface MLForecastResponse {
    station_id: string;
    model: string;
    data_source: string;
    timezone: string;
    forecast_start: string;
    horizon_minutes: number;
    interval_minutes: number;
    total_predicted_demand: number;
    points: ForecastPoint[];
}


export interface MLMetricsResponse {
    model: string;
    data_source: string;

    metrics: {
        mae: number;
        rmse: number;
        r2: number;
        baseline_mae: number;
    };

    outperforms_baseline: boolean;
    evaluation?: {
        holdout_rows: number;
        original_random_forest_holdout: { mae: number };
        validation_candidates: { model: string; validation_mae: number }[];
    } | null;
}


async function request<T>(
    endpoint: string,
    signal?: AbortSignal
): Promise<T> {

    const timeout = AbortSignal.timeout(8000);

    const response = await apiFetch(
        endpoint,
        {
            signal: signal
                ? AbortSignal.any([signal, timeout])
                : timeout
        }
    );

    if (!response.ok) {

        const body = await response.json()
            .catch(() => null);

        throw new Error(
            body?.error ||
            `API request failed: ${response.status}`
        );
    }

    return response.json() as Promise<T>;
}


export async function getMLForecast(
    stationId: string,
    minutes: ForecastDuration,
    signal?: AbortSignal
): Promise<MLForecastResponse> {

    const params = new URLSearchParams({
        station_id: stationId,
        minutes: String(minutes)
    });

    const data = await request<MLForecastResponse>(
        `/ml/forecast?${params}`,
        signal
    );

    if (
        data.station_id !== stationId ||
        data.horizon_minutes !== minutes ||
        !Number.isFinite(data.total_predicted_demand) ||
        !Array.isArray(data.points) ||
        data.points.length !== minutes / 15 ||
        !data.points.every(
            p => Number.isFinite(p.predicted_demand)
                && p.predicted_demand >= 0
        )
    ) {
        throw new Error("Invalid ML forecast response");
    }

    return data;
}


export function getMLMetrics(
    signal?: AbortSignal
): Promise<MLMetricsResponse> {

    return request<MLMetricsResponse>(
        "/ml/metrics",
        signal
    );
}