import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_STATIONS } from '../src/seed.js';
import {
  computeForecast,
  computeNextStationTick,
  computeStatus,
  computeSummary,
  recommendRoutes,
  simulateComparison,
  validateStationPatch
} from '../src/domain/network.js';

describe('domain business logic', () => {
  it('classifies station statuses identically to the frontend contract', () => {
    assert.equal(computeStatus({ online: false, charged: 30, demand: 10 }), 'Offline');
    assert.equal(computeStatus({ online: true, charged: 6, demand: 10 }), 'At risk');
    assert.equal(computeStatus({ online: true, charged: 7, demand: 10 }), 'Watch');
    assert.equal(computeStatus({ online: true, charged: 10, demand: 10 }), 'Healthy');
  });

  it('validates station patch bounds and rejects invalid payloads', () => {
    const station = SEED_STATIONS[0];
    assert.equal(validateStationPatch(station, { charged: station.capacity + 1 }).error, 'charged must be between 0 and capacity');
    assert.equal(validateStationPatch(station, { charged: -1 }).error, 'charged must be between 0 and capacity');
    assert.equal(validateStationPatch(station, { capacity: 0 }).error, 'capacity must be greater than 0');
    assert.equal(validateStationPatch(station, { online: 'yes' }).error, 'online must be a boolean');
    assert.equal(validateStationPatch(station, { foo: 123 }).error, 'Unknown field: foo');

    const ok = validateStationPatch(station, { charged: 12, online: false });
    assert.equal(ok.error, undefined);
    assert.equal(ok.value.charged, 12);
    assert.equal(ok.value.online, false);
  });

  it('computes aggregate summary and zone totals accurately', () => {
    const summary = computeSummary(SEED_STATIONS);
    assert.equal(summary.totalStations, 10);
    assert.equal(summary.onlineStations, 10);
    assert.equal(summary.atRiskCount, 2);
    assert.equal(summary.zones.length, 5);
  });

  it('computes demand forecast points and sorted pressure rows', () => {
    const forecast60 = computeForecast(SEED_STATIONS, '60m');
    const forecast120 = computeForecast(SEED_STATIONS, '120m');
    assert.equal(forecast60.points.length, 12);
    assert.equal(forecast60.points[11].offsetMinutes, 60);
    assert.equal(forecast120.points[11].offsetMinutes, 120);
    assert.ok(forecast120.points[0].estimatedDemand >= forecast60.points[0].estimatedDemand);
    assert.equal(forecast60.pressure[0].id, 'S05');
  });

  it('reduces unmet demand with greedy inventory redistribution across rush, outage, and shortage', () => {
    for (const scenario of ['rush', 'outage', 'shortage']) {
      const result = simulateComparison(SEED_STATIONS, scenario, 50);
      assert.ok(result.after.served >= result.before.served);
      assert.ok(result.after.unserved <= result.before.unserved);
      assert.ok(result.after.transfers > 0);
      if (scenario === 'outage') {
        assert.equal(result.after.stations[0].online, false);
      }
    }
  });

  it('ranks driver routes by schematic distance and queue depth', () => {
    const routes = recommendRoutes(SEED_STATIONS, 'S01', 8);
    assert.ok(Array.isArray(routes) && routes.length > 0);
    assert.equal(routes[0].id, 'S01');
    for (let i = 1; i < routes.length; i += 1) {
      assert.ok(routes[i - 1].score <= routes[i].score);
      assert.ok(routes[i].distance <= 8);
    }
    assert.equal(recommendRoutes(SEED_STATIONS, 'UNKNOWN', 8), null);
  });

  it('keeps telemetry ticks within valid inventory and queue bounds', () => {
    const lowStation = { ...SEED_STATIONS[0], charged: 1, queue: 12 };
    const downTick = computeNextStationTick(lowStation, () => 0.1);
    assert.equal(downTick.charged, 0);
    const empty = { ...lowStation, charged: 0 };
    assert.equal(computeNextStationTick(empty, () => 0.1).charged, 0);
    assert.equal(computeNextStationTick(empty, () => 0.9).charged, 1);
    assert.equal(downTick.queue, 12);

    const offline = { ...SEED_STATIONS[0], online: false, charged: 5, queue: 4 };
    assert.deepEqual(computeNextStationTick(offline, () => 0.9), { charged: 5, queue: 4 });
  });
});
