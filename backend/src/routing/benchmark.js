// Paired, synthetic destination-selection experiment. No network or database writes.
import { checkStation, rankCandidates, stationCoordinate, HORIZON } from './engine.js';
import { VirtualStation } from '../digitalTwin/station.js';
import { ChargingManager } from '../digitalTwin/battery.js';
import { DriverWaitingQueue } from '../digitalTwin/events.js';
import { ScenarioSchedule } from '../digitalTwin/scenarios.js';
import { SeededRandom, samplePoisson } from '../digitalTwin/driver.js';

const EPOCH = Date.parse('2026-01-01T00:00:00Z');
const DEMAND_MINUTES = 60;
const RADIUS_KM = 20;
const MAX_WAIT = 20;
const MAX_QUEUE_MINUTES = 60;
const END_MINUTE = DEMAND_MINUTES + Math.ceil(RADIUS_KM / 25 * 60) + MAX_WAIT;
const round = n => Math.round(n * 100) / 100;
const mean = (sum, count) => count ? round(sum / count) : null;

const station = (id, charged, capacity, chargingSlots) => ({
  id, name: id, charged, capacity, depleted: capacity - charged, online: true,
  chargingSlots, chargingMinutes: 30
});

export const SCENARIOS = Object.freeze(['balanced', 'stock-pressure', 'outage']);
function configuration(name) {
  if (!SCENARIOS.includes(name)) throw new RangeError('Unknown benchmark scenario');
  const stations = name === 'balanced'
    ? [station('S01', 15, 20, 2), station('S02', 15, 20, 2), station('S05', 15, 20, 2)]
    : [station('S01', 3, 20, 1), station('S02', 18, 20, 2), station('S05', 15, 20, 2)];
  const rates = name === 'balanced' ? [4, 4, 4] : [10, 3, 3]; // expected requests per 15 minutes
  return { stations, rates, disruptions: name === 'outage' ? [
    { type: 'station-outage', stationId: 'S02', startMinute: 15, endMinute: 45 }
  ] : [] };
}

function requestsFor(config, seed) {
  const random = new SeededRandom(seed);
  const requests = [];
  for (let minute = 0; minute < DEMAND_MINUTES; minute += 15) {
    config.stations.forEach((s, i) => {
      const origin = stationCoordinate(s);
      const count = samplePoisson(config.rates[i], random);
      for (let j = 0; j < count; j++) {
        requests.push({ driverId: `D${requests.length + 1}`, minute: minute + Math.floor(random.next() * 15),
          origin: { lat: origin.lat + (random.next() - .5) * .012, lon: origin.lon + (random.next() - .5) * .012 } });
      }
    });
  }
  return requests.sort((a, b) => a.minute - b.minute || a.driverId.localeCompare(b.driverId));
}

// An exogenous stationary demand estimate; never reads realized future requests.
// This is not a call to the trained ML service and not an accuracy evaluation.
function forecastsAt(config, now) {
  return new Map(config.stations.map((s, i) => [s.id, {
    forecast_start: new Date(now).toISOString(),
    points: Array.from({ length: HORIZON / 15 }, () => ({ predicted_demand: config.rates[i] }))
  }]));
}

