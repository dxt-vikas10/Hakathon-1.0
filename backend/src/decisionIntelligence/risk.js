/**
 * Empirical event frequency across conditional synthetic simulation trials.
 * This is not a calibrated probability or a real station prediction.
 */
export const RISK_TYPES = Object.freeze(["stockout", "queue", "station-outage"]);

export const SEVERITY_PRIORITY = Object.freeze({
    critical: 4, high: 3, medium: 2, low: 1, none: 0
});

export function classifyRisk(frequency, earliestMinute) {
    if (!Number.isFinite(frequency) || frequency < 0 || frequency > 1 ||
        (frequency > 0 && (!Number.isSafeInteger(earliestMinute) || earliestMinute < 0))) {
        throw new Error("Invalid risk evidence");
    }
    if (frequency === 0) return "none";
    if (frequency >= 0.8 && earliestMinute <= 15) return "critical";
    if (frequency >= 0.6) return "high";
    if (frequency >= 0.3) return "medium";
    return "low";
}

function median(values) {
    if (!values.length) return null;
    values.sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

function summarizeEvent(records, trialCount) {
    const firstMinutes = records.filter(r => r.firstMinute !== null).map(r => r.firstMinute);
    const occurrences = firstMinutes.length;
    const frequency = occurrences / trialCount;
    const earliestMinute = occurrences ? Math.min(...firstMinutes) : null;
    return {
        occurrences, trialCount, frequency, earliestMinute,
        medianFirstMinute: median(firstMinutes),
        meanEventMinutes: records.reduce((sum, r) => sum + r.minutes, 0) / trialCount,
        severity: classifyRisk(frequency, earliestMinute)
    };
}

function validateSample(row, station) {
    if (typeof row.online !== "boolean" ||
        ![row.charged, row.depleted, row.charging, row.waiting, row.served, row.expired]
            .every(value => Number.isSafeInteger(value) && value >= 0) ||
        row.charged + row.depleted + row.charging !== station.charged + station.depleted) {
        throw new Error("Invalid station risk observation");
    }
}

/** One observation per station at the end of each simulated minute. */
export function summarizeStationRisks(stations, histories, { queueThreshold = 2 } = {}) {
    if (!Number.isSafeInteger(queueThreshold) || queueThreshold < 1 || queueThreshold > 100) {
        throw new Error("Invalid queue threshold");
    }
    if (!Array.isArray(stations) || !stations.length ||
        !Array.isArray(histories) || !histories.length ||
        !Array.isArray(histories[0]) || !histories[0].length) {
        throw new Error("Missing risk observations");
    }
    const stationMap = new Map(stations.map(s => [s.id, s]));
    if (stationMap.size !== stations.length) throw new Error("Duplicate risk station");
    const horizon = histories[0].length;
    const byStation = new Map(stations.map(s => [s.id, []]));

    for (const history of histories) {
        if (!Array.isArray(history) || history.length !== horizon) {
            throw new Error("Inconsistent risk timeline");
        }
        const trial = new Map(stations.map(s => [s.id, {
            events: Object.fromEntries(RISK_TYPES.map(type => [type, { firstMinute: null, minutes: 0 }])),
            peakQueue: 0, served: 0, expired: 0, waiting: 0
        }]));
        history.forEach((point, minute) => {
            if (point?.minute !== minute || !Array.isArray(point.stations) ||
                point.stations.length !== stations.length) {
                throw new Error("Invalid risk timeline");
            }
            const seen = new Set();
            for (const row of point.stations) {
                if (!row || !stationMap.has(row.stationId) || seen.has(row.stationId)) {
                    throw new Error("Unknown or duplicate risk observation");
                }
                seen.add(row.stationId);
                validateSample(row, stationMap.get(row.stationId));
                const record = trial.get(row.stationId);
                if (row.served < record.served || row.expired < record.expired) {
                    throw new Error("Non-monotonic risk counters");
                }
                const conditions = {
                    stockout: row.online && row.charged === 0,
                    queue: row.waiting >= queueThreshold,
                    "station-outage": !row.online
                };
                for (const type of RISK_TYPES) {
                    if (conditions[type]) {
                        const event = record.events[type];
                        event.firstMinute ??= minute;
                        event.minutes++;
                    }
                }
                record.peakQueue = Math.max(record.peakQueue, row.waiting);
                record.served = row.served;
                record.expired = row.expired;
                record.waiting = row.waiting;
            }
        });
        for (const [id, record] of trial) byStation.get(id).push(record);
    }

    return stations.map(station => {
        const records = byStation.get(station.id);
        const events = Object.fromEntries(RISK_TYPES.map(type => [
            type, summarizeEvent(records.map(r => r.events[type]), records.length)
        ]));
        const severity = RISK_TYPES.reduce((highest, type) =>
            SEVERITY_PRIORITY[events[type].severity] > SEVERITY_PRIORITY[highest]
                ? events[type].severity : highest, "none");
        // Max rather than sum: risk events overlap and must not be double-counted.
        const riskScore = Math.round(100 * Math.max(...RISK_TYPES.map(type => events[type].frequency)));
        return {
            stationId: station.id, name: station.name, initialCharged: station.charged,
            initialOnline: station.online, capacity: station.capacity, riskScore, severity,
            events,
            meanPeakQueue: records.reduce((sum, r) => sum + r.peakQueue, 0) / records.length,
            servedAcrossTrials: records.reduce((sum, r) => sum + r.served, 0),
            expiredAcrossTrials: records.reduce((sum, r) => sum + r.expired, 0),
            waitingAcrossTrials: records.reduce((sum, r) => sum + r.waiting, 0)
        };
    });
}
