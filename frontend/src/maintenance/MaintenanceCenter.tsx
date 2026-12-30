import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../auth/client';
import './maintenance.css';

type Assessment = {
  label: string; likelyCause?: string; urgency?: string; confidence: string;
  evidence?: string[]; possibleChecks: string[]; partnerChecks?: string[]; safetyNote: string;
};
type Fault = {
  id: number; stationId: string; category: string; description: string; severity: string;
  status: string; assignee: string | null; assessment: Assessment | null;
  verifiedBy: string | null; inspectionNotes: string | null;
  dispatch?: { team: string; priority: string; status: string } | null;
  events?: { action: string; actor: string; at: number }[];
};
type CheckKey = 'powerStable' | 'chargerOperational' | 'batteryChargeVerified' | 'siteSafe';
const inspectionLabels: [CheckKey, string][] = [
  ['powerStable', 'Power supply stable'],
  ['chargerOperational', 'Charger operating normally'],
  ['batteryChargeVerified', 'Battery charge verified'],
  ['siteSafe', 'Site cleared as safe']
];
const categories = ['power', 'charger', 'battery', 'connectivity', 'payment', 'software', 'physical_damage', 'other'];
const checks = [
  ['displayVisible', 'Status display visible'],
  ['damageVisible', 'Visible damage or smoke'],
  ['batteryAvailable', 'Charged battery shown in dashboard']
];
async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await apiFetch(path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Request failed.');
  return data as T;
}

