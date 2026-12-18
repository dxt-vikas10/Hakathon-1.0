import { RISK_TYPES, SEVERITY_PRIORITY } from "./risk.js";

const TITLES = {
    stockout: "Online station stockout",
    queue: "Queue congestion",
    "station-outage": "Station unavailable"
};

/** Stable priority: severity, earliest observed minute, frequency, station ID, type. */
export function prioritizeAlerts(alerts) {
    return [...alerts].sort((a, b) =>
        SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity] ||
        a.earliestMinute - b.earliestMinute ||
        b.frequency - a.frequency ||
        a.stationId.localeCompare(b.stationId) || a.type.localeCompare(b.type)
    );
}

export function buildRiskAlerts(stations, { queueThreshold }) {
    const alerts = [];
    for (const station of stations) {
        for (const type of RISK_TYPES) {
            const event = station.events[type];
            if (event.occurrences === 0) continue;
            const condition = type === "stockout"
                ? "was online with zero charged batteries at the end of a minute"
                : type === "queue"
                    ? `had at least ${queueThreshold} waiting drivers at the end of a minute`
                    : "was offline at the end of a minute";
            alerts.push({
                id: `${station.stationId}:${type}`,
                stationId: station.stationId, stationName: station.name,
                type, title: TITLES[type], ...event,
                explanation: `${station.name} ${condition} in ${event.occurrences}/${event.trialCount} sampled baseline trials. Earliest observation: minute ${event.earliestMinute} (conditional synthetic forecast).`
            });
        }
    }
    return prioritizeAlerts(alerts);
}
