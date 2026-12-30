import { createHash } from 'node:crypto';

// These agents make bounded recommendations. They never operate physical equipment.
export const TELEMETRY_MAX_AGE_MS = 5 * 60_000;
export const ACK_SLA_MS = 5 * 60_000;
export const SCENARIOS = {
  power_outage: { category: 'power', power: false, charger: false, charging: false, safe: true, severity: 'high' },
  charger_fault: { category: 'charger', power: true, charger: false, charging: false, safe: true, severity: 'high' },
  battery_fault: { category: 'battery', power: true, charger: true, charging: false, safe: true, severity: 'medium' },
  safety_alert: { category: 'physical_damage', power: true, charger: false, charging: false, safe: false, severity: 'critical' },
  recovered: { category: null, power: true, charger: true, charging: true, safe: true, severity: 'low' }
};

export function telemetryAgent(reading) {
  if (!reading) return null;
  if (!reading.safe) return { category: 'physical_damage', severity: 'critical' };
  if (!reading.power) return { category: 'power', severity: 'high' };
  if (!reading.charger) return { category: 'charger', severity: 'high' };
  if (!reading.charging) return { category: 'battery', severity: 'medium' };
  if (reading.charged <= 0) return { category: 'battery', severity: 'medium' };
  return null;
}

export function verificationAgent(reading, workStartedAt, now) {
  if (!reading || !workStartedAt) return { passed: false, reason: 'Fresh post-work telemetry is required.' };
  if (reading.observedAt > now || reading.observedAt < workStartedAt || now - reading.observedAt > TELEMETRY_MAX_AGE_MS)
    return { passed: false, reason: 'Telemetry is stale or predates the work.' };
  if (!reading.power || !reading.charger || !reading.charging || !reading.safe || reading.charged <= 0)
    return { passed: false, reason: 'Telemetry does not confirm a safe, charging station.' };
  return { passed: true, reason: 'Fresh simulated telemetry passed all checks.' };
}

export function dispatchAgent(technicians, station, category) {
  const skill = category === 'physical_damage' ? 'safety' : category === 'power' ? 'power'
    : category === 'battery' ? 'battery' : category === 'charger' ? 'charger' : 'platform';
  return technicians.filter(t => t.available && t.load < t.capacity && t.skills.includes(skill))
    .sort((a, b) => Number(b.zone === station.zone) - Number(a.zone === station.zone)
      || a.load / a.capacity - b.load / b.capacity || a.id.localeCompare(b.id))[0] || null;
}

export function routingAgent(stations, blocked) {
  return stations.filter(s => s.online && s.charged > 0 && !blocked.has(s.id));
}

export function slaAgent(task, now) {
  return Boolean(task && ['pending', 'queued'].includes(task.status) && now > task.dueAt && !task.escalatedAt);
}

export function impactAgent(faults, acknowledgements, now) {
  const closed = faults.filter(f => f.closed_at != null);
  const durations = closed.map(f => Math.max(0, f.closed_at - f.created_at));
  return {
    openCases: faults.length - closed.length, closedCases: closed.length,
    meanRecoveryMinutes: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 600) / 100 : null,
    openDowntimeMinutes: Math.round(faults.filter(f => f.closed_at == null).reduce((sum, f) => sum + Math.max(0, now - f.created_at), 0) / 600) / 100,
    advisoryAcknowledgements: acknowledgements
  };
}

