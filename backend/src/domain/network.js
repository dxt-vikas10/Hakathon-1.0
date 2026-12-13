export const VALID_SCENARIOS = new Set(['rush', 'outage', 'shortage']);
export const VALID_FORECAST_RANGES = new Set(['30m', '60m', '120m']);

/**
 * Compute operational health status matching swapnexus-motion/src/services/network.ts.
 * @param {{ online: boolean, charged: number, demand: number }} station
 * @returns {'Offline' | 'At risk' | 'Watch' | 'Healthy'}
 */
export function computeStatus(station) {
  if (!station.online) return 'Offline';
  if (station.charged < station.demand * 0.7) return 'At risk';
  if (station.charged < station.demand) return 'Watch';
  return 'Healthy';
}

/**
 * Enrich a raw station record with derived presentation fields.
 * @param {object} station
 */
export function enrichStation(station) {
  const status = computeStatus(station);
  const utilization = Math.round((station.charged / station.capacity) * 100);
  const deficit = Math.max(0, station.demand - station.charged);
  return {
    ...station,
    status,
    utilization,
    deficit
  };
}

/**
 * Validate and normalize a PATCH /stations/:id payload against existing station state.
 * @param {object} existing
 * @param {object} patch
 */
export function validateStationPatch(existing, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { error: 'Request body must be a JSON object' };
  }

  const allowedKeys = new Set(['name', 'zone', 'x', 'y', 'charged', 'capacity', 'demand', 'queue', 'online']);
  for (const key of Object.keys(patch)) {
    if (!allowedKeys.has(key)) {
      return { error: `Unknown field: ${key}` };
    }
  }

  const next = { ...existing };

  if ('name' in patch) {
    if (typeof patch.name !== 'string' || !patch.name.trim()) {
      return { error: 'name must be a non-empty string' };
    }
    next.name = patch.name.trim();
  }
  if ('zone' in patch) {
    if (typeof patch.zone !== 'string' || !patch.zone.trim()) {
      return { error: 'zone must be a non-empty string' };
    }
    next.zone = patch.zone.trim();
  }
  if ('online' in patch) {
    if (typeof patch.online !== 'boolean') {
      return { error: 'online must be a boolean' };
    }
    next.online = patch.online;
  }

  for (const intField of ['charged', 'capacity', 'demand', 'queue']) {
    if (intField in patch) {
      if (!Number.isInteger(patch[intField])) {
        return { error: `${intField} must be an integer` };
      }
      next[intField] = patch[intField];
    }
  }

  for (const coordField of ['x', 'y']) {
    if (coordField in patch) {
      if (typeof patch[coordField] !== 'number' || !Number.isFinite(patch[coordField])) {
        return { error: `${coordField} must be a finite number` };
      }
      if (patch[coordField] < 0 || patch[coordField] > 100) {
        return { error: `${coordField} must be between 0 and 100` };
      }
      next[coordField] = patch[coordField];
    }
  }

  if (next.capacity <= 0) {
    return { error: 'capacity must be greater than 0' };
  }
  if (next.charged < 0 || next.charged > next.capacity) {
    return { error: 'charged must be between 0 and capacity' };
  }
  if (next.demand < 0) {
    return { error: 'demand must be nonnegative' };
  }
  if (next.queue < 0) {
    return { error: 'queue must be nonnegative' };
  }

  return { value: next };
}

/**
 * Compute aggregate KPI summary and zone breakdown across all stations.
 * @param {Array<object>} stations
 */
export function computeSummary(stations) {
  const onlineStations = stations.filter((s) => s.online).length;
  const totalCapacity = stations.reduce((sum, s) => sum + s.capacity, 0);
  const totalCharged = stations.reduce((sum, s) => sum + s.charged, 0);
  const totalDemand = stations.reduce((sum, s) => sum + s.demand, 0);
  const totalQueue = stations.reduce((sum, s) => sum + s.queue, 0);
  const atRiskStations = stations.filter((s) => {
    const st = computeStatus(s);
    return st === 'At risk' || st === 'Offline';
  });

  const byZone = {};
  for (const s of stations) {
    if (!byZone[s.zone]) {
      byZone[s.zone] = { zone: s.zone, stations: 0, online: 0, charged: 0, capacity: 0, demand: 0, queue: 0 };
    }
    const z = byZone[s.zone];
    z.stations += 1;
    if (s.online) z.online += 1;
    z.charged += s.charged;
    z.capacity += s.capacity;
    z.demand += s.demand;
    z.queue += s.queue;
  }

  return {
    totalStations: stations.length,
    onlineStations,
    totalCharged,
    totalCapacity,
    utilizationPercent: totalCapacity > 0 ? Math.round((totalCharged / totalCapacity) * 100) : 0,
    totalDemand,
    totalQueue,
    atRiskCount: atRiskStations.length,
    zones: Object.values(byZone)
  };
}

/**
 * Compute illustrative demand outlook curve and per-station pressure matching App.tsx.
 * @param {Array<object>} stations
 * @param {string} [range]
 */
