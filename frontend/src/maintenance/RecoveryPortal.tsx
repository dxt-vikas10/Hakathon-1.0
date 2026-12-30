import { useCallback, useEffect, useState } from 'react';
import { recoveryRequest } from './recoveryClient';
import type { User } from '../auth/client';
import './maintenance.css';

type PortalCase = {
  id: number; stationId: string; category: string; description: string; status: string;
  task?: { status: string; dueAt: number; escalatedAt: number | null };
  assessment?: { partnerChecks: string[] };
};

export default function RecoveryPortal({ user, onLogout }: { user: User; onLogout: () => void }) {
  const technician = user.role === 'technician';
  const [cases, setCases] = useState<PortalCase[]>([]);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('power');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const data = await recoveryRequest<{ faults: PortalCase[] }>(
        technician ? '/maintenance/technician/tasks' : '/maintenance/partner/cases'
      );
      setCases(data.faults);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Unable to load cases.'); }
  }, [technician]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);
  async function action(path: string, method: string, body: object) {
    setBusy(true); setMessage('');
    try { await recoveryRequest(path, method, body); setMessage('Update recorded.'); await load(); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Action failed.'); }
    finally { setBusy(false); }
  }
  return <main className="recovery-page portal-page">
    <header className="recovery-heading"><div><span className="recovery-tag">SWAPNEXUS / {user.role.toUpperCase()}</span>
      <h2>{technician ? 'Technician inbox' : 'Station partner portal'}</h2><p>{user.name}</p></div>
      <button className="secondary" onClick={onLogout}>Sign out</button></header>
    <div className="recovery-banner">Keep clear of damaged equipment. Follow site emergency procedures for immediate hazards.</div>
    {!technician && <form className="recovery-card" onSubmit={e => {
      e.preventDefault(); void action('/maintenance/faults', 'POST', { category, description, severity: 'medium' });
    }}><h3>Report station fault</h3>
      <label className="recovery-field">Category<select value={category} onChange={e => setCategory(e.target.value)}>
        {['power','charger','battery','connectivity','payment','software','physical_damage','other'].map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label className="recovery-field">Observed symptoms<textarea required maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Submit report</button>
    </form>}
    {message && <p role="status">{message}</p>}
    <h3>{technician ? 'Assigned work' : 'Your open cases'}</h3>
    {!cases.length && <p>No open cases.</p>}
    <div className="recovery-grid">{cases.map(f => <article key={f.id} className="recovery-card">
      <span className="recovery-tag">CASE #{f.id} · {f.stationId}</span><h3>{f.category} fault</h3>
      <p>{f.description}</p><p>Status · {f.status.replaceAll('_', ' ')}</p>
      {f.task?.escalatedAt && <p className="recovery-alert">SLA escalated</p>}
      {technician ? <>
        {f.task?.status === 'pending' && <button className="primary" disabled={busy}
          onClick={() => void action('/maintenance/faults/' + f.id + '/acknowledge', 'POST', {})}>Accept task</button>}
        {f.task?.status === 'acknowledged' && <button className="primary" disabled={busy}
          onClick={() => void action('/maintenance/faults/' + f.id, 'PATCH', { status: 'in_progress' })}>Start qualified work</button>}
        {f.status === 'in_progress' && <form onSubmit={e => {
          e.preventDefault(); void action('/maintenance/faults/' + f.id, 'PATCH', { status: 'awaiting_verification', workNotes: notes[f.id] || '' });
        }}>
          <label className="recovery-field">Work evidence and reference<textarea required maxLength={2000}
            value={notes[f.id] || ''} onChange={e => setNotes({ ...notes, [f.id]: e.target.value })} /></label>
          <label className="recovery-field">Attach text work report (up to 2,000 characters)
            <input type="file" accept=".txt,text/plain" onChange={async e => {
              const file = e.target.files?.[0]; if (!file) return;
              if (file.size > 8000) { setMessage('Report is too large.'); return; }
              const content = await file.text();
              if (content.length > 2000) { setMessage('Report exceeds 2,000 characters.'); return; }
              setNotes(current => ({ ...current, [f.id]: content }));
            }} /></label>
          <button className="primary" disabled={busy}>Request verification</button>
        </form>}
      </> : <>
        <ul>{f.assessment?.partnerChecks?.map(c => <li key={c}>{c}</li>)}</ul>
        <label className="recovery-field">Safe observation<select defaultValue="" disabled={busy} onChange={e => {
          if (e.target.value) void action('/maintenance/faults/' + f.id + '/checks', 'POST', { check: 'damageVisible', result: e.target.value });
          e.target.value = '';
        }}><option value="">Visible damage or smoke?</option><option value="yes">Yes</option><option value="no">No</option><option value="unknown">Unknown</option></select></label>
      </>}
    </article>)}</div>
  </main>;
}
