import type { AdvancedMetrics, SimulationRequest, VirtualStation } from "./simulation";

export interface OptimizationRequest extends SimulationRequest {
    maxTransfers: number;
    trials: number;
}

export interface Transfer {
    fromStationId: string;
    toStationId: string;
    batteries: number;
}

type Metrics = AdvancedMetrics & { totalQueueMinutes: number };
type Outcome = "improved" | "tied" | "regressed";
interface Trial {
    seed: number;
    arrivalCount: number;
    arrivalScheduleHash: string;
    outcome: Outcome;
    preferredPolicy: "optimized" | "baseline";
    baseline: Metrics;
    optimized: Metrics;
}
interface Totals {
    arrived: number;
    served: number;
    fulfillmentRate: number | null;
    expired: number;
    totalQueueMinutes: number;
}
interface Allocation {
    stations: VirtualStation[];
    transfersUsed: number;
    totalCharged: number;
    totalInventory: number;
}
export interface OptimizationResponse {
    success: true;
    mode: "synthetic-paired-benchmark";
    dataSource: "synthetic";
    horizonMinutes: number;
    forecastStart: string;
    seed: number;
    maxTransfers: number;
    demandByStation: Record<string, number>;
    plan: {
        baseline: { allocation: Allocation };
        optimized: { allocation: Allocation };
        transfers: Transfer[];
        transfersUsed: number;
        remainingBudget: number;
        improvement: {
            uncoveredDemandBefore: number;
            uncoveredDemandAfter: number;
            reduction: number;
            reductionPercentage: number;
        };
    };
    primary: Trial;
    trials: Trial[];
    benchmark: {
        trials: number;
        improved: number;
        tied: number;
        regressed: number;
        preferredPolicy: "optimized" | "baseline";
        baseline: Totals;
        optimized: Totals;
    };
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000")
    .replace(/\/+$/, "");

export async function runOptimization(
    body: OptimizationRequest, signal?: AbortSignal
): Promise<OptimizationResponse> {
    const timeout = AbortSignal.timeout(20000);
    const response = await fetch(`${API_BASE}/optimization/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(data?.error || `Optimization request failed (${response.status})`);
    }
    if (data?.success !== true || data.mode !== "synthetic-paired-benchmark" ||
        data.horizonMinutes !== body.minutes || !Array.isArray(data.trials) ||
        data.trials.length !== body.trials || !Array.isArray(data.plan?.transfers) ||
        !Array.isArray(data.plan?.baseline?.allocation?.stations) ||
        !Array.isArray(data.plan?.optimized?.allocation?.stations) ||
        !data.primary?.baseline || !data.primary?.optimized ||
        !data.benchmark?.baseline || !data.benchmark?.optimized) {
        throw new Error("Invalid optimization response");
    }
    return data as OptimizationResponse;
}
