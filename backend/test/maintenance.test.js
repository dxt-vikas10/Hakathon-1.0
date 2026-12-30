import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createMaintenanceApi, assessFault } from '../src/maintenance/api.js';

function fixture() {
  const stations = [
    { id: 'S01', name: 'Central', zone: 'Central', online: true, charged: 3 },
    { id: 'S02', name: 'Nearby', zone: 'Central', online: true, charged: 5 },
    { id: 'S03', name: 'Empty', zone: 'East', online: true, charged: 0 }
  ];
  const db = new DatabaseSync(':memory:');
  const api = createMaintenanceApi({ db, getStation: id => stations.find(s => s.id === id), listStations: () => stations });
  return { db, api, stations };
}
const operator = { role: 'operator', name: 'Operator' };
const admin = { role: 'admin', name: 'Verifier' };
const driver = { role: 'driver', name: 'Driver' };
const report = api => api('POST', '/maintenance/faults', {
  stationId: 'S01', category: 'power', description: 'Power cut reported', severity: 'high'
}, operator);

test('triage flags hazards without suggesting equipment handling', () => {
  const a = assessFault({ category: 'other', description: 'Smoke visible', severity: 'medium' }, { online: true, charged: 2 });
  assert.equal(a.urgency, 'immediate');
  assert.match(a.safetyNote, /Do not open/);
});

test('report, observe, assign, verify, and restore driver availability', () => {
  const { db, api } = fixture();
  try {
    const created = report(api);
    assert.equal(created.status, 201);
    const id = created.data.fault.id, base = `/maintenance/faults/${id}`;
    assert.equal(created.data.fault.assessment.likelyCause, 'Site power interruption');
    assert.equal(report(api).status, 409);
    const availability = () => api('GET', '/maintenance/availability', {}, driver).data.stations;
    assert.equal(availability()[0].available, false);
    assert.deepEqual(availability()[0].alternatives.map(s => s.id), ['S02']);
    assert.equal(api('GET', '/maintenance/faults', {}, driver).status, 403);
    assert.equal(api('POST', base + '/checks', { check: 'displayVisible', result: 'unknown' }, operator).status, 200);
    assert.equal(api('PATCH', base, { status: 'awaiting_verification' }, operator).status, 409);
    assert.equal(api('POST', base + '/assign', { assignee: 'Qualified team' }, operator).status, 200);
    assert.equal(api('PATCH', base, { status: 'in_progress' }, operator).status, 200);
    assert.equal(api('PATCH', base, { status: 'awaiting_verification' }, operator).status, 400);
    assert.equal(api('PATCH', base, { status: 'awaiting_verification', workNotes: 'Inspection completed by team.' }, operator).status, 200);
    const checks = { powerStable: true, chargerOperational: true, batteryChargeVerified: true, siteSafe: true };
    const proof = { inspectionNotes: 'Inspection record REF-12', qualifiedInspection: true, checks };
    assert.equal(api('POST', base + '/verify', proof, operator).status, 403);
    assert.equal(api('POST', base + '/verify', { inspectionNotes: 'Only notes' }, admin).status, 400);
    assert.equal(api('POST', base + '/verify', { ...proof, checks: { ...checks, siteSafe: false } }, admin).data.fault.status, 'in_progress');
    api('PATCH', base, { status: 'awaiting_verification', workNotes: 'Follow-up completed.' }, operator);
    const closed = api('POST', base + '/verify', proof, admin);
    assert.equal(closed.data.fault.status, 'closed');
    assert.ok(closed.data.fault.events.some(e => e.action === 'verification-failed'));
    assert.equal(availability()[0].available, true);
    assert.equal(api('POST', base + '/assign', { assignee: 'Other' }, operator).status, 409);
  } finally { db.close(); }
});

test('invalid reports and incomplete telemetry cannot close a case', () => {
  const { db, api, stations } = fixture();
  try {
    assert.equal(api('POST', '/maintenance/faults', { stationId: 'missing' }, operator).status, 400);
    const id = report(api).data.fault.id, base = `/maintenance/faults/${id}`;
    api('POST', base + '/assign', { assignee: 'Team' }, operator);
    api('PATCH', base, { status: 'in_progress' }, operator);
    api('PATCH', base, { status: 'awaiting_verification', workNotes: 'Work complete' }, operator);
    stations[0].online = false;
    const result = api('POST', base + '/verify', {
      qualifiedInspection: true, inspectionNotes: 'Ref 123',
      checks: { powerStable: true, chargerOperational: true, batteryChargeVerified: true, siteSafe: true }
    }, admin);
    assert.equal(result.data.fault.status, 'in_progress');
  } finally { db.close(); }
});

test('a hazardous observation escalates the queued response and cannot be downgraded by reassessment', () => {
  const { db, api } = fixture();
  try {
    const id = report(api).data.fault.id, base = `/maintenance/faults/${id}`;
    const result = api('POST', base + '/checks', { check: 'damageVisible', result: 'yes' }, operator);
    assert.equal(result.data.fault.assessment.urgency, 'immediate');
    assert.equal(result.data.fault.dispatch.team, 'Emergency response desk');
    assert.equal(api('POST', base + '/assess', {}, operator).data.fault.assessment.urgency, 'immediate');
  } finally { db.close(); }
});
