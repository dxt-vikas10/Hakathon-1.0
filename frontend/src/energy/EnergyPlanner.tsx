import {useEffect, useRef, useState, type FormEvent} from 'react';
import {apiFetch} from '../auth/client';
import type {Station} from '../services/network';
import './energy.css';

type Slot = {index:number; hour:number; dayOffset:number; peak:boolean; rate:number; gridKwh:number};
type Schedule = {gridKwh:number; batteryKwh:number; cost:number; peakKw:number; unmetGridKwh:number; slots:Slot[]};
type Plan = {
  stationId:string; stationName:string; requestedPacks:number; eligiblePacks:number;
  powerKw:number; requiredGridKwh:number; immediate:Schedule; optimized:Schedule;
  estimatedSaving:number; alerts:string[];
};
const fields = [
  ['packs','Packs to charge',1,100,1,5],
  ['packKwh','Energy per pack (kWh)',0.1,200,'any',3],
  ['efficiency','Charging efficiency (0.5–1)',0.5,1,'any',0.9],
  ['chargerCount','Available chargers',1,100,1,4],
  ['chargerKw','Power per charger (kW)',0.1,500,'any',3],
  ['siteKw','Site power limit (kW)',0.1,5000,'any',12],
  ['offPeakRate','Off-peak rate (₹/kWh)',0,1000,'any',6],
  ['peakRate','Peak rate (₹/kWh)',0,1000,'any',10],
  ['startHour','Start hour (0–23, IST)',0,23,1,17],
  ['hours','Available hours',1,24,1,12],
  ['peakStart','Peak starts (0–23)',0,23,1,18],
  ['peakEnd','Peak ends (0–23)',0,23,1,22],
] as const;
const num = (n:number) => n.toLocaleString('en-IN',{maximumFractionDigits:2});
const money = (n:number) => n.toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const hour = (n:number) => String(n).padStart(2,'0')+':00';

export default function EnergyPlanner({stations}:{stations:Station[]}) {
  const [stationId,setStationId] = useState(stations[0]?.id ?? '');
  const [plan,setPlan] = useState<Plan|null>(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const request = useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const invalidate = () => {
    request.current?.abort();
    request.current=null;
    setBusy(false); setPlan(null); setError('');
  };
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input:Record<string,string|number> = {stationId};
    for (const [key] of fields) input[key]=Number(data.get(key));
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setBusy(true); setError(''); setPlan(null);
    try {
      const response=await apiFetch('/energy/plan',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(input),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])
      });
      const body=await response.json();
      if (!response.ok) throw new Error(body?.error || 'Planning request failed');
      if (!body?.optimized?.slots || !body?.immediate?.slots || !Array.isArray(body.alerts)) throw new Error('Invalid planning response');
      if (request.current===controller) setPlan(body as Plan);
    } catch (e) {
      if (request.current===controller) setError(e instanceof Error?e.message:'Planning service unavailable');
    } finally {
      if (request.current===controller) {setBusy(false); request.current=null;}
    }
  }
  return <div className="energy-planner">
    <section className="panel">
      <div className="panel-head"><div><h2>Station charging scenario</h2>
        <p>Estimate grid energy and compare immediate charging with a lower-cost schedule.</p></div></div>
      <p className="muted">BEMS scenario inputs are assumptions. Inventory slots are an upper bound on chargeable packs. No charger commands are sent.</p>
      <form onSubmit={submit} onChange={invalidate}>
        <div className="energy-fields">
          <label>Station
            <select value={stationId} onChange={e=>setStationId(e.target.value)} required>
              {stations.map(s=><option key={s.id} value={s.id}>{s.name} ({s.id})</option>)}
            </select>
          </label>
          {fields.map(([key,label,min,max,step,value])=><label key={key}>{label}
            <input type="number" name={key} min={min} max={max} step={step} defaultValue={value} required/>
          </label>)}
        </div>
        <button className="primary" disabled={busy||!stationId} type="submit">{busy?'Calculating…':'Compare schedules'}</button>
      </form>
      {error&&<p className="error" role="alert">{error}</p>}
    </section>
    {plan&&<section className="panel" aria-live="polite">
      <div className="panel-head"><div><h2>{plan.stationName} · Charging comparison</h2>
        <p>Scenario estimate · {plan.eligiblePacks} eligible of {plan.requestedPacks} requested packs</p></div></div>
      <div className="energy-stats">
        <div><span>Grid energy needed</span><strong>{num(plan.requiredGridKwh)} kWh</strong></div>
        <div><span>Power ceiling</span><strong>{num(plan.powerKw)} kW</strong></div>
        <div><span>Estimated saving</span><strong>{money(plan.estimatedSaving)}</strong></div>
      </div>
      <div className="energy-stats">
        {[['Immediate',plan.immediate],['Cost optimized',plan.optimized]].map(([label,schedule])=>{
          const s=schedule as Schedule;
          return <div key={label as string}><span>{label as string}</span><strong>{money(s.cost)}</strong>
            <small>{num(s.gridKwh)} kWh grid · {num(s.unmetGridKwh)} kWh unmet</small></div>;
        })}
      </div>
      {plan.alerts.length>0&&<ul className="energy-alerts">{plan.alerts.map(a=><li key={a}>{a}</li>)}</ul>}
      <h3>Optimized hourly schedule</h3>
      <div className="table-wrap"><table><thead><tr><th>Hour</th><th>Tariff</th><th>Rate</th><th>Grid energy</th></tr></thead>
        <tbody>{plan.optimized.slots.map(s=><tr key={s.index}><td>{s.dayOffset>0?'Next day ':''}{hour(s.hour)}</td>
          <td>{s.peak?'Peak':'Off-peak'}</td><td>{money(s.rate)}/kWh</td><td>{num(s.gridKwh)} kWh</td></tr>)}</tbody>
      </table></div>
      <p className="muted">Hourly slots use a constant power ceiling and tariff. Cost comparison excludes demand charges, taxes and battery ageing.</p>
    </section>}
  </div>;
}
