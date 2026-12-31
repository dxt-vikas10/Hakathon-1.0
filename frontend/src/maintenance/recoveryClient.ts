import { apiFetch } from '../auth/client';

export async function recoveryRequest<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await apiFetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Recovery request failed.');
  return data as T;
}

export type Technician = {
  id: string; name: string; zone: string; skills: string[];
  capacity: number; load: number; available: boolean;
};
export type Reading = {
  power: boolean; charger: boolean; charging: boolean; safe: boolean;
  charged: number; observedAt: number; source: 'simulator';
};
export type Operations = {
  mode: 'simulation'; technicians: Technician[];
  telemetry: { stationId: string; reading: Reading | null }[];
  overdue: number[];
  operations: { criticalOpen: number; slaBreaches: number; meanAcknowledgementMinutes: number | null };
  benchmark: {
    assumptions: Record<string, number>;
    manual: { acknowledgedAt: number; verifiedAt: number; visitsBeforeAdvisory: number };
    agent: { acknowledgedAt: number; verifiedAt: number; visitsBeforeAdvisory: number };
    modeledMinutesSaved: number; modeledVisitsAvoided: number; mode: string;
  };
  impact: {
    openCases: number; closedCases: number; meanRecoveryMinutes: number | null;
    openDowntimeMinutes: number; advisoryAcknowledgements: number;
  };
};
export type RecoveryTask = {
  technicianId: string | null; technician: string | null; status: string;
  assignedAt: number; dueAt: number; acknowledgedAt: number | null;
  workStartedAt: number | null; escalatedAt: number | null;
};
