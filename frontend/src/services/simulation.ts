import type {
    ForecastDuration,
    MLForecastResponse
} from "./ml";

const API_BASE = (
    import.meta.env.VITE_API_BASE_URL ||
    "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export type SimulationHorizon = ForecastDuration;

export type DisruptionType =
    | "station-outage"
    | "power-outage"
    | "demand-surge";

export interface VirtualStation {
    id: string;
    name: string;
    capacity: number;
    charged: number;
    depleted: number;
    chargingSlots: number;
    chargingMinutes: number;
    maxWaitMinutes: number;
    online: boolean;
}

export interface Disruption {
    type: DisruptionType;
    stationId: string;
    startMinute: number;
    endMinute: number;
    factor?: number;
}

export interface ScenarioDefinition {
    type: DisruptionType;
    name: string;
    description: string;
    example: Disruption;
}

export interface SimulationRequest {
    minutes: SimulationHorizon;
    seed: number;
    stations?: Array<
        Partial<Omit<VirtualStation, "name" | "id">>
        & { id: string }
    >;
    disruptions?: Disruption[];
}

export interface SimulationHealth {
    status: string;
    engineReady: boolean;
    mlServiceReady: boolean;
    model: string | null;
}

export interface TimelinePoint {
    minute: number;
    arrived: number;
    served: number;
    expired: number;
    waiting: number;
    charged: number;
    depleted: number;
    charging: number;
    totalInventory: number;
    capacity: number;
    onlineStations: number;
    totalStations: number;
    stockoutStations: number;
    averageWaitMinutes: number | null;
    arrivalFulfillmentRate: number | null;
    batteryAvailability: number;
}

export interface AdvancedMetrics {
    durationMinutes: number;
    totalStations: number;
    arrived: number;
    served: number;
    expired: number;
    waiting: number;
    fulfillmentRate: number | null;
    resolvedServiceRate: number | null;
    stationUptime: number;
    onlineStockoutRate: number | null;
    stockoutStationMinutes: number;
    offlineStationMinutes: number;
    stationServiceAvailability: number;
    averageBatteryAvailability: number;
    chargingUtilization: number;
    averageWaitMinutes: number | null;
    averageQueueLength: number;
    peakQueueLength: number;
    completedCharges: number;
    totalInventory: number;
    conservationPassed: boolean;
}

export interface SimulationStationResult {
    id: string;
    name: string;
    online: boolean;
    inventory: {
        charged: number;
        depleted: number;
        charging: number;
        total: number;
        capacity: number;
        emptySlots: number;
    };
    completedSwaps: number;
    unservedSwaps: number;
    serviceRate: number | null;
    queueState: {
        waiting: number;
        averageWaitMinutes: number | null;
    };
}

export interface SimulationResponse {
    success: boolean;
    mode: string;
    horizonMinutes: number;
    seed: number;
    forecastStart: string;
    forecasts: MLForecastResponse[];
    simulation: {
        clock: {
            currentMinute: number;
            formattedTime: string;
            running: boolean;
        };
        disruptions: Disruption[];
        stations: SimulationStationResult[];
        history: TimelinePoint[];
    };
    advancedMetrics: AdvancedMetrics;
}

async function request<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<T> {
    const timeout = AbortSignal.timeout(15000);

    const signal = options.signal
        ? AbortSignal.any([options.signal, timeout])
        : timeout;

    const response = await fetch(
        `${API_BASE}${endpoint}`,
        {
            ...options,
            signal
        }
    );

    const data = await response.json()
        .catch(() => null);

    if (!response.ok) {
        throw new Error(
            data?.error ||
            `API request failed: ${response.status}`
        );
    }

    if (data === null) {
        throw new Error("Invalid API response");
    }

    return data as T;
}

export function getSimulationHealth(
    signal?: AbortSignal
) {
    return request<SimulationHealth>(
        "/simulation/health",
        { signal }
    );
}

export function getSimulationStations(
    signal?: AbortSignal
) {
    return request<{
        count: number;
        stations: VirtualStation[];
    }>("/simulation/stations", { signal });
}

export function getSimulationScenarios(
    signal?: AbortSignal
) {
    return request<{
        supportedHorizons: SimulationHorizon[];
        scenarios: ScenarioDefinition[];
    }>("/simulation/scenarios", { signal });
}

export async function runSimulation(
    body: SimulationRequest,
    signal?: AbortSignal
): Promise<SimulationResponse> {
    const data = await request<SimulationResponse>(
        "/simulation/run",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body),
            signal
        }
    );

    if (
        data.success !== true ||
        data.horizonMinutes !== body.minutes ||
        !Array.isArray(data.simulation?.history) ||
        data.simulation.history.length !== body.minutes ||
        !Array.isArray(data.simulation?.stations) ||
        !Array.isArray(data.forecasts) ||
        !data.advancedMetrics
    ) {
        throw new Error("Invalid simulation response");
    }

    return data;
}