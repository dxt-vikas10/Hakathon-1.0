import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { getConfig } from '../src/config.js';
import { SwapDatabase } from '../src/db/database.js';
import { createApp } from '../src/server.js';

describe('SwapNexus HTTP API', () => {
  let db;
  let app;
  let baseUrl;

  before(async () => {
    db = new SwapDatabase(':memory:');
    const config = getConfig({
      PORT: '0',
      HOST: '127.0.0.1',
      CORS_ORIGIN: 'http://localhost:5173',
      AUTO_TICK: 'false'
    });
    app = createApp({ db, config });
    const bound = await app.start();
    baseUrl = `http://${bound.host}:${bound.port}`;
  });

  after(async () => {
    await app.stop();
    db.close();
  });

  it('serves CORS headers and handles OPTIONS preflight', async () => {
    const res = await fetch(`${baseUrl}/network`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' }
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.match(res.headers.get('access-control-allow-methods') || '', /GET/);
    assert.match(res.headers.get('access-control-allow-methods') || '', /PATCH/);
  });

  it('returns /network matching swapnexus-motion fetchSnapshot contract', async () => {
    const res = await fetch(`${baseUrl}/network`);
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.ok(Number.isFinite(data.timestamp));
    assert.ok(Array.isArray(data.stations));
    assert.equal(data.stations.length, 10);

    // Exact validation rule from swapnexus-motion/src/services/network.ts
    const valid = data.stations.every((s) =>
      typeof s.id === 'string' &&
      typeof s.name === 'string' &&
      typeof s.zone === 'string' &&
      [s.x, s.y, s.charged, s.capacity, s.demand, s.queue].every(Number.isFinite) &&
      s.capacity > 0 &&
      typeof s.online === 'boolean'
    );
    assert.equal(valid, true);
  });

  it('reports /, /health, and /network/summary', async () => {
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    const root = await rootRes.json();
    assert.equal(root.ok, true);
    assert.ok(Array.isArray(root.endpoints) && root.endpoints.includes('GET /network'));

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.stationsCount, 10);

    const summaryRes = await fetch(`${baseUrl}/network/summary`);
    assert.equal(summaryRes.status, 200);
    const summary = await summaryRes.json();
    assert.equal(summary.summary.totalStations, 10);
    assert.equal(summary.links.length, 12);
  });

  it('filters /stations and supports PATCH, swap, alerts, and reset', async () => {
    const filteredRes = await fetch(`${baseUrl}/stations?zone=East&status=At%20risk`);
    assert.equal(filteredRes.status, 200);
    const filtered = await filteredRes.json();
    assert.equal(filtered.stations.length, 1);
    assert.equal(filtered.stations[0].id, 'S05');

    // PATCH S01 offline and verify it shows up in /alerts
    const patchRes = await fetch(`${baseUrl}/stations/S01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ online: false })
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.status, 'Offline');

    // Offline swap returns 409
    const offlineSwap = await fetch(`${baseUrl}/stations/S01/swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 1 })
    });
    assert.equal(offlineSwap.status, 409);

    const alertsRes = await fetch(`${baseUrl}/alerts`);
    const alerts = await alertsRes.json();
    assert.ok(alerts.alerts.some((a) => a.id === 'S01'));

    // Swap at S03
    const swapRes = await fetch(`${baseUrl}/stations/S03/swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 2 })
    });
    assert.equal(swapRes.status, 200);
    const swapped = await swapRes.json();
    assert.equal(swapped.served, 2);
    assert.equal(swapped.station.charged, 29);

    // Reset restores seed state
    const resetRes = await fetch(`${baseUrl}/stations/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const s01After = await (await fetch(`${baseUrl}/stations/S01`)).json();
    assert.equal(s01After.online, true);
    assert.equal(s01After.charged, 22);
  });

  it('serves /forecast, /simulate, /routes, and /events with input validation', async () => {
    const forecastRes = await fetch(`${baseUrl}/forecast?range=30m`);
    assert.equal(forecastRes.status, 200);
    const forecast = await forecastRes.json();
    assert.equal(forecast.range, '30m');
    assert.equal(forecast.points.length, 12);

    const simRes = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: 'rush', intensity: 60 })
    });
    assert.equal(simRes.status, 200);
    const sim = await simRes.json();
    assert.equal(sim.scenario, 'rush');
    assert.ok(sim.after.served >= sim.before.served);
    assert.ok(Array.isArray(sim.after.transferPlan));

    const routesRes = await fetch(`${baseUrl}/routes?origin=S01&maxDistance=6`);
    assert.equal(routesRes.status, 200);
    const routes = await routesRes.json();
    assert.equal(routes.origin, 'S01');
    assert.ok(routes.routes.length > 0);

    const eventsRes = await fetch(`${baseUrl}/events?limit=10`);
    assert.equal(eventsRes.status, 200);
    const events = await eventsRes.json();
    assert.ok(events.events.length >= 3);

    // Validation errors return 400 / 404
    const badSim = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: 'invalid' })
    });
    assert.equal(badSim.status, 400);

    const missingStation = await fetch(`${baseUrl}/stations/S99`);
    assert.equal(missingStation.status, 404);
  });

  it('rejects non-object bodies without mutating station state', async () => {
    const before = db.getStation('S01');
    for (const [method, endpoint] of [['POST', '/simulate'], ['POST', '/stations/S01/swap'], ['PATCH', '/stations/S01'], ['POST', '/stations/reset']]) {
      for (const body of ['null', '[]', '42', 'true', '"text"', '{']) {
        const res = await fetch(`${baseUrl}${endpoint}`, { method, headers: {'Content-Type':'application/json'}, body });
        assert.equal(res.status, 400, `${method} ${endpoint}: ${body}`);
        assert.equal(typeof (await res.json()).error, 'string');
      }
    }
    assert.deepEqual(db.getStation('S01'), before);
  });

  it('preserves a swap completed while a PATCH body is still arriving', async () => {
    const before = db.getStation('S01');
    const started = once(app.server, 'request');
    let req;
    const response = new Promise((resolve, reject) => {
      req = http.request(`${baseUrl}/stations/S01`, {method:'PATCH', headers:{'Content-Type':'application/json'}}, res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => raw += chunk);
        res.on('end', () => resolve({status:res.statusCode, body:JSON.parse(raw)}));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.write('{"name":');
    });
    try {
      await started;
      const swap = await fetch(`${baseUrl}/stations/S01/swap`, {method:'POST', headers:{'Content-Type':'application/json'}, body:'{"count":1}'});
      assert.equal(swap.status, 200);
      assert.equal((await swap.json()).served, 1);
    } finally {
      req.end('"Renamed station"}');
    }
    const patched = await response;
    assert.equal(patched.status, 200);
    assert.equal(patched.body.name, 'Renamed station');
    assert.equal(patched.body.charged, before.charged - 1);
    assert.equal(db.getStation('S01').charged, before.charged - 1);
  });

});
