import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SwapDatabase } from '../src/db/database.js';
import { createMaintenanceApi } from '../src/maintenance/api.js';

describe('maintenance API', () => {
  it('records a fault, provides advisory triage, and requires human verification to close', () => {
    const db = new SwapDatabase(':memory:');
    try {
      const api = createMaintenanceApi(db);
      const report = api('POST', '/maintenance/faults', {
        stationId: 'S01', category: 'connectivity',
        description: 'Station is not reporting telemetry.', severity: 'high'
      }, { name: 'Test operator' });
      assert.equal(report.status, 201);
      const id = report.data.fault.id;
      assert.equal(report.data.fault.status, 'reported');

      const assessment = api('POST', `/maintenance/faults/${id}/assess`);
      assert.equal(assessment.status, 200);
      assert.match(assessment.data.fault.assessment.safetyNote, /Advisory only/);

      const prematureClose = api('PATCH', `/maintenance/faults/${id}`, { status: 'closed' });
      assert.equal(prematureClose.status, 400);

      const verified = api('POST', `/maintenance/faults/${id}/verify`, {
        inspectionNotes: 'Qualified technician inspection completed; station cleared.'
      }, { name: 'Test verifier' });
      assert.equal(verified.status, 200);
      assert.equal(verified.data.fault.status, 'closed');
      assert.equal(verified.data.fault.verifiedBy, 'Test verifier');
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
