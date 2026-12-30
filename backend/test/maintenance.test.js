import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createMaintenanceApi, assessFault } from '../src/maintenance/api.js';
import {
  ACK_SLA_MS, TELEMETRY_MAX_AGE_MS, dispatchAgent, slaAgent, verificationAgent
} from '../src/maintenance/recoveryAgents.js';

const operator = { id: 'op', role: 'operator', name: 'Operator' };
const admin = { id: 'admin', role: 'admin', name: 'Verifier' };
const driver = { id: 'driver', role: 'driver', name: 'Driver' };
const tech = { id: 'tech', role: 'technician', name: 'Technician', technicianId: 'T01' };

function fixture() {
  const stations = [
    { id: 'S01', name: 'Central', zone: 'Central', online: true, charged: 3 },
    { id: 'S02', name: 'Nearby', zone: 'Central', online: true, charged: 5 },
    { id: 'S03', name: 'Empty', zone: 'East', online: true, charged: 0 }
  ];
  const db = new DatabaseSync(':memory:');
  const api = createMaintenanceApi({ db, getStation: id => stations.find(s => s.id === id), listStations: () => stations });
  const call = (method, path, body = {}, actor = operator) => api(method, path, body, actor);
  const simulate = scenario => call('POST', '/maintenance/simulator/events', { stationId: 'S01', scenario });
  return { db, api, call, simulate, stations };
}

test('triage and dispatch agents prioritize safety and qualified available teams', () => {
  const a = assessFault({ category: 'other', description: 'Smoke visible', severity: 'medium' }, { online: true, charged: 2 });
  assert.equal(a.urgency, 'immediate');
  assert.match(a.safetyNote, /Do not open/);
  const tech = dispatchAgent([
    { id: 'A', zone: 'Central', skills: ['power'], load: 1, capacity: 1, available: true },
    { id: 'B', zone: 'West', skills: ['power'], load: 0, capacity: 2, available: true }
  ], { zone: 'Central' }, 'power');
  assert.equal(tech.id, 'B');
});

test('telemetry detects a fault and the recovery workflow verifies fresh evidence', () => {
  const { db, call, simulate } = fixture();
  try {
    assert.equal(simulate('power_outage').status, 200);
    const fault = call('GET', '/maintenance/faults').data.faults[0];
    const base = `/maintenance/faults/${fault.id}`;
    assert.equal(fault.status, 'assigned');
    assert.equal(fault.task.technicianId, 'T01');
    assert.equal(fault.assessment.likelyCause, 'Site power interruption');
    const availability = () => call('GET', '/maintenance/availability', {}, driver).data.stations;
    assert.equal(availability()[0].available, false);
    assert.deepEqual(availability()[0].alternatives.map(s => s.id), ['S02']);
    assert.equal(call('GET', '/maintenance/faults', {}, driver).status, 403);
    assert.equal(call('PATCH', base, { status: 'in_progress' }, tech).status, 409);
    assert.equal(call('POST', base + '/acknowledge', {}, tech).status, 200);
    assert.equal(call('PATCH', base, { status: 'in_progress' }, tech).status, 200);
    assert.equal(call('PATCH', base, { status: 'awaiting_verification' }, tech).status, 400);
    call('PATCH', base, { status: 'awaiting_verification', workNotes: 'Qualified team completed work.' }, tech);
    const proof = { inspectionNotes: 'Inspection REF-12', qualifiedInspection: true,
      checks: { powerStable: true, chargerOperational: true, batteryChargeVerified: true, siteSafe: true } };
    assert.equal(call('POST', base + '/verify', proof, operator).status, 403);
    assert.equal(call('POST', base + '/verify', proof, admin).data.fault.status, 'in_progress');
    call('PATCH', base, { status: 'awaiting_verification', workNotes: 'Follow-up completed.' }, tech);
    simulate('recovered');
    const closed = call('POST', base + '/verify', proof, admin).data.fault;
    assert.equal(closed.status, 'closed');
    assert.equal(closed.task.status, 'completed');
    assert.ok(closed.events.some(e => e.action === 'verification-failed'));
    assert.equal(availability()[0].available, true);
  } finally { db.close(); }
});

