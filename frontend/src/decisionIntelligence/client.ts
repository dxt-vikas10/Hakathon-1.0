import type { SimulationRequest, VirtualStation } from "../services/simulation";
import type { Transfer } from "../services/optimization";

export interface DecisionRequest extends SimulationRequest {
    maxTransfers: number;
    trials: number;
    queueThreshold: number;
}

export type Severity = "none" | "low" | "medium" | "high" | "critical";
export type RiskType = "stockout" | "queue" | "station-outage";
export const riskTypes: RiskType[] = ["stockout", "queue", "station-outage"];

export interface RiskEvidence {
    occurrences: number;
    trialCount: number;
    frequency: number;
    earliestMinute: number | null;
    medianFirstMinute: number | null;
    meanEventMinutes: number;
    severity: Severity;
}
export interface StationRisk {
    stationId: string;
    name: string;
    initialCharged: number;
    initialOnline: boolean;
    capacity: number;
    riskScore: number;
    severity: Severity;
    events: Record<RiskType, RiskEvidence>;
    meanPeakQueue: number;
    servedAcrossTrials: number;
    expiredAcrossTrials: number;
    waitingAcrossTrials: number;
}
export interface Alert extends RiskEvidence {
    id: string;
    stationId: string;
    stationName: string;
    type: RiskType;
    title: string;
    explanation: string;
}
interface Totals {
    arrived: number;
    served: number;
    fulfillmentRate: number | null;
    expired: number;
    totalQueueMinutes: number;
}
export interface DecisionResponse {
    success: true;
    mode: "synthetic-decision-review";
    dataSource: "synthetic";
    horizonMinutes: number;
    forecastStart: string;
    seed: number;
    trialCount: number;
    queueThreshold: number;
    maxTransfers: number;
    stationRisks: Array<{
        stationId: string;
        name: string;
        predictedDemand: number;
        baseline: StationRisk;
        candidate: StationRisk;
    }>;
    allocations: { baseline: VirtualStation[]; candidate: VirtualStation[] };
    alerts: Alert[];
    recommendations: {
        network: {
            action: "review-virtual-redistribution" | "keep-baseline";
            status: "simulation-supported" | "no-change" | "not-supported";
            title: string;
            explanation: string;
            transfersUsed: number;
            transfers: Transfer[];
            delta: { additionalServed: number; expiredReduced: number; queueMinutesReduced: number };
            regressedTrials: number;
            deteriorations: Array<{ stationId: string; type: RiskType; before: number; after: number }>;
        };
        advisory: Array<{
            alertId: string; stationId: string; action: string;
            title: string; explanation: string; status: "advisory-not-evaluated";
        }>;
    };
    benchmark: {
        trials: number; improved: number; tied: number; regressed: number;
        preferredPolicy: "optimized" | "baseline"; baseline: Totals; optimized: Totals;
    };
    trials: Array<{
        seed: number; arrivalCount: number; arrivalScheduleHash: string;
        outcome: "improved" | "tied" | "regressed";
        baselineServed: number; candidateServed: number; conservationPassed: boolean;
    }>;
}

import { apiFetch } from "../auth/client";
const validNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
function validEvidence(value: unknown): value is RiskEvidence {
    const e = value as Partial<RiskEvidence> | null;
    return Boolean(e && validNumber(e.frequency) && e.frequency >= 0 && e.frequency <= 1 &&
        validNumber(e.occurrences) && validNumber(e.trialCount) &&
        (e.earliestMinute === null || validNumber(e.earliestMinute)) &&
        (e.medianFirstMinute === null || validNumber(e.medianFirstMinute)) &&
        validNumber(e.meanEventMinutes) && typeof e.severity === "string");
}

/** Keep the UI from interpreting an invalid response as a zero-risk result. */
export async function runDecisionReview(body: DecisionRequest, signal?: AbortSignal): Promise<DecisionResponse> {
    const timeout = AbortSignal.timeout(20000);
    const response = await apiFetch("/decisions/review", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || `Decision review failed (${response.status})`);
    if (data?.success !== true || data.mode !== "synthetic-decision-review" ||
        data.dataSource !== "synthetic" || data.trialCount !== body.trials ||
        data.horizonMinutes !== body.minutes || typeof data.forecastStart !== "string" ||
        !Array.isArray(data.stationRisks) || data.stationRisks.length === 0 ||
        !data.stationRisks.every((s: DecisionResponse["stationRisks"][number]) =>
            s && typeof s.stationId === "string" && validNumber(s.predictedDemand) &&
            [s.baseline, s.candidate].every(r => r && validNumber(r.riskScore) &&
                riskTypes.every(type => validEvidence(r.events?.[type])))) ||
        !Array.isArray(data.alerts) || !data.alerts.every((a: Alert) => validEvidence(a) &&
            typeof a.title === "string" && typeof a.explanation === "string") ||
        !Array.isArray(data.trials) || data.trials.length !== body.trials ||
        !data.benchmark?.baseline || !data.benchmark?.optimized ||
        !data.recommendations?.network || !Array.isArray(data.recommendations.network.transfers) ||
        !Array.isArray(data.recommendations.network.deteriorations) ||
        !data.recommendations.network.delta || !Array.isArray(data.recommendations.advisory)) {
        throw new Error("Invalid decision review response");
    }
    return data as DecisionResponse;
}
