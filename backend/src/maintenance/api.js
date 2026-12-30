const CATEGORIES = new Set(['battery','charger','connectivity','payment','software','physical_damage','other']);
const SEVERITIES = new Set(['low','medium','high','critical']);
const STATUSES = new Set(['reported','assigned','in_progress','awaiting_verification','closed']);

function mapFault(row) {
  return {
    id: row.id,
    stationId: row.station_id,
    category: row.category,
    description: row.description,
    severity: row.severity,
    status: row.status,
    reporter: row.reporter,
    assignee: row.assignee,
    assessment: row.assessment ? JSON.parse(row.assessment) : null,
    inspectionNotes: row.inspection_notes,
    verifiedBy: row.verified_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at
  };
}

/**
 * Maintenance workflow API. AI-style triage is deliberately advisory:
 * it never performs repairs or changes station operating state.
 */
export function createMaintenanceApi(db) {
  // Some isolated API tests use a lightweight station-database stub without
  // exposing the underlying SQLite connection. Keep the rest of the app
  // bootable in that environment and report maintenance as unavailable.
  if (!db?.db || typeof db.db.exec !== 'function' || typeof db.db.prepare !== 'function') {
    return () => ({
      status: 503,
      data: { error: 'Maintenance storage is unavailable.' }
    });
  }

  db.db.exec(`
    CREATE TABLE IF NOT EXISTS maintenance_faults (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      station_id TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'reported',
      reporter TEXT NOT NULL,
      assignee TEXT,
      assessment TEXT,
      inspection_notes TEXT,
      verified_by TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      closed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS maintenance_faults_station_idx
      ON maintenance_faults(station_id, created_at DESC);
  `);

  const getRow = id => db.db.prepare('SELECT * FROM maintenance_faults WHERE id = ?').get(id);
  const listRows = db.db.prepare('SELECT * FROM maintenance_faults ORDER BY created_at DESC, id DESC');

  return (method, pathname, body = {}, actor = {}) => {
    if (pathname === '/maintenance/faults' && method === 'GET') {
      return { status: 200, data: { faults: listRows.all().map(mapFault) } };
    }

    if (pathname === '/maintenance/faults' && method === 'POST') {
      const stationId = typeof body.stationId === 'string' ? body.stationId.trim() : '';
      const category = typeof body.category === 'string' ? body.category : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const severity = typeof body.severity === 'string' ? body.severity : 'medium';
      if (!stationId || !db.getStation(stationId)) return { status: 400, data: { error: 'A valid stationId is required.' } };
      if (!CATEGORIES.has(category)) return { status: 400, data: { error: 'Unsupported fault category.' } };
      if (!description || description.length > 2000) return { status: 400, data: { error: 'Description must contain 1–2000 characters.' } };
      if (!SEVERITIES.has(severity)) return { status: 400, data: { error: 'Unsupported severity.' } };
      const now = Date.now();
      const result = db.db.prepare(`
        INSERT INTO maintenance_faults
          (station_id, category, description, severity, status, reporter, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'reported', ?, ?, ?)
      `).run(stationId, category, description, severity, String(actor.name || actor.id || 'operator'), now, now);
      return { status: 201, data: { fault: mapFault(getRow(Number(result.lastInsertRowid))) } };
    }

    const match = pathname.match(/^\/maintenance\/faults\/(\d+)(?:\/(assess|assign|verify))?$/);
    if (!match) return { status: 404, data: { error: 'Maintenance endpoint not found.' } };
    const id = Number(match[1]);
    const action = match[2] || '';
    const current = getRow(id);
    if (!current) return { status: 404, data: { error: 'Fault report not found.' } };

    if (!action && method === 'GET') return { status: 200, data: { fault: mapFault(current) } };

    const now = Date.now();
    if (action === 'assess' && method === 'POST') {
      const assessment = {
        label: 'AI-assisted preliminary triage',
        confidence: 'not scored',
        possibleChecks: [
          'Review station telemetry and recent event history.',
          'Confirm the reported symptom with an on-site qualified technician.',
          'Record findings and supporting evidence before repair approval.'
        ],
        safetyNote: 'Advisory only. This assessment does not identify a confirmed root cause and is not a repair instruction.'
      };
      db.db.prepare('UPDATE maintenance_faults SET assessment = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(assessment), now, id);
      return { status: 200, data: { fault: mapFault(getRow(id)) } };
    }

    if (action === 'assign' && method === 'POST') {
      if (!['reported', 'assigned'].includes(current.status)) {
        return { status: 409, data: { error: 'Only new or already-assigned reports can be assigned.' } };
      }
      const assignee = typeof body.assignee === 'string' ? body.assignee.trim() : '';
      if (!assignee || assignee.length > 120) return { status: 400, data: { error: 'A valid assignee is required.' } };
      db.db.prepare("UPDATE maintenance_faults SET assignee = ?, status = 'assigned', updated_at = ? WHERE id = ?")
        .run(assignee, now, id);
      return { status: 200, data: { fault: mapFault(getRow(id)) } };
    }

    if (!action && method === 'PATCH') {
      const status = body.status;
      const nextByCurrent = {
        assigned: 'in_progress',
        in_progress: 'awaiting_verification'
      };
      if (!STATUSES.has(status) || nextByCurrent[current.status] !== status) {
        return { status: 409, data: { error: 'Invalid workflow transition. Reports must be assigned, worked, and submitted for verification in order.' } };
      }
      db.db.prepare('UPDATE maintenance_faults SET status = ?, updated_at = ? WHERE id = ?')
        .run(status, now, id);
      return { status: 200, data: { fault: mapFault(getRow(id)) } };
    }

    if (action === 'verify' && method === 'POST') {
      if (actor.role !== 'admin') {
        return { status: 403, data: { error: 'Only an administrator can record final verification.' } };
      }
      if (current.status !== 'awaiting_verification') {
        return { status: 409, data: { error: 'A report must be awaiting verification before it can be closed.' } };
      }
      const inspectionNotes = typeof body.inspectionNotes === 'string' ? body.inspectionNotes.trim() : '';
      if (!inspectionNotes || inspectionNotes.length > 2000) {
        return { status: 400, data: { error: 'Qualified inspection notes (1–2000 characters) are required.' } };
      }
      const verifiedBy = String(actor.name || actor.id || '').trim();
      if (!verifiedBy) return { status: 400, data: { error: 'A signed-in verifier is required.' } };
      db.db.prepare("UPDATE maintenance_faults SET status = 'closed', inspection_notes = ?, verified_by = ?, updated_at = ?, closed_at = ? WHERE id = ?")
        .run(inspectionNotes, verifiedBy, now, now, id);
      return { status: 200, data: { fault: mapFault(getRow(id)) } };
    }

    return { status: 405, data: { error: 'Method not allowed.' }, allow: 'GET, POST, PATCH' };
  };
}