test('stale telemetry and missing work evidence cannot verify', () => {
  const now = Date.now();
  const reading = { power: true, charger: true, charging: true, safe: true, charged: 2, observedAt: now - TELEMETRY_MAX_AGE_MS - 1 };
  assert.equal(verificationAgent(reading, now - 900000, now).passed, false);
  assert.equal(verificationAgent({ ...reading, observedAt: now }, now + 1, now).passed, false);
  assert.equal(verificationAgent(null, now, now).passed, false);
});

test('SLA escalation and advisory acknowledgement are idempotent', () => {
  const { db, api, call, simulate } = fixture();
  try {
    simulate('charger_fault');
    const fault = call('GET', '/maintenance/faults').data.faults[0];
    db.prepare('UPDATE recovery_tasks SET due_at=? WHERE fault_id=?').run(Date.now() - ACK_SLA_MS, fault.id);
    api.tick(); api.tick();
    const updated = call('GET', `/maintenance/faults/${fault.id}`).data.fault;
    assert.equal(updated.events.filter(e => e.action === 'sla-escalated').length, 1);
    for (let i = 0; i < 2; i++) call('POST', '/maintenance/advisories/ack', { stationId: 'S01' }, driver);
    assert.equal(call('GET', '/maintenance/operations').data.impact.advisoryAcknowledgements, 1);
  } finally { db.close(); }
});

test('hazards escalate and invalid simulation scenarios are rejected', () => {
  const { db, call, simulate } = fixture();
  try {
    assert.equal(simulate('unknown').status, 400);
    simulate('safety_alert');
    const fault = call('GET', '/maintenance/faults').data.faults[0];
    assert.equal(fault.assessment.urgency, 'immediate');
    assert.equal(fault.task.technicianId, 'T03');
    assert.equal(fault.dispatch.team, 'Emergency response desk');
    assert.equal(call('POST', '/maintenance/simulator/events', { stationId: 'S01', scenario: 'recovered' }, driver).status, 403);
  } finally { db.close(); }
});

test('Unavailable teams queue work and affected stations are excluded from routing', () => {
  const { db, api, call, simulate } = fixture();
  try {
    for (const id of ['T01', 'T03']) {
      assert.equal(call('PATCH', '/maintenance/technicians/' + id + '/availability', { available: false }).status, 200);
    }
    simulate('power_outage');
    const fault = call('GET', '/maintenance/faults').data.faults[0];
    assert.equal(fault.task.status, 'queued');
    assert.equal(api.routingStations().find(s => s.id === 'S01').online, false);
    call('PATCH', '/maintenance/technicians/T01/availability', { available: true });
    assert.equal(call('POST', '/maintenance/faults/' + fault.id + '/assign', { technicianId: 'T01' }).status, 200);
    assert.equal(call('PATCH', '/maintenance/technicians/UNKNOWN/availability', { available: true }).status, 404);
  } finally { db.close(); }
});

test('Technician and partner scopes protect work and station reports', () => {
  const { db, call, simulate } = fixture();
  try {
    simulate('power_outage');
    const f = call('GET', '/maintenance/faults').data.faults[0], base = '/maintenance/faults/' + f.id;
    const other = { id: 'other', role: 'technician', technicianId: 'T02' };
    const partner = { id: 'partner', role: 'partner', stationId: 'S02' };
    assert.equal(call('POST', base + '/acknowledge').status, 403);
    assert.equal(call('POST', base + '/acknowledge', {}, other).status, 403);
    assert.equal(call('GET', '/maintenance/technician/tasks', {}, other).data.faults.length, 0);
    assert.ok(call('GET', '/maintenance/technician/tasks', {}, tech).data.faults[0].task.deliveredAt);
    assert.equal(call('POST', '/maintenance/faults', { stationId: 'S01', category: 'power', description: 'Outage' }, partner).status, 403);
    assert.equal(call('POST', base + '/checks', { check: 'damageVisible', result: 'yes' }, partner).status, 403);
  } finally { db.close(); }
});

