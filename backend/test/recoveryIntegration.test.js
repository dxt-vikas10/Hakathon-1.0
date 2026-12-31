import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SwapDatabase } from '../src/db/database.js';
import { AuthStore } from '../src/auth/store.js';
import { createApp } from '../src/server.js';
import { getConfig } from '../src/config.js';
import { recoveryBenchmark } from '../src/maintenance/recoveryBenchmark.js';

test('Incident lock and scoped technician sessions work over HTTP', async () => {
  const db = new SwapDatabase(':memory:'), store = new AuthStore(db.db);
  const password = 'Test-only-password-123!';
  const op = await store.createUser({ username: 'operator1', name: 'Operator', password }, 'operator');
  const tech = await store.createUser({ username: 'tech1', name: 'Technician', password }, 'technician');
  store.setRecoveryIdentity(tech.id, 'T01', null);
  const app = createApp({ db, config: getConfig({ PORT: '0', AUTO_TICK: 'false' }), authRequired: true });
  const address = await app.start();
  const base = 'http://' + address.host + ':' + address.port;
  const cookie = id => 'swapnexus_session=' + store.createSession(id);
  const opCookie = cookie(op.id), techCookie = cookie(tech.id);
  const post = (path, body, session) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SwapNexus-Request': '1', Cookie: session },
    body: JSON.stringify(body)
  });
  try {
    const station = db.listStations().find(s => s.online && s.charged > 0);
    assert.equal((await post('/maintenance/simulator/events', { stationId: station.id, scenario: 'power_outage' }, opCookie)).status, 200);
    assert.equal((await post('/stations/' + station.id + '/swap', { count: 1 }, opCookie)).status, 409);
    assert.equal((await fetch(base + '/maintenance/technician/tasks', { headers: { Cookie: opCookie } })).status, 403);
    const inbox = await fetch(base + '/maintenance/technician/tasks', { headers: { Cookie: techCookie } });
    assert.equal(inbox.status, 200);
    const fault = (await inbox.json()).faults[0];
    assert.ok(fault.task.deliveredAt);
    assert.equal((await post('/maintenance/faults/' + fault.id + '/acknowledge', {}, opCookie)).status, 403);
    assert.equal((await post('/maintenance/faults/' + fault.id + '/acknowledge', {}, techCookie)).status, 200);
    const startWork = () => fetch(base + '/maintenance/faults/' + fault.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-SwapNexus-Request': '1', Cookie: techCookie },
      body: JSON.stringify({ status: 'in_progress' })
    });
    const concurrent = await Promise.all([startWork(), startWork()]);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
  } finally { await app.stop(); db.close(); }
});

test('Role migration preserves existing accounts and sessions', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE auth_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('driver','operator','admin')), salt TEXT NOT NULL,
      password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    INSERT INTO auth_users VALUES ('u','olduser','Old User','driver','salt','hash',1);
    INSERT INTO auth_sessions VALUES ('token','u',9999999999999);`);
  try {
    const store = new AuthStore(db);
    assert.equal(db.prepare('SELECT count(*) AS n FROM auth_sessions').get().n, 1);
    const tech = await store.createUser({ username: 'newtech', name: 'New Tech', password: 'Test-password-123!' }, 'technician');
    store.setRecoveryIdentity(tech.id, 'T01', null);
    assert.equal(store.getUser(store.createSession(tech.id)).technicianId, 'T01');
  } finally { db.close(); }
});

test('Benchmark reports assumptions and deterministic modeled outcomes', () => {
  const result = recoveryBenchmark();
  assert.equal(result.modeledMinutesSaved, result.manual.verifiedAt - result.agent.verifiedAt);
  assert.match(result.mode, /not measured/);
});
