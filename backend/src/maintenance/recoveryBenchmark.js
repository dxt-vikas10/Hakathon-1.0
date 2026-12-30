// Deterministic illustrative scenario. All durations are assumptions, in minutes.
export const BENCHMARK_ASSUMPTIONS = Object.freeze({
  detection: 1, manualDispatch: 8, agentDispatch: 1, travel: 12,
  repair: 18, inspection: 4, driverArrivalInterval: 3
});
export function recoveryBenchmark(a = BENCHMARK_ASSUMPTIONS) {
  const run = dispatch => {
    const acknowledgedAt = a.detection + dispatch;
    const verifiedAt = acknowledgedAt + a.travel + a.repair + a.inspection;
    // Drivers arriving before the advisory reach the affected station.
    const visitsBeforeAdvisory = Math.ceil(acknowledgedAt / a.driverArrivalInterval);
    return { acknowledgedAt, verifiedAt, visitsBeforeAdvisory };
  };
  const manual = run(a.manualDispatch), agent = run(a.agentDispatch);
  return { assumptions: a, manual, agent,
    modeledMinutesSaved: manual.verifiedAt - agent.verifiedAt,
    modeledVisitsAvoided: manual.visitsBeforeAdvisory - agent.visitsBeforeAdvisory,
    mode: 'illustrative simulation, not measured performance' };
}
