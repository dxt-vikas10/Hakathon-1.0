/**
 * Explain decisions without fabricating untested operational benefits.
 * The paired experiment evaluates only the initial exchange plan.
 */
export function createRecommendations(alerts, plan, benchmark, stationRisks) {
    const transfersUsed = plan.transfersUsed;
    const supported = transfersUsed > 0 && benchmark.preferredPolicy === "optimized";
    const status = transfersUsed === 0 ? "no-change" : supported ? "simulation-supported" : "not-supported";
    const delta = {
        additionalServed: benchmark.optimized.served - benchmark.baseline.served,
        expiredReduced: benchmark.baseline.expired - benchmark.optimized.expired,
        queueMinutesReduced: benchmark.baseline.totalQueueMinutes - benchmark.optimized.totalQueueMinutes
    };
    const deteriorations = stationRisks.flatMap(({ stationId, baseline, candidate }) =>
        Object.keys(baseline.events)
            .filter(type => candidate.events[type].frequency > baseline.events[type].frequency)
            .map(type => ({
                stationId, type, before: baseline.events[type].frequency,
                after: candidate.events[type].frequency
            }))
    );
    // Aggregate improvements cannot guarantee every station or seed benefits;
    // surface individual adverse changes rather than hiding them.
    const explanation = transfersUsed === 0
        ? "No useful exchange can be made under the initial forecast target and transfer budget."
        : supported
            ? "The initial exchange candidate ranks better across paired trials by unfulfilled arrivals, then expired requests, then queue-minutes. This is evidence for virtual review, not dispatch."
            : "The initial exchange candidate did not outperform the baseline under the paired operational objective; keep the original allocation for this experiment.";
    const network = {
        action: supported ? "review-virtual-redistribution" : "keep-baseline",
        status, title: supported ? "Review virtual redistribution candidate" : "Keep baseline allocation",
        explanation, transfersUsed, transfers: plan.transfers,
        delta, regressedTrials: benchmark.regressed, deteriorations
    };

    const advisory = alerts.map(alert => {
        let action, title, explanation;
        if (alert.type === "stockout") {
            action = "review-inventory";
            title = "Review inventory and charging coverage";
            const incoming = plan.transfers.filter(t => t.toStationId === alert.stationId);
            explanation = supported && incoming.length
                ? "The evaluated virtual exchange includes this station. Review its candidate risk frequency and network trade-offs before choosing a policy."
                : "Inspect charging availability and forecast demand; no station-specific alternative has been evaluated by this recommendation.";
        } else if (alert.type === "queue") {
            action = "review-congestion";
            title = "Review virtual queue pressure";
            explanation = "Inspect charging and waiting assumptions. Consider testing alternate station selection separately; rerouting and queue-capacity changes were not evaluated here.";
        } else {
            action = "review-availability";
            title = "Review unavailable station";
            explanation = "Review the configured initial status or simulated outage. Alternative destinations require the separate routing module; no route has been computed.";
        }
        return {
            alertId: alert.id, stationId: alert.stationId, action, title, explanation,
            status: "advisory-not-evaluated"
        };
    });
    return { network, advisory };
}