export function computeForecast(stations, range = '60m') {
  const normalizedRange = VALID_FORECAST_RANGES.has(range) ? range : '60m';
  const totalDemand = stations.reduce((sum, s) => sum + s.demand, 0);
  const multiplier = normalizedRange === '120m' ? 1.2 : normalizedRange === '30m' ? 0.82 : 1;
  const horizonMinutes = Number.parseInt(normalizedRange, 10);

  const points = Array.from({ length: 12 }, (_, i) => ({
    step: i + 1,
    offsetMinutes: Math.round(((i + 1) * horizonMinutes) / 12),
    estimatedDemand: Math.round(totalDemand * (0.56 + i * 0.047 + Math.sin(i * 1.4) * 0.105) * multiplier)
  }));

  const pressure = [...stations]
    .map((s) => ({
      id: s.id,
      name: s.name,
      zone: s.zone,
      demand: s.demand,
      charged: s.charged,
      capacity: s.capacity,
      gap: s.demand - s.charged,
      status: computeStatus(s)
    }))
    .sort((a, b) => b.gap - a.gap);

  return {
    range: normalizedRange,
    totalCurrentDemand: totalDemand,
    points,
    pressure
  };
}

/**
 * Run single simulation pass (baseline or greedy inventory redistribution).
 * Matches simulate() in swapnexus-motion/src/services/network.ts.
 * @param {Array<object>} stations
 * @param {'rush'|'outage'|'shortage'} scenario
 * @param {number} intensity
 * @param {boolean} optimize
 */
export function runSimulationPass(stations, scenario, intensity, optimize) {
  const next = stations.map((s, i) => ({
    ...s,
    online: Boolean(s.online && !(scenario === 'outage' && i === 0)),
    demand: Math.round(s.demand * (scenario === 'rush' ? 1 + intensity / 100 : 1)),
    charged: scenario === 'shortage' ? Math.floor(s.charged * (1 - intensity / 100)) : s.charged
  }));

  const demand = next.reduce((acc, s) => acc + s.demand, 0);
  let transfers = 0;
  const transferPlan = [];

  if (optimize) {
    for (const target of next) {
      if (!target.online) continue;
      let need = Math.max(0, target.demand - target.charged);
      for (const donor of next) {
        if (donor === target || !donor.online || need === 0) continue;
        const amount = Math.max(0, Math.min(need, donor.charged - donor.demand, target.capacity - target.charged));
        if (amount > 0) {
          target.charged += amount;
          donor.charged -= amount;
          need -= amount;
          transfers += amount;
          transferPlan.push({ from: donor.id, to: target.id, amount });
        }
      }
    }
  }

  const served = next.reduce((acc, s) => acc + (s.online ? Math.min(s.charged, s.demand) : 0), 0);
  return {
    demand,
    served,
    unserved: demand - served,
    transfers,
    transferPlan,
    stations: next
  };
}

/**
 * Run full baseline vs optimized comparison on identical station snapshot.
 * @param {Array<object>} stations
 * @param {'rush'|'outage'|'shortage'} scenario
 * @param {number} [intensity]
 */
export function simulateComparison(stations, scenario, intensity = 50) {
  const before = runSimulationPass(stations, scenario, intensity, false);
  const after = runSimulationPass(stations, scenario, intensity, true);
  const reductionPercent = before.unserved > 0
    ? Math.round(((before.unserved - after.unserved) / before.unserved) * 100)
    : 0;

  return {
    scenario,
    intensity,
    reductionPercent,
    before,
    after
  };
}

/**
 * Rank available online stations by schematic distance and queue depth matching App.tsx.
 * @param {Array<object>} stations
 * @param {string} originId
 * @param {number} [maxDistance]
 */
export function recommendRoutes(stations, originId, maxDistance = 8) {
  const start = stations.find((s) => s.id === originId);
  if (!start) return null;

  return stations
    .filter((s) => s.online && s.charged > 0)
    .map((s) => {
      const rawDist = Math.hypot(s.x - start.x, s.y - start.y) * 0.15;
      const distance = Math.round(rawDist * 10) / 10;
      const score = Math.round((s.queue * 2 + rawDist) * 100) / 100;
      return {
        ...enrichStation(s),
        distance,
        score
      };
    })
    .filter((s) => s.distance <= maxDistance)
    .sort((a, b) => a.score - b.score);
}

/**
 * Compute one synthetic telemetry tick matching nextDemo() in network.ts.
 * Offline stations keep their current inventory and queue.
 * @param {object} station
 * @param {() => number} [rng]
 */
export function computeNextStationTick(station, rng = Math.random) {
  if (!station.online) {
    return { charged: station.charged, queue: station.queue };
  }
  const delta = rng() < 0.5 ? -1 : 1;
  return {
    charged: Math.max(0, Math.min(station.capacity, station.charged + delta)),
    queue: Math.max(0, Math.min(12, station.queue - delta))
  };
}
