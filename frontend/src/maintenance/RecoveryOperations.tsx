import { useState } from 'react';
import type { Operations } from './recoveryClient';

type Run = (path: string, method: string, body: object) => Promise<void>;

export default function RecoveryOperations({ operations: ops, busy, run }: {
  operations: Operations; busy: boolean; run: Run;
}) {
  const [stationId, setStationId] = useState('S01');
  const [scenario, setScenario] = useState('power_outage');
  const impact = ops.impact;
  return <section className="recovery-operations">
    <div className="recovery-heading">
      <div><span className="recovery-tag">LIVE OPERATIONS · SIMULATION</span>
        <h3>Recovery impact</h3></div>
      <span className="recovery-pill">{ops.overdue.length} SLA escalations</span>
    </div>
    <div className="recovery-stats">
      <div><strong>{ops.operations.criticalOpen}</strong><span>Critical open</span></div>
      <div><strong>{ops.operations.slaBreaches}</strong><span>SLA breaches</span></div>
      <div><strong>{ops.operations.meanAcknowledgementMinutes ?? '—'}</strong><span>Mean acknowledgement (min)</span></div>
      <div><strong>{impact.openCases}</strong><span>Open cases</span></div>
      <div><strong>{impact.closedCases}</strong><span>Verified cases</span></div>
      <div><strong>{impact.meanRecoveryMinutes ?? '—'}</strong><span>Mean recovery (min)</span></div>
      <div><strong>{impact.openDowntimeMinutes}</strong><span>Open case minutes</span></div>
      <div><strong>{impact.advisoryAcknowledgements}</strong><span>Driver acknowledgements</span></div>
    </div>
    {!!ops.overdue.length && <p role="alert" className="recovery-alert">
      Operations review required for cases {ops.overdue.map(id => '#' + id).join(', ')}.
    </p>}
    <div className="recovery-card">
      <h3>Telemetry simulator</h3>
      <p>Emit a synthetic reading to exercise detection and verification. No physical equipment is controlled.</p>
      <form className="recovery-form" onSubmit={e => {
        e.preventDefault(); void run('/maintenance/simulator/events', 'POST', { stationId, scenario });
      }}>
        <label className="recovery-field">Station
          <select value={stationId} onChange={e => setStationId(e.target.value)}>
            {ops.telemetry.map(s => <option key={s.stationId}>{s.stationId}</option>)}
          </select>
        </label>
        <label className="recovery-field">Scenario
          <select value={scenario} onChange={e => setScenario(e.target.value)}>
            {['power_outage', 'charger_fault', 'battery_fault', 'safety_alert', 'recovered', 'stale'].map(s =>
              <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <button className="primary" disabled={busy}>Emit reading</button>
      </form>
      <details><summary>Latest station readings</summary>
        {ops.telemetry.map(({ stationId: id, reading: r }) => <p key={id}>
          <b>{id}</b> · {r ? `Power ${r.power ? 'OK' : 'FAIL'} · charger ${r.charger ? 'OK' : 'FAIL'} · charging ${r.charging ? 'OK' : 'FAIL'} · ${new Date(r.observedAt).toLocaleTimeString()}` : 'No simulated reading'}
        </p>)}
      </details>
    </div>
    <details className="recovery-card">
      <summary>Technician workload</summary>
      {ops.technicians.map(t => <div key={t.id} className="recovery-row">
        <p><b>{t.name}</b> · {t.zone} · {t.load}/{t.capacity} active · {t.skills.join(', ')} · {t.available ? 'Available' : 'Unavailable'}</p>
        <button className="secondary" disabled={busy} onClick={() => void run(
          '/maintenance/technicians/' + t.id + '/availability', 'PATCH', { available: !t.available }
        )}>{t.available ? 'Set unavailable' : 'Set available'}</button>
      </div>)}
    </details>
    {ops.benchmark && <details className="recovery-card">
      <summary>Recovery scenario comparison</summary>
      <p>Illustrative simulation using fixed assumptions. Results are not measured field performance.</p>
      <p>Manual · {ops.benchmark.manual.verifiedAt} min to verification</p>
      <p>Agent · {ops.benchmark.agent.verifiedAt} min to verification</p>
      <p>Modeled savings · {ops.benchmark.modeledMinutesSaved} min and {ops.benchmark.modeledVisitsAvoided} visits</p>
      <ul>{Object.entries(ops.benchmark.assumptions).map(([key, value]) =>
        <li key={key}>{key.replace(/([A-Z])/g, ' $1')} · {value} min</li>)}</ul>
    </details>}
    <p className="recovery-meta">Driver acknowledgements measure advisory engagement, not confirmed visits avoided.</p>
  </section>;
}
