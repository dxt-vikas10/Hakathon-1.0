// Advisory recovery agent. No equipment commands or electrical repair instructions.
const CATEGORIES = new Set(['battery', 'charger', 'connectivity', 'payment', 'software', 'physical_damage', 'power', 'other']);
const SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const TRIAGE_GUIDANCE = {
  battery: {
    likelyCause: 'Battery pack fault, charging-contact issue, or battery protection state.',
    confidence: 'low — symptoms need technician confirmation',
    partnerChecks: [
      'Record the battery ID and the exact message shown in the station app.',
      'Note whether the issue affects one battery or multiple batteries.',
      'Keep any visibly damaged, unusually hot, or leaking battery out of service; do not handle it and contact the operations team.'
    ],
    technicianRequired: true
  },
  charger: {
    likelyCause: 'Charger connector, charging module, or charger-side power fault.',
    confidence: 'low — symptoms need technician confirmation',
    partnerChecks: [
      'Record the charger ID and any displayed error code.',
      'Check the station app for the charger status and note when it last worked.',
      'Do not open the charger, touch wiring, or attempt an electrical repair.'
    ],
    technicianRequired: true
  },
  connectivity: {
    likelyCause: 'Network interruption, router connectivity issue, or station communication fault.',
    confidence: 'low — symptoms need telemetry confirmation',
    partnerChecks: [
      'Check whether the station app reports the station as offline.',
      'Note whether other devices at the site also appear disconnected.',
      'Record when connectivity was last known to be working; do not access exposed cabling.'
    ],
    technicianRequired: false
  },
  payment: {
    likelyCause: 'Payment gateway, transaction validation, or account configuration issue.',
    confidence: 'low — requires transaction-log review',
    partnerChecks: [
      'Record the transaction time and the non-sensitive error message.',
      'Check whether the issue affects all users or one transaction.',
      'Do not collect or share card numbers, PINs, or one-time passwords.'
    ],
    technicianRequired: false
  },
  software: {
    likelyCause: 'Station application, firmware, or service configuration issue.',
    confidence: 'low — requires system-log review',
    partnerChecks: [
      'Record the screen message and the time it appeared.',
      'Check whether the station app shows a pending update or service notice.',
      'Do not factory-reset equipment or change protected configuration.'
    ],
    technicianRequired: true
  },
  physical_damage: {
    likelyCause: 'Physical damage may have affected station or charging equipment.',
    confidence: 'low — on-site inspection required',
    partnerChecks: [
      'Keep people away from the visibly damaged area.',
      'Record the affected equipment ID and take a photo from a safe distance if possible.',
      'Do not touch, move, dismantle, or attempt to repair damaged equipment.'
    ],
    technicianRequired: true
  },
  other: {
    likelyCause: 'Cause is undetermined from the current report.',
    confidence: 'insufficient information',
    partnerChecks: [
      'Record the exact symptom, affected equipment ID, and when it began.',
      'Note any error message shown in the station app.',
      'Do not open equipment or perform electrical checks.'
    ],
    technicianRequired: true
  }
};


const CHECKS = new Set(['displayVisible', 'damageVisible', 'batteryAvailable']);
const RESULTS = new Set(['yes', 'no', 'unknown']);
const inspectionKeys = ['powerStable', 'chargerOperational', 'batteryChargeVerified', 'siteSafe'];

const guidance = {
  displayVisible: 'From a safe distance, note whether the normal status display is visible.',
  damageVisible: 'From a safe distance, note any visible damage, smoke or unusual smell. Keep clear if present.',
  batteryAvailable: 'Check the dashboard for charged battery availability.'
};