function evaluate(config, requests, policy) {
  const units = new Map(config.stations.map(s => {
    const station = new VirtualStation(s);
    return [s.id, { station, charging: new ChargingManager(station, s), queue: new DriverWaitingQueue(station, { maxWaitMinutes: MAX_WAIT }) }];
  }));
  const schedule = new ScenarioSchedule(units, config.disruptions);
  const initialInventory = [...units.values()].reduce((n, u) => n + u.station.getInventory().total, 0);
  const arriving = new Map();
  const departures = new Map();
  for (const request of requests) {
    if (!departures.has(request.minute)) departures.set(request.minute, []);
    departures.get(request.minute).push(request);
  }
  let dispatched = 0, unassigned = 0, served = 0, expired = 0, stockoutExpirations = 0, offlineExpirations = 0;
  let totalDistance = 0, totalTravel = 0, servedWait = 0;
  for (let minute = 0; minute <= END_MINUTE; minute++) {
    schedule.apply(minute);
    for (const [id, unit] of units) {
      if (schedule.hasPower(id, minute)) unit.charging.tick(minute);
      else unit.charging.pauseMinute(minute);
    }
    // Decisions see only current station state. Both policies use identical eligibility.
    const now = EPOCH + minute * 60_000;
    const forecasts = forecastsAt(config, now);
    for (const request of departures.get(minute) ?? []) {
      const candidates = [...units.values()].map(({station, queue}) => checkStation({
        id: station.id, name: station.name, online: station.online, charged: station.charged,
        capacity: station.capacity, queue: queue.getState().queued
      }, request.origin, RADIUS_KM, MAX_QUEUE_MINUTES)).filter(c => c.station);
      if (!candidates.length) { unassigned++; continue; }
      const bestId = policy === 'intelligent' ? rankCandidates(candidates, forecasts, now)[0].stationId : null;
      const selected = policy === 'nearest'
        ? [...candidates].sort((a,b) => a.distance - b.distance || a.station.id.localeCompare(b.station.id))[0]
        : candidates.find(c => c.station.id === bestId);
      const travel = Math.ceil(selected.etaMinutes);
      const arrivalMinute = minute + travel;
      const driver = { driverId: request.driverId, stationId: selected.station.id, arrivalMinute };
      if (!arriving.has(arrivalMinute)) arriving.set(arrivalMinute, []);
      arriving.get(arrivalMinute).push(driver);
      dispatched++; totalDistance += selected.distance; totalTravel += travel;
    }
    for (const driver of arriving.get(minute) ?? []) units.get(driver.stationId).queue.enqueue(driver);
    arriving.delete(minute);
    for (const [id, unit] of units) {
      const online = unit.station.online, empty = unit.station.charged === 0;
      const result = unit.queue.process(minute);
      served += result.served.length; expired += result.expired.length;
      servedWait += result.served.reduce((n, d) => n + d.waitMinutes, 0);
      if (!online) offlineExpirations += result.expired.length;
      else if (empty) stockoutExpirations += result.expired.length;
      if (schedule.hasPower(id, minute)) unit.charging.tick(minute);
    }
    if ([...units.values()].reduce((n,u)=>n+u.station.getInventory().total,0) !== initialInventory) throw new Error('Inventory conservation violated');
  }
  if (arriving.size || [...units.values()].some(u=>u.queue.getState().queued) || served + expired !== dispatched || dispatched + unassigned !== requests.length) throw new Error('Driver accounting violated');
  return { requested: requests.length, dispatched, unassigned, served, expired, stockoutExpirations, offlineExpirations,
    otherExpirations: expired - stockoutExpirations - offlineExpirations,
    successfulSwapRate: requests.length ? round(100 * served / requests.length) : null,
    averageWaitMinutes: mean(servedWait, served), averageTravelDistanceKm: mean(totalDistance, dispatched), averageTravelMinutes: mean(totalTravel, dispatched),
    totalServedWaitMinutes: servedWait, totalTravelDistanceKm: totalDistance, totalTravelMinutes: totalTravel };
}

export function runRoutingBenchmark({ scenario = 'stock-pressure', seed = 42 } = {}) {
  const config = configuration(scenario);
  const requests = requestsFor(config, seed);
  return { mode: 'synthetic-routing-benchmark', scenario, seed, demandMinutes: DEMAND_MINUTES,
    initialStations: config.stations, expectedRequestsPer15Minutes: config.rates, disruptions: config.disruptions,
    nearest: evaluate(config, requests, 'nearest'), intelligent: evaluate(config, requests, 'intelligent') };
}

export function summarizeRuns(runs, policy) {
  const sum = key => runs.reduce((n, r) => n + r[policy][key], 0);
  const requested = sum('requested'), served = sum('served'), dispatched = sum('dispatched');
  return { requested, dispatched, served, unassigned: sum('unassigned'), expired: sum('expired'),
    stockoutExpirations: sum('stockoutExpirations'), offlineExpirations: sum('offlineExpirations'),
    successfulSwapRate: requested ? round(100 * served / requested) : null,
    averageWaitMinutes: mean(sum('totalServedWaitMinutes'), served),
    averageTravelDistanceKm: mean(sum('totalTravelDistanceKm'), dispatched),
    averageTravelMinutes: mean(sum('totalTravelMinutes'), dispatched) };
}