// Persistence adapter for the demo agents. The roster and readings are explicitly simulated.
export function createRecoveryAgents(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS recovery_technicians (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, zone TEXT NOT NULL, skills TEXT NOT NULL,
      capacity INTEGER NOT NULL, available INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_telemetry (
      station_id TEXT PRIMARY KEY, reading TEXT NOT NULL, observed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_tasks (
      fault_id INTEGER PRIMARY KEY, technician_id TEXT, status TEXT NOT NULL,
      assigned_at INTEGER NOT NULL, due_at INTEGER NOT NULL, acknowledged_at INTEGER,
      work_started_at INTEGER, escalated_at INTEGER, delivered_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS recovery_advisory_ack (
      fault_id INTEGER NOT NULL, driver_key TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (fault_id, driver_key)
    );
  `);
  if (!sql.prepare("PRAGMA table_info(recovery_tasks)").all().some(c => c.name === 'delivered_at'))
    sql.exec('ALTER TABLE recovery_tasks ADD COLUMN delivered_at INTEGER');
  const roster = [
    { id: 'T01', name: 'Central electrical team', zone: 'Central', skills: ['power', 'charger'], capacity: 2 },
    { id: 'T02', name: 'Battery service team', zone: 'West', skills: ['battery', 'charger'], capacity: 2 },
    { id: 'T03', name: 'Safety response team', zone: 'East', skills: ['safety', 'power'], capacity: 1 },
    { id: 'T04', name: 'Platform support', zone: 'North', skills: ['platform'], capacity: 3 }
  ];
  const seedTech = sql.prepare('INSERT OR IGNORE INTO recovery_technicians VALUES (?, ?, ?, ?, ?, 1)');
  for (const t of roster) seedTech.run(t.id, t.name, t.zone, JSON.stringify(t.skills), t.capacity);
  const allTechnicians = () => sql.prepare('SELECT * FROM recovery_technicians ORDER BY id').all()
    .map(t => ({ ...t, skills: JSON.parse(t.skills), available: Boolean(t.available) }));
  const setAvailable = (id, available) => sql.prepare(
    'UPDATE recovery_technicians SET available=? WHERE id=?'
  ).run(Number(available), id).changes;
  // Only an actual simulator emission advances observed_at.
  const task = id => {
    const r = sql.prepare('SELECT * FROM recovery_tasks WHERE fault_id = ?').get(id);
    if (!r) return null;
    const tech = allTechnicians().find(t => t.id === r.technician_id);
    return { technicianId: r.technician_id, technician: tech?.name || null, status: r.status,
      assignedAt: r.assigned_at, dueAt: r.due_at, acknowledgedAt: r.acknowledged_at,
      workStartedAt: r.work_started_at, escalatedAt: r.escalated_at, deliveredAt: r.delivered_at };
  };
  const technicians = () => allTechnicians().map(t => ({
    ...t,
    load: sql.prepare("SELECT COUNT(*) AS n FROM recovery_tasks WHERE technician_id = ? AND status <> 'completed'").get(t.id).n
  }));
  const reading = stationId => {
    const r = sql.prepare('SELECT * FROM recovery_telemetry WHERE station_id = ?').get(stationId);
    return r ? { ...JSON.parse(r.reading), observedAt: r.observed_at, source: 'simulator' } : null;
  };
  const markStale = (stationId, now) => sql.prepare(
    'UPDATE recovery_telemetry SET observed_at=? WHERE station_id=?'
  ).run(now - TELEMETRY_MAX_AGE_MS - 1, stationId).changes;
  const record = (stationId, scenario, charged, now) => {
    const s = SCENARIOS[scenario];
    if (!s) throw new Error('Unknown simulator scenario');
    const value = { power: s.power, charger: s.charger, charging: s.charging, safe: s.safe,
      charged };
    sql.prepare(`INSERT INTO recovery_telemetry VALUES (?, ?, ?)
      ON CONFLICT(station_id) DO UPDATE SET reading=excluded.reading, observed_at=excluded.observed_at`)
      .run(stationId, JSON.stringify(value), now);
    return reading(stationId);
  };
  const assign = (id, techId, now) => {
    sql.prepare(`INSERT INTO recovery_tasks (fault_id, technician_id, status, assigned_at, due_at)
      VALUES (?, ?, CASE WHEN ? IS NULL THEN 'queued' ELSE 'pending' END, ?, ?)
      ON CONFLICT(fault_id) DO UPDATE SET technician_id=excluded.technician_id, status=excluded.status,
      acknowledged_at=NULL, work_started_at=NULL, delivered_at=NULL`).run(id, techId, techId, now, now + ACK_SLA_MS);
  };
  const deliver = (id, now) => sql.prepare(
    'UPDATE recovery_tasks SET delivered_at=? WHERE fault_id=? AND delivered_at IS NULL'
  ).run(now, id).changes;
  const acknowledge = (id, now) => sql.prepare(
    "UPDATE recovery_tasks SET status='acknowledged', acknowledged_at=? WHERE fault_id=? AND status='pending'"
  ).run(now, id).changes;
  const start = (id, now) => sql.prepare(
    "UPDATE recovery_tasks SET status='in_progress', work_started_at=? WHERE fault_id=? AND status='acknowledged'"
  ).run(now, id).changes;
  const restart = (id, now) => sql.prepare(
    "UPDATE recovery_tasks SET status='in_progress', work_started_at=? WHERE fault_id=?"
  ).run(now, id);
  const complete = id => sql.prepare("UPDATE recovery_tasks SET status='completed' WHERE fault_id=?").run(id);
  const escalate = (id, now) => sql.prepare(
    "UPDATE recovery_tasks SET escalated_at=? WHERE fault_id=? AND escalated_at IS NULL"
  ).run(now, id).changes;
  const acknowledgeAdvice = (id, driverId, now) => {
    const key = createHash('sha256').update(String(driverId)).digest('hex');
    return sql.prepare('INSERT OR IGNORE INTO recovery_advisory_ack VALUES (?, ?, ?)').run(id, key, now).changes;
  };
  const ackCount = () => sql.prepare('SELECT COUNT(*) AS n FROM recovery_advisory_ack').get().n;
  return { task, technicians, setAvailable, reading, markStale, record, assign, deliver, acknowledge, start, restart, complete, escalate, acknowledgeAdvice, ackCount };
}