export function assessFault({ category, description, severity }, station) {
  const text = description.toLowerCase();
  const hazard = category === 'physical_damage' || /smoke|fire|burning|sparking|shock|exposed wire|flood/.test(text);
  const rules = [
    { cause: 'Site power interruption', match: category === 'power' || /power (out|cut|failure)|blackout/.test(text) || !station.online },
    { cause: 'Charger fault', match: category === 'charger' || /charger|charging station/.test(text) },
    { cause: 'Battery charging fault', match: category === 'battery' || /battery.*(charge|fail)|pack.*(charge|fail)/.test(text) },
    { cause: 'Charged inventory shortage', match: station.charged === 0 },
    { cause: 'Connectivity or software issue', match: ['connectivity', 'software'].includes(category) },
    { cause: 'Payment service issue', match: category === 'payment' }
  ].filter(rule => rule.match);
  const urgent = hazard || severity === 'critical';
  const guidance = TRIAGE_GUIDANCE[category] || TRIAGE_GUIDANCE.other;
  return {
    label: 'Recovery agent · rules-based triage',
    likelyCause: urgent ? 'Potential safety incident' : rules[0]?.cause || 'Unclassified fault',
    alternatives: urgent ? [] : rules.slice(1).map(r => r.cause),
    confidence: 'Unconfirmed hypothesis',
    partnerChecks: urgent ? ['Keep clear and follow site emergency procedures.'] : guidance.partnerChecks,
    technicianRequired: urgent || guidance.technicianRequired,
    driverImpact: 'Treat this station as potentially unavailable until verified. Offer available alternatives.',
    recommendedNextStep: urgent ? 'Contact the emergency response desk.' : 'Queue qualified service review.',
    evidence: [`Reported category: ${category}`, `Station online: ${station.online}`, `Charged batteries: ${station.charged}`],
    urgency: urgent ? 'immediate' : severity === 'high' || !station.online ? 'high' : 'normal',
    escalation: urgent ? 'Emergency / qualified response' : 'Qualified technician review',
    possibleChecks: urgent
      ? ['Keep clear of the equipment. Follow site emergency procedures and contact local emergency services if there is immediate danger.']
      : Object.values(guidance),
    safetyNote: 'Advisory only. Do not open equipment, touch wiring, handle damaged batteries or attempt electrical repairs.'
  };
}

function fail(status, error) { return { status, data: { error } }; }
function text(value, max) { return typeof value === 'string' ? value.trim().slice(0, max + 1) : ''; }
function parse(value) { try { return value ? JSON.parse(value) : null; } catch { return null; } }

