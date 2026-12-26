import test from 'node:test';
import assert from 'node:assert/strict';
import { runRoutingBenchmark, summarizeRuns, SCENARIOS } from '../src/routing/benchmark.js';

test('paired synthetic benchmark is deterministic and uses identical demand for each policy', () => {
  const result = runRoutingBenchmark({ seed: 42 });
  assert.deepEqual(result, runRoutingBenchmark({ seed: 42 }));
  assert.equal(result.nearest.requested, result.intelligent.requested);
  assert.ok(result.nearest.requested > 0);
});

test('all drivers accounted for in every scenario and seed, without assuming an improvement', () => {
  for (const scenario of SCENARIOS) for (const seed of [1, 42, 2026]) {
    const result = runRoutingBenchmark({ scenario, seed });
    for (const policy of ['nearest','intelligent']) {
      const r = result[policy];
      assert.equal(r.requested, r.dispatched + r.unassigned);
      assert.equal(r.dispatched, r.served + r.expired);
      assert.equal(r.expired, r.stockoutExpirations + r.offlineExpirations + r.otherExpirations);
      assert.ok(r.successfulSwapRate >= 0 && r.successfulSwapRate <= 100);
      assert.ok(r.averageWaitMinutes === null || r.averageWaitMinutes >= 0);
      assert.ok(r.averageTravelDistanceKm === null || r.averageTravelDistanceKm <= 20);
    }
  }
});

test('aggregates use driver-weighted denominators and handle empty sets', () => {
  const runs = [1, 2, 3].map(seed => runRoutingBenchmark({seed}));
  const s = summarizeRuns(runs, 'nearest');
  assert.equal(s.requested, runs.reduce((n,r)=>n+r.nearest.requested,0));
  assert.equal(s.served, runs.reduce((n,r)=>n+r.nearest.served,0));
  assert.equal(s.successfulSwapRate, Math.round(10000*s.served/s.requested)/100);
  assert.equal(summarizeRuns([], 'intelligent').averageWaitMinutes, null);
});

test('invalid scenario and seed are rejected', () => {
  assert.throws(()=>runRoutingBenchmark({ scenario:'unknown' }), /scenario/);
  assert.throws(()=>runRoutingBenchmark({ seed:-1 }), /seed/);
});