test('Reassignment preserves incident SLA and hazard pauses ongoing work', () => {
  const { db, api, call, simulate } = fixture();
  try {
    simulate('power_outage');
    let f = call('GET', '/maintenance/faults').data.faults[0], base = '/maintenance/faults/' + f.id;
    db.prepare('UPDATE recovery_tasks SET due_at=? WHERE fault_id=?').run(1, f.id);
    api.tick();
    call('POST', base + '/assign', { technicianId: 'T01' });
    f = call('GET', base).data.fault;
    assert.equal(f.task.dueAt, 1); assert.ok(f.task.escalatedAt);
    call('POST', base + '/acknowledge', {}, tech);
    call('PATCH', base, { status: 'in_progress' }, tech);
    simulate('safety_alert');
    f = call('GET', base).data.fault;
    assert.equal(f.status, 'assigned'); assert.equal(f.task.technicianId, 'T03');
    assert.equal(f.task.workStartedAt, null);
    assert.equal(call('PATCH', base, { status: 'awaiting_verification', workNotes: 'old work' }, tech).status, 403);
  } finally { db.close(); }
});

test('Stale telemetry is excluded and triggers a case on the next tick', () => {
  const { db, api, call, simulate } = fixture();
  try {
    simulate('recovered'); simulate('stale');
    assert.equal(api.routingStations().find(s => s.id === 'S01').online, false);
    api.tick();
    assert.equal(call('GET', '/maintenance/faults').data.faults[0].category, 'connectivity');
  } finally { db.close(); }
});

test('Offline base station cannot close on simulated recovery alone', () => {
  const { db, call, simulate, stations } = fixture();
  try {
    simulate('power_outage');
    const f = call('GET', '/maintenance/faults').data.faults[0], base = '/maintenance/faults/' + f.id;
    call('POST', base + '/acknowledge', {}, tech);
    call('PATCH', base, { status: 'in_progress' }, tech);
    call('PATCH', base, { status: 'awaiting_verification', workNotes: 'Qualified work' }, tech);
    stations[0].online = false; stations[0].charged = 0; simulate('recovered');
    const response = call('POST', base + '/verify', { qualifiedInspection: true, inspectionNotes: 'REF',
      checks: { powerStable: true, chargerOperational: true, batteryChargeVerified: true, siteSafe: true } }, admin);
    assert.equal(response.data.fault.status, 'in_progress');
  } finally { db.close(); }
});

test('Recommendations exclude incompatible stations and respect incidents', () => {
  const { db, call, simulate } = fixture();
  try {
    simulate('power_outage');
    const response = call('POST', '/maintenance/driver-recommendations',
      { originStationId: 'S01', batteryType: 'extended' }, driver);
    assert.equal(response.status, 200);
    assert.ok(response.data.stations.every(s => s.id === 'S02'));
    assert.equal(call('POST', '/maintenance/driver-recommendations', { originStationId: 'S01', batteryType: 'unknown' }, driver).status, 400);
  } finally { db.close(); }
});

test('Unavailable team is automatically replaced without extending the SLA', () => {
  const { db, api, call, simulate } = fixture();
  try {
    simulate('power_outage');
    const f = call('GET', '/maintenance/faults').data.faults[0];
    call('PATCH', '/maintenance/technicians/T01/availability', { available: false });
    api.tick();
    const updated = call('GET', '/maintenance/faults/' + f.id).data.fault;
    assert.equal(updated.task.technicianId, 'T03');
    assert.equal(updated.task.dueAt, f.task.dueAt);
    assert.ok(updated.events.some(e => e.action === 'team-unavailable'));
  } finally { db.close(); }
});

test('A new fault on the same station pauses work and records the earlier cause', () => {
  const { db, call, simulate } = fixture();
  try {
    simulate('power_outage');
    const f = call('GET', '/maintenance/faults').data.faults[0];
    call('POST', '/maintenance/faults/' + f.id + '/acknowledge', {}, tech);
    call('PATCH', '/maintenance/faults/' + f.id, { status: 'in_progress' }, tech);
    simulate('battery_fault');
    const updated = call('GET', '/maintenance/faults/' + f.id).data.fault;
    assert.equal(updated.status, 'assigned');
    assert.equal(updated.task.technicianId, 'T02');
    assert.equal(updated.task.workStartedAt, null);
    assert.ok(updated.events.some(e => e.action === 'additional-fault'));
  } finally { db.close(); }
});