export function createMaintenanceApi(db) {
  if (!db?.db?.exec || !db?.db?.prepare) return () => fail(503, 'Maintenance storage unavailable.');
  const sql = db.db;
  sql.exec(`
    CREATE TABLE IF NOT EXISTS maintenance_faults (
      id INTEGER PRIMARY KEY AUTOINCREMENT, station_id TEXT NOT NULL,
      category TEXT NOT NULL, description TEXT NOT NULL, severity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'reported', reporter TEXT NOT NULL, assignee TEXT,
      assessment TEXT, inspection_notes TEXT, verified_by TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS maintenance_faults_station_idx
      ON maintenance_faults(station_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS maintenance_dispatch (
      fault_id INTEGER PRIMARY KEY, team TEXT NOT NULL, priority TEXT NOT NULL,
      status TEXT NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS maintenance_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, fault_id INTEGER NOT NULL,
      action TEXT NOT NULL, actor TEXT NOT NULL, details TEXT NOT NULL, created_at INTEGER NOT NULL
    );
  `);
  const row = id => sql.prepare('SELECT * FROM maintenance_faults WHERE id = ?').get(id);
  const events = id => sql.prepare('SELECT * FROM maintenance_events WHERE fault_id = ? ORDER BY id').all(id)
    .map(e => ({ action: e.action, actor: e.actor, details: parse(e.details), at: e.created_at }));
  const log = (id, action, actor, details = {}) => sql.prepare(
    'INSERT INTO maintenance_events (fault_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, action, actor, JSON.stringify(details), Date.now());
  const dispatch = id => sql.prepare('SELECT team, priority, status FROM maintenance_dispatch WHERE fault_id = ?').get(id) || null;
  const queue = (id, assessment) => {
    const team = assessment.urgency === 'immediate' ? 'Emergency response desk'
      : assessment.likelyCause === 'Site power interruption' ? 'Site electrical team'
      : assessment.likelyCause === 'Battery charging fault' ? 'Battery service team'
      : assessment.likelyCause === 'Connectivity or software issue' ? 'Platform support'
      : 'Station service team';
    sql.prepare(`INSERT INTO maintenance_dispatch (fault_id, team, priority, status, updated_at)
      VALUES (?, ?, ?, 'queued', ?)
      ON CONFLICT(fault_id) DO UPDATE SET team=excluded.team, priority=excluded.priority, updated_at=excluded.updated_at`)
      .run(id, team, assessment.urgency, Date.now());
  };
  const dispatchStatus = (id, status) => sql.prepare(
    'UPDATE maintenance_dispatch SET status = ?, updated_at = ? WHERE fault_id = ?'
  ).run(status, Date.now(), id);
  const map = r => ({
    id: r.id, stationId: r.station_id, category: r.category, description: r.description,
    severity: r.severity, status: r.status, reporter: r.reporter, assignee: r.assignee,
    assessment: parse(r.assessment), inspectionNotes: r.inspection_notes, verifiedBy: r.verified_by,
    createdAt: r.created_at, updatedAt: r.updated_at, closedAt: r.closed_at, dispatch: dispatch(r.id), events: events(r.id)
  });
  const result = (id, status = 200) => ({ status, data: { fault: map(row(id)) } });
  const transaction = fn => {
    sql.exec('BEGIN IMMEDIATE');
    try { const value = fn(); sql.exec('COMMIT'); return value; }
    catch (e) { sql.exec('ROLLBACK'); throw e; }
  };
  const active = () => sql.prepare("SELECT * FROM maintenance_faults WHERE status <> 'closed'").all();

  return (method, pathname, body = {}, actor = {}) => {
    if (!['driver', 'operator', 'admin'].includes(actor.role)) return fail(403, 'Sign in required.');
    if (pathname === '/maintenance/availability' && method === 'GET') {
      const blocked = new Set(active().map(r => r.station_id));
      const stations = db.listStations();
      const available = stations.filter(s => s.online && s.charged > 0 && !blocked.has(s.id));
      return { status: 200, data: {
        stations: stations.map(s => ({
          stationId: s.id, available: available.some(a => a.id === s.id),
          alternatives: available.filter(a => a.id !== s.id)
            .sort((a, b) => Number(b.zone === s.zone) - Number(a.zone === s.zone) || b.charged - a.charged)
            .slice(0, 3).map(a => ({ id: a.id, name: a.name, zone: a.zone, charged: a.charged }))
        })),
        note: 'Advisory snapshot. Availability can change before arrival.'
      } };
    }
    if (!['operator', 'admin'].includes(actor.role)) return fail(403, 'Operator access required.');
    const who = text(actor.name || actor.id, 120) || 'operator';
    if (pathname === '/maintenance/faults' && method === 'GET') {
      return { status: 200, data: { faults: sql.prepare('SELECT * FROM maintenance_faults ORDER BY created_at DESC, id DESC').all().map(map) } };
    }
    if (pathname === '/maintenance/faults' && method === 'POST') {
      const stationId = text(body.stationId, 80), category = body.category;
      const description = text(body.description, 2000), severity = body.severity || 'medium';
      const station = db.getStation(stationId);
      if (!station || !CATEGORIES.has(category) || !SEVERITIES.has(severity) || !description || description.length > 2000)
        return fail(400, 'Valid station, category, severity and description are required.');
      return transaction(() => {
        if (active().some(r => r.station_id === stationId)) return fail(409, 'This station already has an open case.');
        const assessment = assessFault({ category, description, severity }, station);
        const now = Date.now();
        const insert = sql.prepare(`INSERT INTO maintenance_faults
          (station_id, category, description, severity, status, reporter, assessment, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'reported', ?, ?, ?, ?)`)
          .run(stationId, category, description, severity, who, JSON.stringify(assessment), now, now);
        const id = Number(insert.lastInsertRowid);
        log(id, 'reported', who);
        log(id, 'triaged', 'recovery-agent', { urgency: assessment.urgency, cause: assessment.likelyCause });
        queue(id, assessment);
        log(id, 'technician-review-queued', 'recovery-agent', { team: dispatch(id).team });
        log(id, 'driver-advisory-active', 'recovery-agent', { stationId });
        return result(id, 201);
      });
    }
    const match = pathname.match(/^\/maintenance\/faults\/(\d+)(?:\/(assess|checks|assign|verify))?$/);
    if (!match) return fail(404, 'Maintenance endpoint not found.');
    const id = Number(match[1]), action = match[2] || '', current = row(id);
    if (!current) return fail(404, 'Fault report not found.');
    if (!action && method === 'GET') return result(id);
    if (current.status === 'closed') return fail(409, 'Closed cases cannot be changed.');
    const update = (fieldSql, ...values) => sql.prepare(
      `UPDATE maintenance_faults SET ${fieldSql}, updated_at = ? WHERE id = ?`
    ).run(...values, Date.now(), id);

    if (action === 'assess' && method === 'POST') {
      const station = db.getStation(current.station_id);
      if (!station) return fail(409, 'Station no longer exists.');
      const previous = parse(current.assessment);
      const assessment = previous?.urgency === 'immediate' ? previous : assessFault(current, station);
      return transaction(() => {
        update('assessment = ?', JSON.stringify(assessment));
        log(id, 'triaged', 'recovery-agent', { cause: assessment.likelyCause });
        return result(id);
      });
    }
    if (action === 'checks' && method === 'POST') {
      if (!CHECKS.has(body.check) || !RESULTS.has(body.result)) return fail(400, 'Invalid safe observation.');
      return transaction(() => {
        log(id, 'partner-observation', who, { check: body.check, result: body.result });
        if (body.check === 'damageVisible' && body.result === 'yes') {
          const station = db.getStation(current.station_id);
          if (station) {
            const assessment = assessFault({ category: 'physical_damage', description: current.description, severity: 'critical' }, station);
            update('assessment = ?', JSON.stringify(assessment));
            queue(id, assessment);
            log(id, 'priority-escalated', 'recovery-agent', { priority: 'immediate' });
          }
        }
        return result(id);
      });
    }
    if (action === 'assign' && method === 'POST') {
      if (!['reported', 'assigned'].includes(current.status)) return fail(409, 'Case cannot be assigned in this state.');
      const assignee = text(body.assignee, 120);
      if (!assignee || assignee.length > 120) return fail(400, 'Technician or team name required.');
      return transaction(() => {
        update("assignee = ?, status = 'assigned'", assignee);
        dispatchStatus(id, 'assigned');
        log(id, 'assigned', who, { assignee });
        return result(id);
      });
    }
    if (!action && method === 'PATCH') {
      const next = { assigned: 'in_progress', in_progress: 'awaiting_verification' }[current.status];
      if (!next || body.status !== next) return fail(409, 'Invalid workflow transition.');
      if (next === 'awaiting_verification' && !text(body.workNotes, 2000))
        return fail(400, 'Technician work notes are required.');
      const notes = text(body.workNotes, 2000);
      if (notes.length > 2000) return fail(400, 'Work notes are too long.');
      return transaction(() => {
        update('status = ?', next);
        if (next === 'in_progress') dispatchStatus(id, 'in_progress');
        log(id, next, who, notes ? { workNotes: notes } : {});
        return result(id);
      });
    }
    if (action === 'verify' && method === 'POST') {
      if (actor.role !== 'admin') return fail(403, 'Administrator verification required.');
      if (current.status !== 'awaiting_verification') return fail(409, 'Case must await verification.');
      const notes = text(body.inspectionNotes, 2000);
      if (!notes || notes.length > 2000 || body.qualifiedInspection !== true)
        return fail(400, 'Qualified inspection attestation and notes are required.');
      if (!body.checks || inspectionKeys.some(k => typeof body.checks[k] !== 'boolean'))
        return fail(400, 'Record every inspection result.');
      const station = db.getStation(current.station_id);
      const passed = inspectionKeys.every(k => body.checks[k] === true) && station?.online && station.charged > 0;
      return transaction(() => {
        if (!passed) {
          update("status = 'in_progress'");
          dispatchStatus(id, 'in_progress');
          log(id, 'verification-failed', who, { checks: body.checks, notes });
          return result(id);
        }
        update("status = 'closed', inspection_notes = ?, verified_by = ?, closed_at = ?", notes, who, Date.now());
        dispatchStatus(id, 'resolved');
        log(id, 'verified-closed', who, { checks: body.checks, notes, stationOnline: true, charged: station.charged });
        return result(id);
      });
    }
    return fail(405, 'Method not allowed.');
  };
}
