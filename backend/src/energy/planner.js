// Hourly, loss-aware planning for a hypothetical station charging session.
// All power limits and tariffs are scenario inputs, not measured telemetry.
const rules = {
  packs: [1, 100, true],
  packKwh: [0.1, 200],
  efficiency: [0.5, 1],
  chargerCount: [1, 100, true],
  chargerKw: [0.1, 500],
  siteKw: [0.1, 5000],
  offPeakRate: [0, 1000],
  peakRate: [0, 1000],
  startHour: [0, 23, true],
  hours: [1, 24, true],
  peakStart: [0, 23, true],
  peakEnd: [0, 23, true]
};

export function validatePlan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Expected an object';
  if (typeof input.stationId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.stationId)) return 'Invalid stationId';
  for (const key of Object.keys(input)) {
    if (key !== 'stationId' && !Object.hasOwn(rules, key)) return 'Unknown field: ' + key;
  }
  for (const [key, [min, max, integer]] of Object.entries(rules)) {
    const n = input[key];
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      return key + ' must be ' + (integer ? 'an integer ' : 'a number ') + 'between ' + min + ' and ' + max;
    }
  }
  if (input.peakStart === input.peakEnd) return 'Peak start and end must differ';
  return null;
}

const round = n => Math.round(n * 1000000) / 1000000;
function isPeak(hour, start, end) {
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function planEnergy(station, input) {
  const error = validatePlan(input);
  if (error) throw new RangeError(error);
  const {packs, packKwh, efficiency, chargerCount, chargerKw, siteKw,
    startHour, hours, peakStart, peakEnd, offPeakRate, peakRate} = input;
  // Capacity minus charged inventory is only an upper bound on available empty slots.
  const eligiblePacks = Math.min(packs, Math.max(0, station.capacity - station.charged));
  const powerKw = station.online ? Math.min(siteKw, chargerCount * chargerKw) : 0;
  const requiredGridKwh = eligiblePacks * packKwh / efficiency;
  const slots = Array.from({length: hours}, (_, index) => {
    const hour = (startHour + index) % 24;
    const peak = isPeak(hour, peakStart, peakEnd);
    return {index, hour, dayOffset: Math.floor((startHour + index) / 24), peak, rate: peak ? peakRate : offPeakRate};
  });
  function schedule(order) {
    let remaining = requiredGridKwh;
    const entries = slots.map(s => ({...s, gridKwh: 0}));
    for (const index of order) {
      const energy = Math.min(powerKw, Math.max(0, remaining));
      entries[index].gridKwh = energy;
      remaining -= energy;
    }
    const delivered = entries.reduce((n, s) => n + s.gridKwh, 0);
    const cost = entries.reduce((n, s) => n + s.gridKwh * s.rate, 0);
    return {
      gridKwh: round(delivered),
      batteryKwh: round(delivered * efficiency),
      cost: round(cost),
      peakKw: round(Math.max(0, ...entries.map(s => s.gridKwh))),
      unmetGridKwh: round(Math.max(0, remaining)),
      slots: entries.map(s => ({...s, gridKwh: round(s.gridKwh)}))
    };
  }
  const chronological = slots.map(s => s.index);
  const cheapest = [...slots].sort((a,b) => a.rate - b.rate || a.index - b.index).map(s => s.index);
  const immediate = schedule(chronological);
  const optimized = schedule(cheapest);
  const alerts = [];
  if (!station.online) alerts.push('Station is offline. No charging is scheduled.');
  if (eligiblePacks < packs) alerts.push('Requested packs exceed uncharged inventory slots.');
  if (optimized.unmetGridKwh > 0) alerts.push('Power or time limit prevents full charging within the window.');
  return {
    stationId: station.id, stationName: station.name, mode: 'scenario',
    requestedPacks: packs, eligiblePacks, powerKw: round(powerKw),
    requiredGridKwh: round(requiredGridKwh), immediate, optimized,
    estimatedSaving: round(immediate.cost - optimized.cost), alerts
  };
}
