import { recoveryBenchmark } from './recoveryBenchmark.js';
import { stationCoordinate, distanceKm } from '../routing/engine.js';
import {
  createRecoveryAgents, dispatchAgent, impactAgent, routingAgent,
  SCENARIOS, TELEMETRY_MAX_AGE_MS, slaAgent, telemetryAgent, verificationAgent
} from './recoveryAgents.js';

// Advisory recovery agent. No equipment commands or electrical repair instructions.
const CATEGORIES = new Set(['battery', 'charger', 'connectivity', 'payment', 'software', 'physical_damage', 'power', 'other']);
const SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const TRIAGE_GUIDANCE = {
  power: {
    likelyCause: 'Site power interruption.',
    confidence: 'low — requires qualified review',
    partnerChecks: [
      'Note whether the station app reports a power interruption.',
      'Record whether the normal status display is visible from a safe distance.',
      'Keep clear of damaged equipment and contact the operations team. Do not access electrical panels.'
    ],
    technicianRequired: true
  },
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
  const categoryGuidance = TRIAGE_GUIDANCE[category] || TRIAGE_GUIDANCE.other;
  return {
    label: 'Recovery agent · rules-based triage',
    likelyCause: urgent ? 'Potential safety incident' : rules[0]?.cause || 'Unclassified fault',
    alternatives: urgent ? [] : rules.slice(1).map(r => r.cause),
    confidence: 'Unconfirmed hypothesis',
    partnerChecks: urgent ? ['Keep clear and follow site emergency procedures.'] : categoryGuidance.partnerChecks,
    technicianRequired: urgent || categoryGuidance.technicianRequired,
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
  const agents = createRecoveryAgents(sql);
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
    createdAt: r.created_at, updatedAt: r.updated_at, closedAt: r.closed_at, dispatch: dispatch(r.id), task: agents.task(r.id), events: events(r.id)
  });
  const result = (id, status = 200) => ({ status, data: { fault: map(row(id)) } });
  const transaction = fn => {
    sql.exec('BEGIN IMMEDIATE');
    try { const value = fn(); sql.exec('COMMIT'); return value; }
    catch (e) { sql.exec('ROLLBACK'); throw e; }
  };
  const active = () => sql.prepare("SELECT * FROM maintenance_faults WHERE status <> 'closed'").all();

  // Older versions stored case status without a dispatch task. Re-queue for
  // qualified acknowledgement and a new work record before verification.
  for (const legacy of active()) {
    if (!agents.task(legacy.id)) {
      agents.assign(legacy.id, null, legacy.created_at);
      sql.prepare("UPDATE maintenance_faults SET status='reported', assignee=NULL WHERE id=?").run(legacy.id);
      log(legacy.id, 'legacy-requeued', 'recovery-agent', { previousStatus: legacy.status });
    }
  }

  const stale = (reading, now = Date.now()) => Boolean(reading &&
    (reading.observedAt > now || now - reading.observedAt > TELEMETRY_MAX_AGE_MS));
  function tick() {
    const now = Date.now();
    for (const station of db.listStations()) {
      if (stale(agents.reading(station.id), now) && !active().some(f => f.station_id === station.id)) {
        handle('POST', '/maintenance/faults', {
          stationId: station.id, category: 'connectivity', severity: 'high',
          description: 'Simulated telemetry feed is stale.'
        }, { role: 'operator', id: 'telemetry-agent', name: 'telemetry-agent' });
      }
    }
    for (const fault of active()) {
      let task = agents.task(fault.id);
      if (task?.technicianId && ['pending','acknowledged','in_progress'].includes(task.status) &&
          !agents.technicians().find(t => t.id === task.technicianId)?.available) {
        const previous = task.technicianId;
        agents.assign(fault.id, null, now);
        sql.prepare("UPDATE maintenance_faults SET assignee=NULL, status='reported', updated_at=? WHERE id=?")
          .run(now, fault.id);
        dispatchStatus(fault.id, 'queued');
        log(fault.id, 'team-unavailable', 'dispatch-agent', { previousTechnicianId: previous, workPaused: true });
        task = agents.task(fault.id);
      }
      if (task?.status === 'queued') {
        const station = db.getStation(fault.station_id);
        const category = parse(fault.assessment)?.urgency === 'immediate' ? 'physical_damage' : fault.category;
        const tech = station && dispatchAgent(agents.technicians(), station, category);
        if (tech) {
          sql.prepare("UPDATE maintenance_faults SET assignee=?, status='assigned', updated_at=? WHERE id=?")
            .run(tech.name, now, fault.id);
          agents.assign(fault.id, tech.id, now);
          dispatchStatus(fault.id, 'assigned');
          log(fault.id, 'assigned', 'dispatch-agent', { technicianId: tech.id });
          task = agents.task(fault.id);
        }
      }
      if (slaAgent(task, now) && agents.escalate(fault.id, now)) {
        sql.prepare("UPDATE maintenance_dispatch SET priority='escalated', updated_at=? WHERE fault_id=?")
          .run(now, fault.id);
        log(fault.id, 'sla-escalated', 'sla-agent', { reason: 'Acknowledgement overdue; operations review required' });
      }
    }
  }

  function handle(method, pathname, body = {}, actor = {}) {
    // Scope every portal action to the identity provisioned by the team.
    if (actor.role === 'technician') {
      if (!actor.technicianId) return fail(403, 'Technician scope required.');
      if (method === 'GET' && pathname === '/maintenance/technician/tasks') {
        const assigned = active().filter(f => agents.task(f.id)?.technicianId === actor.technicianId);
        for (const f of assigned) {
          if (agents.deliver(f.id, Date.now())) log(f.id, 'inbox-delivered', actor.name || actor.id);
        }
        const faults = assigned.map(map);
        return { status: 200, data: { faults } };
      }
      const match = pathname.match(/^\/maintenance\/faults\/(\d+)(?:\/(acknowledge))?$/);
      if (!match || agents.task(Number(match[1]))?.technicianId !== actor.technicianId)
        return fail(403, 'Task does not belong to this technician.');
      if (!((method === 'POST' && match[2] === 'acknowledge') || (method === 'PATCH' && !match[2])))
        return fail(403, 'Technician action unavailable.');
      return handle(method, pathname, body, { ...actor, role: 'operator' });
    }
    if (actor.role === 'partner') {
      if (!actor.stationId) return fail(403, 'Station scope required.');
      if (method === 'GET' && pathname === '/maintenance/partner/cases')
        return { status: 200, data: { stationId: actor.stationId, faults: active().filter(f => f.station_id === actor.stationId).map(map) } };
      if (method === 'POST' && pathname === '/maintenance/faults') {
        if (body.stationId && body.stationId !== actor.stationId) return fail(403, 'Station scope mismatch.');
        return handle(method, pathname, { ...body, stationId: actor.stationId }, { ...actor, role: 'operator' });
      }
      const match = pathname.match(/^\/maintenance\/faults\/(\d+)\/checks$/);
      if (method !== 'POST' || !match || row(Number(match[1]))?.station_id !== actor.stationId)
        return fail(403, 'Case does not belong to this station.');
      return handle(method, pathname, body, { ...actor, role: 'operator' });
    }
    if (!['driver', 'operator', 'admin'].includes(actor.role)) return fail(403, 'Sign in required.');
    if (pathname === '/maintenance/driver-recommendations' && method === 'POST') {
      const origin = db.getStation(text(body.originStationId, 80));
      const coordinate = origin && stationCoordinate(origin);
      if (!coordinate || !['standard', 'extended'].includes(body.batteryType))
        return fail(400, 'Valid origin station and battery type required.');
      const stations = handle.routingStations().filter(s => s.online && s.charged > 0);
      // Synthetic compatibility profile for the demonstration network.
      const supports = s => body.batteryType === 'standard' || Number(s.id.slice(1)) % 2 === 0;
      const ranked = stations.filter(s => supports(s) && stationCoordinate(s)).map(s => {
        const distance = distanceKm(coordinate, stationCoordinate(s));
        const travelMinutes = distance / 25 * 60;
        const queueMinutes = s.queue * 3;
        return { id: s.id, name: s.name, charged: s.charged, distanceKm: Math.round(distance * 10) / 10,
          travelMinutes: Math.ceil(travelMinutes), queueMinutes, score: travelMinutes + queueMinutes };
      }).sort((a,b) => a.score - b.score || b.charged - a.charged || a.id.localeCompare(b.id));
      return { status: 200, data: { stations: ranked, mode: 'simulation',
        note: 'Approximate distance, assumed speed and synthetic compatibility. Availability can change.' } };
    }
    if (pathname === '/maintenance/availability' && method === 'GET') {
      const blocked = new Set(active().map(r => r.station_id));
      const stations = db.listStations();
      for (const station of stations) {
        const reading = agents.reading(station.id);
        if (reading && (stale(reading) || telemetryAgent(reading))) blocked.add(station.id);
      }
      const available = routingAgent(stations, blocked);
      return { status: 200, data: {
        stations: stations.map(s => ({
          stationId: s.id, incident: active().some(f => f.station_id === s.id), available: available.some(a => a.id === s.id),
          alternatives: available.filter(a => a.id !== s.id)
            .sort((a, b) => Number(b.zone === s.zone) - Number(a.zone === s.zone) || b.charged - a.charged)
            .slice(0, 3).map(a => ({ id: a.id, name: a.name, zone: a.zone, charged: a.charged }))
        })),
        note: 'Advisory snapshot. Availability can change before arrival.'
      } };
    }
    if (pathname === '/maintenance/advisories/ack' && method === 'POST') {
      if (actor.role !== 'driver' || !actor.id) return fail(403, 'Driver sign-in required.');
      const fault = active().find(r => r.station_id === body.stationId);
      if (!fault) return fail(404, 'No open case for this station.');
      agents.acknowledgeAdvice(fault.id, actor.id, Date.now());
      return { status: 200, data: { ok: true } };
    }
    if (!['operator', 'admin'].includes(actor.role)) return fail(403, 'Operator access required.');
    const who = text(actor.name || actor.id, 120) || 'operator';
    const technicianUpdate = pathname.match(/^\/maintenance\/technicians\/([A-Z0-9]+)\/availability$/);
    if (technicianUpdate && method === 'PATCH') {
      if (typeof body.available !== 'boolean') return fail(400, 'Availability must be a boolean.');
      if (!agents.setAvailable(technicianUpdate[1], body.available)) return fail(404, 'Technician not found.');
      return { status: 200, data: { ok: true } };
    }
    if (pathname === '/maintenance/operations' && method === 'GET') {
      const rows = sql.prepare('SELECT * FROM maintenance_faults').all();
      return { status: 200, data: {
        impact: impactAgent(rows, agents.ackCount(), Date.now()),
        operations: {
          criticalOpen: active().filter(f => f.severity === 'critical' || parse(f.assessment)?.urgency === 'immediate').length,
          slaBreaches: rows.filter(f => agents.task(f.id)?.escalatedAt).length,
          meanAcknowledgementMinutes: (() => {
            const times = rows.map(f => agents.task(f.id)).filter(t => t?.acknowledgedAt)
              .map(t => Math.max(0, t.acknowledgedAt - t.assignedAt) / 60000);
            return times.length ? Math.round(times.reduce((a,b) => a+b, 0) / times.length * 100) / 100 : null;
          })()
        },
        technicians: agents.technicians(),
        telemetry: db.listStations().map(s => ({ stationId: s.id, reading: agents.reading(s.id) })),
        overdue: active().filter(f => agents.task(f.id)?.escalatedAt).map(f => f.id),
        mode: 'simulation', benchmark: recoveryBenchmark()
      } };
    }
    if (pathname === '/maintenance/simulator/events' && method === 'POST') {
      const station = db.getStation(text(body.stationId, 80));
      if (station && body.scenario === 'stale') {
        if (!agents.markStale(station.id, Date.now())) return fail(400, 'Emit a reading before simulating staleness.');
        return { status: 200, data: { reading: agents.reading(station.id), mode: 'simulation' } };
      }
      if (!station || !Object.hasOwn(SCENARIOS, body.scenario))
        return fail(400, 'Valid station and simulator scenario required.');
      const scenario = SCENARIOS[body.scenario];
      const reading = agents.record(station.id, body.scenario, station.charged, Date.now());
      const existing = active().find(f => f.station_id === station.id);
      if (existing) {
        log(existing.id, 'simulated-telemetry', 'telemetry-agent', { scenario: body.scenario });
        if (scenario.category === 'physical_damage') {
          handle('POST', `/maintenance/faults/${existing.id}/checks`, { check: 'damageVisible', result: 'yes' }, actor);
        } else if (scenario.category && scenario.category !== existing.category) {
          const previous = parse(existing.assessment);
          log(existing.id, 'additional-fault', 'telemetry-agent', { category: scenario.category, scenario: body.scenario });
          if (previous?.urgency !== 'immediate') {
            const assessment = assessFault({ category: scenario.category,
              description: `Additional ${body.scenario} detected.`, severity: scenario.severity }, station);
            assessment.evidence.push(`Previously reported: ${existing.category}`);
            assessment.alternatives.push(previous?.likelyCause || existing.category);
            const task = agents.task(existing.id);
            const roster = agents.technicians().map(t => ({ ...t, load: t.load - Number(t.id === task?.technicianId) }));
            const tech = dispatchAgent(roster, station, scenario.category);
            agents.assign(existing.id, tech?.id || null, Date.now());
            sql.prepare("UPDATE maintenance_faults SET category=?, severity=?, assessment=?, assignee=?, status=?, updated_at=? WHERE id=?")
              .run(scenario.category, scenario.severity, JSON.stringify(assessment), tech?.name || null,
                tech ? 'assigned' : 'reported', Date.now(), existing.id);
            queue(existing.id, assessment);
            dispatchStatus(existing.id, tech ? 'assigned' : 'queued');
          }
        }
      } else {
        const fault = telemetryAgent(reading);
        if (fault) handle('POST', '/maintenance/faults', {
          stationId: station.id, category: fault.category, severity: fault.severity,
          description: `Simulator detected ${body.scenario.replaceAll('_', ' ')}.`
        }, actor);
      }
      return { status: 200, data: { reading, mode: 'simulation' } };
    }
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
        const nowTask = Date.now();
        const tech = dispatchAgent(agents.technicians(), station, assessment.urgency === 'immediate' ? 'physical_damage' : category);
        agents.assign(id, tech?.id || null, nowTask);
        if (tech) {
          sql.prepare("UPDATE maintenance_faults SET assignee=?, status='assigned', updated_at=? WHERE id=?")
            .run(tech.name, nowTask, id);
          dispatchStatus(id, 'assigned');
          log(id, 'auto-assigned', 'dispatch-agent', { technicianId: tech.id });
        }
        log(id, 'driver-advisory-active', 'recovery-agent', { stationId });
        return result(id, 201);
      });
    }
    const match = pathname.match(/^\/maintenance\/faults\/(\d+)(?:\/(assess|checks|assign|acknowledge|verify))?$/);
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
            if (parse(current.assessment)?.urgency !== 'immediate') {
              const previous = agents.task(id);
              const roster = agents.technicians().map(t => ({
                ...t, load: t.load - Number(t.id === previous?.technicianId)
              }));
              const tech = dispatchAgent(roster, station, 'physical_damage');
              agents.assign(id, tech?.id || null, Date.now());
              update("assignee = ?, status = ?", tech?.name || null, tech ? 'assigned' : 'reported');
              dispatchStatus(id, tech ? 'assigned' : 'queued');
            }
            log(id, 'priority-escalated', 'recovery-agent', { priority: 'immediate' });
          }
        }
        return result(id);
      });
    }
    if (action === 'assign' && method === 'POST') {
      if (!['reported', 'assigned'].includes(current.status)) return fail(409, 'Case cannot be assigned in this state.');
      const station = db.getStation(current.station_id);
      const currentTask = agents.task(id);
      const roster = agents.technicians().map(t => ({
        ...t, load: t.load - Number(t.id === currentTask?.technicianId)
      }));
      const selectedId = text(body.technicianId, 80);
      const eligible = roster.filter(t => t.id === selectedId);
      const skill = parse(current.assessment)?.urgency === 'immediate' ? 'physical_damage' : current.category;
      const tech = station && dispatchAgent(eligible, station, skill);
      if (!tech) return fail(400, 'Select an available, qualified technician from the roster.');
      return transaction(() => {
        update("assignee = ?, status = 'assigned'", tech.name);
        agents.assign(id, tech.id, Date.now());
        dispatchStatus(id, 'assigned');
        log(id, 'assigned', who, { technicianId: tech.id });
        return result(id);
      });
    }

    if (action === 'acknowledge' && method === 'POST') {
      if (!actor.technicianId || agents.task(id)?.technicianId !== actor.technicianId)
        return fail(403, 'Assigned technician acknowledgement required.');
      if (current.status !== 'assigned' || !agents.acknowledge(id, Date.now()))
        return fail(409, 'An assigned pending task is required.');
      log(id, 'technician-acknowledged', who, { technicianId: actor.technicianId });
      return result(id);
    }
    if (!action && method === 'PATCH') {
      if (!actor.technicianId || agents.task(id)?.technicianId !== actor.technicianId)
        return fail(403, 'Assigned technician must record work transitions.');
      const next = { assigned: 'in_progress', in_progress: 'awaiting_verification' }[current.status];
      if (!next || body.status !== next) return fail(409, 'Invalid workflow transition.');
      if (next === 'awaiting_verification' && !text(body.workNotes, 2000))
        return fail(400, 'Technician work notes are required.');
      if (next === 'in_progress' && agents.task(id)?.status !== 'acknowledged')
        return fail(409, 'Record technician acknowledgement before starting work.');
      const notes = text(body.workNotes, 2000);
      if (notes.length > 2000) return fail(400, 'Work notes are too long.');
      return transaction(() => {
        update('status = ?', next);
        if (next === 'in_progress') {
          agents.start(id, Date.now());
          dispatchStatus(id, 'in_progress');
        }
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
      const telemetry = verificationAgent(agents.reading(current.station_id), agents.task(id)?.workStartedAt, Date.now());
      const stationReady = Boolean(station?.online && station.charged > 0);
      const passed = inspectionKeys.every(k => body.checks[k] === true) && telemetry.passed && stationReady;
      return transaction(() => {
        if (!passed) {
          update("status = 'in_progress'");
          agents.restart(id, Date.now());
          dispatchStatus(id, 'in_progress');
          log(id, 'verification-failed', who, { checks: body.checks, notes, telemetry, stationReady });
          return result(id);
        }
        update("status = 'closed', inspection_notes = ?, verified_by = ?, closed_at = ?", notes, who, Date.now());
        agents.complete(id);
        dispatchStatus(id, 'resolved');
        log(id, 'verified-closed', who, { checks: body.checks, notes, telemetry, source: 'simulator', charged: agents.reading(current.station_id).charged });
        return result(id);
      });
    }
    return fail(405, 'Method not allowed.');
  }
  handle.routingStations = () => {
    const blocked = new Set(active().map(f => f.station_id));
    return db.listStations().map(station => {
      const reading = agents.reading(station.id);
      return blocked.has(station.id) || (reading && (stale(reading) || telemetryAgent(reading)))
        ? { ...station, online: false } : station;
    });
  };
  handle.tick = tick;
  return handle;
}
