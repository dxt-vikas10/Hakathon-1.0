import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SwapDatabase } from '../src/db/database.js';
import { createMaintenanceApi } from '../src/maintenance/api.js';

describe('maintenance API', () => {
  it('enforces the full fault-to-verification workflow', () => {
    const db = new SwapDatabase(':memory:');
    try {
      const api = createMaintenanceApi(db);
      const operator = { name: 'Test operator', role: 'operator' };
      const report = api('POST', '/maintenance/faults', {
        stationId: 'S01', category: 'connectivity',
        description: 'Station is not reporting telemetry.', severity: 'high'
      }, operator);
      assert.equal(report.status, 201);
      const id = report.data.fault.id;
      assert.equal(report.data.fault.status, 'reported');

      const assessment = api('POST', `/maintenance/faults/${id}/assess`);
      assert.equal(assessment.status, 200);
      assert.match(assessment.data.fault.assessment.safetyNote, /Advisory only/);
      assert.match(assessment.data.fault.assessment.likelyCause, /Network interruption/);
      assert.ok(assessment.data.fault.assessment.partnerChecks.length >= 2);
      assert.match(assessment.data.fault.assessment.driverImpact, /potentially unavailable/);

      const prematureClose = api('POST', `/maintenance/faults/${id}/verify`, {
        inspectionNotes: 'Inspection completed.'
      }, { name: 'Test verifier', role: 'admin' });
      assert.equal(prematureClose.status, 409);

      const assigned = api('POST', `/maintenance/faults/${id}/assign`, {
        assignee: 'Qualified technician team'
      }, operator);
      assert.equal(assigned.status, 200);
      assert.equal(assigned.data.fault.status, 'assigned');

      const skippedWork = api('PATCH', `/maintenance/faults/${id}`, {
        status: 'awaiting_verification'
      }, operator);
      assert.equal(skippedWork.status, 409);

      const started = api('PATCH', `/maintenance/faults/${id}`, {
        status: 'in_progress'
      }, operator);
      assert.equal(started.status, 200);
      assert.equal(started.data.fault.status, 'in_progress');

      const awaiting = api('PATCH', `/maintenance/faults/${id}`, {
        status: 'awaiting_verification'
      }, operator);
      assert.equal(awaiting.status, 200);
      assert.equal(awaiting.data.fault.status, 'awaiting_verification');

      const operatorVerification = api('POST', `/maintenance/faults/${id}/verify`, {
        inspectionNotes: 'Inspection completed.'
      }, operator);
      assert.equal(operatorVerification.status, 403);

      const verified = api('POST', `/maintenance/faults/${id}/verify`, {
        inspectionNotes: 'Qualified technician inspection completed; station cleared.'
      }, { name: 'Test administrator', role: 'admin' });
      assert.equal(verified.status, 200);
      assert.equal(verified.data.fault.status, 'closed');
      assert.equal(verified.data.fault.verifiedBy, 'Test administrator');

      const reopen = api('PATCH', `/maintenance/faults/${id}`, {
        status: 'in_progress'
      }, operator);
      assert.equal(reopen.status, 409);
    } finally {
      db.close();
    }
  });

  it('rejects invalid station IDs and unsupported categories', () => {
    const db = new SwapDatabase(':memory:');
    try {
      const api = createMaintenanceApi(db);
      assert.equal(api('POST', '/maintenance/faults', {
        stationId: 'UNKNOWN', category: 'other', description: 'Issue'
      }).status, 400);
      assert.equal(api('POST', '/maintenance/faults', {
        stationId: 'S01', category: 'unsafe-category', description: 'Issue'
      }).status, 400);
    } finally {
      db.close();
    }
  });
});
