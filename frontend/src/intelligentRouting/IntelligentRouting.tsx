import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { previewRouting } from './preview';
import { Navigation, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { locateStations, DEFAULT_CENTER } from '../geospatial/model';
import type { Station } from '../services/network';
import { fetchRouting, type Candidate, type Journey, type RoutingResult } from './client';
import RoutingMap from './RoutingMap';
import './routing.css';

const reasons:Record<string,string>={
  'current-station-ineligible':'The chosen station no longer meets the current constraints.',
  'better-ranked-station':'A substantially lower-cost station is now available.',
  'current-best':'The chosen station is still the best-ranked option.',
  'small-improvement':'The alternative is not sufficiently better to switch.',
  cooldown:'Recent reroute: waiting to avoid repeated switches.',
  'reroute-limit':'Reroute limit reached for this demo journey.',
  'no-eligible-stations':'No station currently meets your constraints.',
  'reroute-limit-current-unavailable':'The current station is unavailable and the reroute limit was reached. Start a new search.',
  'offline':'Offline','no-charged-batteries':'No charged batteries','outside-radius':'Outside radius',
  'above-queue-limit':'Above queue limit','invalid-inventory':'Invalid inventory','missing-coordinates':'Missing coordinates'
};
const num=(v:number|null)=>v===null?'Unknown':v.toFixed(1);
function CandidateCard({candidate:c,recommended,active,choose,busy}:{candidate:Candidate;recommended:boolean;active:boolean;choose:()=>void;busy:boolean}) {
  const reduce=useReducedMotion();
  return <motion.article initial={reduce?false:{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{duration:.24}} className={'idr-candidate '+(active?'idr-active':'')+(recommended?' idr-recommended':'')}>
    <div className="idr-card-head"><div><span className="idr-label">{active?'Selected destination':recommended?'Best weighted score':'Alternative'} · {c.stationId}</span><h3>{c.name}</h3></div>
      <div className="idr-score"><strong>{c.score.toFixed(1)}</strong><small>cost / 100 · lower is better</small></div></div>
    <div className="idr-metrics"><div><small>Estimated travel</small><strong>{num(c.etaMinutes)} min</strong><span>{num(c.distanceKm)} km straight-line</span></div>
      <div><small>Current queue model</small><strong>{c.queueMinutes} min</strong><span>{c.queue} waiting</span></div>
      <div><small>Charged now</small><strong>{c.charged}/{c.capacity}</strong><span>Projected at arrival: {num(c.projectedChargedAtArrival)}</span></div>
      <div><small>Stock pressure</small><strong className={'idr-risk '+c.riskLevel}>{c.riskLevel}</strong><span>{c.forecastStatus==='synthetic'?'Synthetic ML forecast':'Forecast unavailable'}</span></div></div>
    <details><summary>Score breakdown</summary><dl className="idr-breakdown">{Object.entries(c.costBreakdown).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v.toFixed(2)} pts</dd></div>)}</dl></details>
    <button className={active?'secondary':'primary'} disabled={active||busy} onClick={choose}><Navigation size={15}/>{active?'Selected':'Select destination'}</button>
  </motion.article>;
}
export default function IntelligentRouting({stations}:{stations:Station[]}) {
  const demoMode=import.meta.env.VITE_PUBLIC_PREVIEW==='true'&&import.meta.env.VITE_DATA_MODE==='demo';
  const stationsRef=useRef(stations);stationsRef.current=stations;
  const outageRef=useRef<string[]>([]);
  const [outages,setOutages]=useState<string[]>([]);
  const mapped=useMemo(()=>locateStations(stations),[stations]);
  const [originId,setOriginId]=useState('S01');
  const [radius,setRadius]=useState(20);
  const [maxQueue,setMaxQueue]=useState(30);
  const [result,setResult]=useState<RoutingResult|null>(null);
  const [resultOrigin,setResultOrigin]=useState<{lat:number;lon:number}|null>(null);
  const [journey,setJourney]=useState<Journey>();
  const [monitor,setMonitor]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  const origin=mapped.find(s=>s.id===originId)?.coordinate??DEFAULT_CENTER;
  function reset() {
    request.current?.abort();request.current=null;
    outageRef.current=[];setOutages([]);
    setBusy(false);setResult(null);setResultOrigin(null);setJourney(undefined);setMonitor(false);setError('');
  }
  useEffect(()=>()=>request.current?.abort(),[]);
  async function evaluate(reassess=false) {
    if (request.current) return;
    const controller=new AbortController();request.current=controller;setBusy(true);setError('');
    try {
      const input={origin,radiusKm:radius,maxQueueMinutes:maxQueue,...(reassess&&journey?{journey}:{})};
      const next=demoMode?previewRouting(stationsRef.current.map(s=>outageRef.current.includes(s.id)?{...s,online:false}:s),input):await fetchRouting(input,controller.signal);
      if(controller.signal.aborted)return;
      setResultOrigin(origin);setResult(next);
      if(next.evaluation) {
        if(next.evaluation.activeStationId) setJourney(next.evaluation.journey);
        else {setJourney(undefined);setMonitor(false);}
      } else setJourney(undefined);
    } catch(e) {
      if(!controller.signal.aborted) {setError(e instanceof Error?e.message:String(e));setMonitor(false);setResult(null);setJourney(undefined);}
    } finally {
      if(request.current===controller){request.current=null;setBusy(false);}
    }
  }
  useEffect(()=>{
    if(!monitor||!journey)return;
    const timer=setInterval(()=>void evaluate(true),30000);
    return()=>clearInterval(timer);
  },[monitor,journey,originId,radius,maxQueue]);
  const rows=result?[...(result.recommended?[result.recommended]:[]),...result.alternatives]:[];
  const target = journey ? rows.find(c=>c.stationId===journey.stationId)
    : result?.evaluation?.action==='no-alternative' ? undefined : result?.recommended??undefined;
  const liveTarget=target?stations.find(s=>s.id===target.stationId):undefined;
  const unavailable=!!target&&(!liveTarget||!liveTarget.online||liveTarget.charged<=0||outages.includes(target.stationId)||
    (resultOrigin!==null&&(resultOrigin.lat!==origin.lat||resultOrigin.lon!==origin.lon)));
  function choose(c:Candidate) {
    if(busy||!result)return;
    setMonitor(false);setJourney({stationId:c.stationId,rerouteCount:0,lastRerouteAt:null});
    setResult({...result,evaluation:null});
  }
  return <section className="idr-layout">
    <div className="panel idr-controls">
      <h2>Routing criteria</h2>{demoMode&&<p className="idr-preview-note">Public preview · local synthetic ranking. Trained ML and backend are not connected.</p>}<p className="muted">Prototype on synthetic station data. Locality coordinates are not verified facilities. Optional road preview; no reservation or battery-range guarantee.</p>
      <label className="field">Demo starting point<select disabled={busy} value={originId} onChange={e=>{reset();setOriginId(e.target.value)}}>{mapped.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="field">Search radius · {radius} km<input disabled={busy} type="range" min="1" max="40" value={radius} onChange={e=>{reset();setRadius(Number(e.target.value))}}/></label>
      <label className="field">Maximum modeled queue · {maxQueue} min<input disabled={busy} type="range" min="0" max="60" step="3" value={maxQueue} onChange={e=>{reset();setMaxQueue(Number(e.target.value))}}/></label>
      <button className="primary wide" disabled={busy||!mapped.length} onClick={()=>{setMonitor(false);void evaluate(false)}}><Navigation size={16}/>{busy?'Evaluating…':'Find best station'}</button>
      {journey&&<div className="idr-monitor"><h3>Destination monitoring</h3><p className="muted">{journey.rerouteCount}/{result?.policy.maxReroutes??3} changes used. Reassess the latest network snapshot using this fixed demo starting point.</p>
        <button className="secondary wide" disabled={busy} onClick={()=>void evaluate(true)}><RefreshCw size={15}/>Re-evaluate route</button>
        {demoMode&&<button className="secondary wide" disabled={busy} onClick={()=>{if(!journey)return;outageRef.current=[...new Set([...outageRef.current,journey.stationId])];setOutages(outageRef.current);void evaluate(true)}}><AlertTriangle size={15}/>Simulate selected station outage</button>}
        <label className="idr-toggle"><input type="checkbox" checked={monitor} onChange={e=>setMonitor(e.target.checked)}/> Recheck every 30 seconds while this page is open</label>
      </div>}
      {demoMode&&outages.length>0&&<button className="secondary wide" disabled={busy} onClick={()=>reset()}>Reset simulated outages</button>}
      {error&&<p className="error" role="alert">{error}. No current recommendation is available.</p>}
    </div>
    <div className="idr-results">
      {!result&&!error&&<div className="panel idr-empty"><Navigation size={32}/><h2>{busy?'Evaluating station and forecast data…':'Compare stations intelligently'}</h2><p className="muted">Rank eligible stations by travel, queue, projected stock pressure, availability, demand, distance and capacity.</p></div>}
      {result&&<>
        <div className="panel idr-status"><div><h2>Routing results</h2><p className="muted">Snapshot {new Date(result.snapshotAt).toLocaleTimeString()} · {demoMode?'Local preview; no trained forecast':`${result.forecastCoverage.available}/${result.forecastCoverage.total} candidates with usable synthetic forecasts`}</p></div>
          {result.forecastCoverage.available<result.forecastCoverage.total&&<p className="idr-warning"><AlertTriangle size={16}/> Missing forecasts receive conservative penalties; current supply is not guaranteed at arrival.</p>}
          {result.evaluation&&<div role="status" className={'idr-warning '+(result.evaluation.action==='no-alternative'?'':'idr-good')}><CheckCircle2 size={16}/><span><strong>{result.evaluation.action==='reroute'?'Rerouted':result.evaluation.action==='keep'?'Destination retained':'No active destination'}</strong> — {reasons[result.evaluation.reason]??result.evaluation.reason}</span></div>}
          {!rows.length&&<p role="status">No eligible stations. Try different constraints; do not assume a battery is available.</p>}
        </div>
        <RoutingMap candidates={rows} origin={resultOrigin??origin} target={target} unavailable={unavailable}
          disabled={busy} onSelect={id=>{const c=rows.find(r=>r.stationId===id);if(c)choose(c);}}/>
        {rows.map((c,i)=><CandidateCard key={c.stationId} candidate={c} recommended={i===0} active={journey?.stationId===c.stationId} busy={busy} choose={()=>choose(c)}/>)}
        {!!result.excluded.length&&<div className="panel"><h3>Excluded stations</h3><ul className="idr-excluded">{result.excluded.map(s=><li key={s.stationId}>{s.name} — {reasons[s.reason]??s.reason}</li>)}</ul></div>}
      </>}
    </div>
  </section>;
}
