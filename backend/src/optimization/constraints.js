import { buildAllocation } from "./problem.js";

/**
 * Replay a pre-simulation exchange plan independently of the allocator.
 * A charged battery sent is paired with a depleted battery in return.
 * No intermediate station is allowed to both send and receive.
 */
export function verifyTransferPlan(problem, transfers, expectedAllocation) {
    if (!Array.isArray(transfers)) throw new Error("Invalid transfer plan");
    const indices = new Map(problem.stations.map((s, i) => [s.id, i]));
    const counts = problem.stations.map(s => s.charged);
    const sent = new Set();
    const received = new Set();
    let used = 0;

    for (const transfer of transfers) {
        const { fromStationId, toStationId, batteries } = transfer ?? {};
        if (!indices.has(fromStationId) || !indices.has(toStationId) ||
            fromStationId === toStationId) {
            throw new Error("Invalid transfer endpoints");
        }
        if (!Number.isSafeInteger(batteries) || batteries <= 0) {
            throw new Error("Invalid transfer quantity");
        }
        const from = indices.get(fromStationId);
        const to = indices.get(toStationId);
        if (!problem.stations[from].online || !problem.stations[to].online) {
            throw new Error("Transfer involves an offline station");
        }
        if (received.has(fromStationId) || sent.has(toStationId)) {
            throw new Error("Relay or circular transfers are not supported");
        }
        const receiverInventory =
            problem.stations[to].charged + problem.stations[to].depleted;
        if (counts[from] < batteries || receiverInventory - counts[to] < batteries) {
            throw new Error("Transfer exceeds available exchange inventory");
        }
        if (batteries > problem.maxTransfers - used) {
            throw new Error("Transfer budget exceeded");
        }

        counts[from] -= batteries;
        counts[to] += batteries;
        used += batteries;
        sent.add(fromStationId);
        received.add(toStationId);
    }
    const replayed = buildAllocation(problem, counts);
    if (replayed.transfersUsed !== used) throw new Error("Transfer accounting mismatch");
    if (expectedAllocation !== undefined) {
        const expected = expectedAllocation?.stations;
        if (!Array.isArray(expected) || expected.length !== replayed.stations.length ||
            expectedAllocation.transfersUsed !== used ||
            replayed.stations.some((s, i) =>
                s.id !== expected[i]?.id ||
                s.charged !== expected[i]?.charged ||
                s.depleted !== expected[i]?.depleted)) {
            throw new Error("Transfer plan does not match candidate allocation");
        }
    }
    return { valid: true, transfersUsed: used, stations: replayed.stations };
}
