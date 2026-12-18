import { useEffect, useMemo, useState } from 'react';
import type { Station } from '../services/network';
import { locateStations, resolveTransfers, type Transfer } from './model';
import StationMap from './StationMap';
import { RouteSummary, useRouteRequest } from './DriverExperience';

/** Pass optimizer-produced transferPlan here; omit it to preview manually drafted transfers. */
export default function RedistributionMap({ stations, transferPlan, inventoryOnly }: { stations: Station[]; transferPlan?: Transfer[]; inventoryOnly?: boolean }) {
  const mapped = useMemo(()=>locateStations(stations),[stations]);
  const [draft,setDraft]=useState<Transfer[]>([]);
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const [amount,setAmount]=useState('1');
  const [active,setActive]=useState(-1);
  const transfers=transferPlan??draft;
  const links=resolveTransfers(mapped,transfers);
  const selected=links.find(l=>l.index===active);
  const {route,loading,clear,request}=useRouteRequest();
  const key=selected?JSON.stringify([selected.transfer,selected.from.coordinate,selected.to.coordinate]):'';
  useEffect(()=>{clear()},[key]);
  const canAdd=from!==to && mapped.some(s=>s.id===from) && mapped.some(s=>s.id===to) && Number.isInteger(Number(amount)) && Number(amount)>0;
  return <div className="geo-redistribution">
    <p className="geo-note">{transferPlan?'Optimizer-supplied plan (read-only).':'Draft transfer preview only; does not optimize, dispatch or change inventory.'} Dashed purple arrows indicate direction, not road geometry.</p>
    {!transferPlan&&<div className="geo-transfer-form">
      <label className="geo-field">From<select value={from} onChange={e=>setFrom(e.target.value)}><option value="">Select donor</option>{mapped.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="geo-field">To<select value={to} onChange={e=>setTo(e.target.value)}><option value="">Select receiver</option>{mapped.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="geo-field">Batteries<input type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <button className="primary" disabled={!canAdd} onClick={()=>{setDraft([...draft,{from,to,amount:Number(amount)}]);setActive(draft.length);clear()}}>Add transfer</button>
    </div>}
    <StationMap inventoryOnly={inventoryOnly} stations={mapped} transfers={transfers} activeTransfer={active} onTransfer={index=>{setActive(index);clear()}} route={selected?route:undefined}/>
    {links.length!==transfers.length&&<p role="status">{transfers.length-links.length} invalid or unmapped transfer(s) not shown.</p>}
    <div className="geo-transfer-list">
      {links.map(({transfer,from,to,index})=><div className="geo-transfer-row" key={index}><button className={'geo-station-row '+(active===index?'geo-selected':'')} aria-pressed={active===index} onClick={()=>{setActive(index);clear()}}><span><strong>{from.name} → {to.name}</strong><small>{transfer.amount} batteries</small></span></button>{!transferPlan&&<button className="secondary" aria-label={`Remove transfer ${index+1}`} onClick={()=>{setDraft(draft.filter((_,i)=>i!==index));setActive(-1);clear()}}>Remove</button>}</div>)}
    </div>
    {selected&&<><button className="primary" disabled={loading} onClick={()=>void request([selected.from.coordinate,selected.to.coordinate])}>Plan selected transfer route</button><RouteSummary route={route} loading={loading}/></>}
  </div>;
}