function CaseCard({ fault: f, admin, busy, run }: {
  fault: Fault; admin: boolean; busy: boolean;
  run: (path: string, method: string, body: object) => Promise<void>;
}) {
  const [assignee, setAssignee] = useState(f.assignee || '');
  const [workNotes, setWorkNotes] = useState('');
  const [notes, setNotes] = useState('');
  const [qualified, setQualified] = useState(false);
  const [inspection, setInspection] = useState<Record<CheckKey, boolean>>({
    powerStable: false, chargerOperational: false, batteryChargeVerified: false, siteSafe: false
  });
  const base = `/maintenance/faults/${f.id}`;
  const send = (action: string, method: string, body: object) => void run(base + action, method, body);
  return <article className="recovery-card">
    <div className="recovery-row"><span className="recovery-tag">CASE #{f.id} · {f.stationId}</span>
      <span className={'recovery-pill ' + f.severity}>{f.severity}</span></div>
    <h3>{f.category.replaceAll('_', ' ')} fault</h3><p>{f.description}</p>
    <p className="recovery-meta">Status · <strong>{f.status.replaceAll('_', ' ')}</strong>
      {f.assignee && <> · {f.assignee}</>}</p>
    {f.dispatch && <p className="recovery-meta">Technician queue · <strong>{f.dispatch.team}</strong> · {f.dispatch.status}</p>}
    {f.assessment && <div className="recovery-assessment">
      <b>Recovery agent · {f.assessment.likelyCause || 'Preliminary assessment'}</b>
      <p>{f.assessment.confidence} {f.assessment.urgency && `· ${f.assessment.urgency} priority`}</p>
      {f.assessment.evidence?.map(e => <small key={e}>{e}</small>)}
      <p>{f.assessment.safetyNote}</p>
      <ul>{(f.assessment.partnerChecks || f.assessment.possibleChecks).map(c => <li key={c}>{c}</li>)}</ul>
    </div>}
    {f.status === 'reported' && f.assessment?.urgency !== 'immediate' &&
      <details><summary>Record safe observations</summary>
        {checks.map(([key, label]) => <label className="recovery-field" key={key}>{label}
          <select defaultValue="" disabled={busy} onChange={e => {
            if (e.target.value) send('/checks', 'POST', { check: key, result: e.target.value });
            e.target.value = '';
          }}><option value="">Record observation</option><option value="yes">Yes</option>
            <option value="no">No</option><option value="unknown">Unknown</option></select>
        </label>)}
      </details>}
    {['reported', 'assigned'].includes(f.status) && <form onSubmit={e => {
      e.preventDefault(); send('/assign', 'POST', { assignee });
    }}><label className="recovery-field">Qualified technician or team
      <input required maxLength={120} value={assignee} onChange={e => setAssignee(e.target.value)} /></label>
      <button className="secondary" disabled={busy}>Assign technician</button></form>}
    {f.status === 'assigned' && <button className="primary" disabled={busy}
      onClick={() => send('', 'PATCH', { status: 'in_progress' })}>Start work</button>}
    {f.status === 'in_progress' && <form onSubmit={e => {
      e.preventDefault(); send('', 'PATCH', { status: 'awaiting_verification', workNotes });
    }}><label className="recovery-field">Technician work summary
      <textarea required maxLength={2000} value={workNotes} onChange={e => setWorkNotes(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Request verification</button></form>}
    {f.status === 'awaiting_verification' && (admin ? <form onSubmit={e => {
      e.preventDefault(); send('/verify', 'POST', { inspectionNotes: notes, qualifiedInspection: qualified, checks: inspection });
    }}>
      <h4>Qualified inspection results</h4>
      {inspectionLabels.map(([key, label]) => <label className="recovery-check" key={key}>
        <input type="checkbox" checked={inspection[key]} onChange={e => setInspection({ ...inspection, [key]: e.target.checked })} /> {label}
      </label>)}
      <label className="recovery-field">Inspection evidence and reference
        <textarea required maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <label className="recovery-check"><input required type="checkbox" checked={qualified} onChange={e => setQualified(e.target.checked)} />
        I confirm a qualified person performed this inspection.</label>
      <button className="primary" disabled={busy}>Record verification</button>
      <p className="recovery-meta">Failed checks return the case to work in progress.</p>
    </form> : <p>Awaiting administrator verification.</p>)}
    {f.verifiedBy && <p>Verified by {f.verifiedBy} · {f.inspectionNotes}</p>}
    {!!f.events?.length && <details><summary>Case audit trail</summary>
      <ol>{f.events.map((event, i) => <li key={i}>{new Date(event.at).toLocaleString()} · {event.action} · {event.actor}</li>)}</ol>
    </details>}
  </article>;
}

export default function MaintenanceCenter({ userRole }: { userRole: 'driver' | 'operator' | 'admin' }) {
  const [faults, setFaults] = useState<Fault[]>([]);
  const [stationId, setStationId] = useState('S01');
  const [category, setCategory] = useState('power');
  const [severity, setSeverity] = useState('medium');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setFaults((await request<{ faults: Fault[] }>('/maintenance/faults')).faults); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load cases.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function run(path: string, method: string, body: object) {
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await request<{ fault: Fault }>(path, method, body);
      setMessage(data.fault.status === 'in_progress' ? 'Work is in progress. Review the audit trail for findings.' : 'Case updated.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Action failed.'); }
    finally { setBusy(false); }
  }
  return <div className="recovery-page">
    <div className="recovery-heading"><div><span className="recovery-tag">OPERATIONS / RELIABILITY</span>
      <h2>Station recovery</h2><p>Report, triage, coordinate and verify station recovery.</p></div>
      <button className="secondary" disabled={busy} onClick={() => void load()}>Refresh</button></div>
    <div className="recovery-banner"><b>Safety boundary</b> · Keep clear of damaged equipment. Follow site emergency procedures for immediate hazards. The agent provides advisory triage only.</div>
    <div className="recovery-stats">
      {['reported', 'assigned', 'in_progress', 'awaiting_verification', 'closed'].map(s =>
        <div key={s}><strong>{faults.filter(f => f.status === s).length}</strong><span>{s.replaceAll('_', ' ')}</span></div>)}
    </div>
    <form className="recovery-card recovery-form" onSubmit={e => {
      e.preventDefault(); void run('/maintenance/faults', 'POST', { stationId, category, severity, description });
    }}>
      <h3>Report a fault</h3>
      <label className="recovery-field">Station ID<input required value={stationId} onChange={e => setStationId(e.target.value)} /></label>
      <label className="recovery-field">Category<select value={category} onChange={e => setCategory(e.target.value)}>
        {categories.map(c => <option key={c} value={c}>{c.replaceAll('_', ' ')}</option>)}</select></label>
      <label className="recovery-field">Severity<select value={severity} onChange={e => setSeverity(e.target.value)}>
        {['low', 'medium', 'high', 'critical'].map(s => <option key={s}>{s}</option>)}</select></label>
      <label className="recovery-field recovery-wide">Observed symptoms<textarea required maxLength={2000}
        value={description} onChange={e => setDescription(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Submit and triage</button>
    </form>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <h3>Recovery cases</h3>
    {!faults.length && <p>No cases reported.</p>}
    <div className="recovery-grid">{faults.map(f => <CaseCard key={f.id} fault={f}
      admin={userRole === 'admin'} busy={busy} run={run} />)}</div>
  </div>;
}
