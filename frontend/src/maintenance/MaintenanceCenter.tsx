import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../auth/client';
import { Activity, ClipboardList, RefreshCw, ShieldCheck } from 'lucide-react';
import './maintenance.css';

type Fault = {
  id:number; stationId:string; category:string; description:string; severity:string;
  status:string; reporter:string; assignee:string|null; assessment:{label:string;safetyNote:string;likelyCause:string;confidence:string;partnerChecks:string[];possibleChecks:string[];technicianRequired:boolean;driverImpact:string;recommendedNextStep:string}|null;
  inspectionNotes:string|null; verifiedBy:string|null; createdAt:number;
};
const categories=['battery','charger','connectivity','payment','software','physical_damage','other'];
const severityOptions=['low','medium','high','critical'];
async function request<T>(path:string,method='GET',body?:object):Promise<T>{
  const response=await apiFetch(path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(data?.error||`Request failed (${response.status})`);
  return data as T;
}
export default function MaintenanceCenter({userRole}:{userRole:'driver'|'operator'|'admin'}){
  const [faults,setFaults]=useState<Fault[]>([]);
  const [stationId,setStationId]=useState('S01');
  const [category,setCategory]=useState('connectivity');
  const [severity,setSeverity]=useState('medium');
  const [description,setDescription]=useState('');
  const [assignee,setAssignee]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const load=useCallback(async()=>{try{const data=await request<{faults:Fault[]}>('/maintenance/faults');setFaults(data.faults);setError('')}catch(e){setError(e instanceof Error?e.message:'Unable to load maintenance reports.')}},[]);
  useEffect(()=>{void load()},[load]);
  async function run(action:()=>Promise<unknown>,success:string){setBusy(true);setError('');setMessage('');try{await action();setMessage(success);await load()}catch(e){setError(e instanceof Error?e.message:'Action failed.')}finally{setBusy(false)}}
  const create=()=>run(async()=>{if(!description.trim())throw new Error('Describe the reported fault first.');await request('/maintenance/faults','POST',{stationId,category,severity,description});setDescription('')},'Fault report created.');
  return <div className="maintenance-page">
    <div className="maintenance-intro"><div><span className="maintenance-kicker"><Activity size={14}/> STATION RELIABILITY WORKSPACE</span><h2>Station maintenance</h2><p>Track reported faults, coordinate technicians and document human verification.</p></div><button className="secondary" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button></div>
    <div className="maintenance-safety"><ShieldCheck size={18}/><span><strong>Safety gate:</strong> AI triage is advisory only. Only qualified personnel can inspect equipment and verify a station's return to service.</span></div>
    <section className="maintenance-panel"><h3><ClipboardList size={17}/> Report a station fault</h3><div className="maintenance-form">
      <label>Station ID<input value={stationId} onChange={e=>setStationId(e.target.value)} placeholder="e.g. S01"/></label>
      <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(x=><option key={x} value={x}>{x.replace('_',' ')}</option>)}</select></label>
      <label>Severity<select value={severity} onChange={e=>setSeverity(e.target.value)}>{severityOptions.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="maintenance-description">Description<textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={2000} placeholder="Describe the observed symptom and when it was noticed."/></label>
      <button className="primary" onClick={()=>void create()} disabled={busy}>Submit fault report</button>
    </div></section>
    {error&&<p className="maintenance-error" role="alert">{error}</p>}{message&&<p className="maintenance-success" role="status">{message}</p>}
    <div className="maintenance-list-head"><div><h3>Fault reports</h3><p>{faults.length} recorded reports</p></div></div>
    {!faults.length?<div className="maintenance-empty">No maintenance reports yet. Submit a fault report to begin.</div>:<div className="maintenance-grid">{faults.map(f=><article className="maintenance-card" key={f.id}>
      <div className="maintenance-card-top"><span className="maintenance-id">FAULT #{f.id} · {f.stationId}</span><span className={`maintenance-severity ${f.severity}`}>{f.severity}</span></div>
      <h4>{f.category.replace('_',' ')}</h4><p>{f.description}</p>
      <div className="maintenance-meta"><span>Status: <strong>{f.status.replace('_',' ')}</strong></span><span>Reported by {f.reporter}</span></div>
      {f.assignee&&<div className="maintenance-meta">Assigned to <strong>{f.assignee}</strong></div>}
      {f.assessment&&<div className="maintenance-assessment"><strong>{f.assessment.label}</strong><p><b>Possible cause:</b> {f.assessment.likelyCause}</p><p><b>Confidence:</b> {f.assessment.confidence}</p><p><b>Safe partner checks:</b></p><ul>{f.assessment.partnerChecks.map(x=><li key={x}>{x}</li>)}</ul><p><b>Next step:</b> {f.assessment.recommendedNextStep}</p><p><b>Driver impact:</b> {f.assessment.driverImpact}</p><p>{f.assessment.safetyNote}</p></div>}
      <div className="maintenance-actions">
        {!f.assessment&&<button className="secondary" disabled={busy} onClick={()=>void run(()=>request(`/maintenance/faults/${f.id}/assess`,'POST',{}),'Preliminary triage added.')}>Run AI triage</button>}
        {!['closed','awaiting_verification'].includes(f.status)&&<button className="secondary" disabled={busy} onClick={()=>{const name=window.prompt('Technician name or team:');if(name?.trim())void run(()=>request(`/maintenance/faults/${f.id}/assign`,'POST',{assignee:name.trim()}),'Technician assigned.')}}>Assign technician</button>}
        {f.status==='assigned'&&<button className="secondary" disabled={busy} onClick={()=>void run(()=>request(`/maintenance/faults/${f.id}`,'PATCH',{status:'in_progress'}),'Work marked in progress.')}>Start work</button>}
        {f.status==='in_progress'&&<button className="secondary" disabled={busy} onClick={()=>void run(()=>request(`/maintenance/faults/${f.id}`,'PATCH',{status:'awaiting_verification'}),'Sent for qualified inspection.')}>Request verification</button>}
        {f.status==='awaiting_verification'&&userRole==='admin'&&<button className="secondary" disabled={busy} onClick={()=>{const notes=window.prompt('Enter qualified inspection findings and evidence summary:');if(notes?.trim())void run(()=>request(`/maintenance/faults/${f.id}/verify`,'POST',{inspectionNotes:notes.trim()}),'Human verification recorded; fault closed.')}}>Record verification</button>}
      </div>
      {f.verifiedBy&&<p className="maintenance-verified"><ShieldCheck size={14}/> Verified by {f.verifiedBy}</p>}
    </article>)}</div>}
  </div>;
}
