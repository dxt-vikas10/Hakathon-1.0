import { Activity, ArrowRight, BatteryCharging, BrainCircuit, Navigation } from 'lucide-react';
import { localityLabel, type ReviewController } from '../unifiedIntelligence/useUnifiedReview';
import type { UnifiedResult } from '../unifiedIntelligence/client';
import './dashboard.css';

const fmt=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:1});
const time=(s:string)=>new Date(s).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false});
type Destination='Unified intelligence'|'Demand forecast'|'Operations intelligence'|'Network optimization'|'Intelligent routing';

function Summary({result,go}:{result:UnifiedResult;go:(page:Destination)=>void}) {
    const {decision,forecast,routing,selectedPolicy}=result;
    const network=decision.recommendations.network;
    const intervals=new Map<string,number>();
    for(const station of forecast)for(const point of station.points){
        const key=new Date(point.intervalStart).toISOString();
        intervals.set(key,(intervals.get(key)??0)+point.predictedDemand);
    }
    const points=[...intervals].sort(([a],[b])=>a.localeCompare(b));
    const max=Math.max(1,...points.map(([,v])=>v));
    const total=forecast.reduce((sum,s)=>sum+s.predictedDemand,0);
    const alerts=decision.alerts.filter(a=>a.severity==='high'||a.severity==='critical').length;
    const selected=selectedPolicy==='optimized'?decision.benchmark.optimized:decision.benchmark.baseline;
    const dest=routing.selected.recommended;
    return <>
        <p className="dash-source">{result.model} · forecast starts {new Date(result.forecastStart).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST · {decision.trialCount} paired trials · synthetic scenario</p>
        <div className="dash-grid">
            <article className="dash-stat"><div><BrainCircuit size={19}/> Expected swaps</div><strong>{fmt(total)}</strong><small>Across the two virtual stations · 120 min</small><button className="text-button" onClick={()=>go('Demand forecast')}>Forecast workspace <ArrowRight size={14}/></button></article>
            <article className="dash-stat"><div><Activity size={19}/> Baseline risk alerts</div><strong>{decision.alerts.length}</strong><small>{alerts} high / critical · empirical trial events</small><button className="text-button" onClick={()=>go('Operations intelligence')}>Risk workspace <ArrowRight size={14}/></button></article>
            <article className="dash-stat"><div><BatteryCharging size={19}/> Redistribution</div><strong>{selectedPolicy==='optimized'?network.transfersUsed:0} selected</strong><small>{network.transfersUsed} proposed · {selectedPolicy==='optimized'?'candidate selected':'baseline retained'} · {selected.served} served across trials</small><button className="text-button" onClick={()=>go('Network optimization')}>Optimization workspace <ArrowRight size={14}/></button></article>
            <article className="dash-stat"><div><Navigation size={19}/> Recommended destination</div><strong>{dest?.name??'No eligible destination'}</strong><small>{dest?`${fmt(dest.etaMinutes)} min estimate · risk ${dest.simulatedRisk}/100`:'No eligible station under selected allocation'}</small><button className="text-button" onClick={()=>go('Intelligent routing')}>Routing workspace <ArrowRight size={14}/></button></article>
        </div>
        <div className="dash-details">
            <section className="dash-inner"><h3>Shared ML demand outlook</h3><p className="muted">Expected swaps per 15-minute interval · both stations</p>
                <div className="dash-bars" role="list" aria-label="Forecast intervals">
                    {points.map(([start,value])=><div role="listitem" key={start} className="dash-bar" aria-label={`${time(start)} IST: ${fmt(value)} expected swaps`}>
                        <span>{fmt(value)}</span><div className="dash-bar-track"><i style={{height:`${value/max*100}%`}}/></div><small>{time(start)}</small>
                    </div>)}
                </div>
            </section>
            <section className="dash-inner"><h3>Station review</h3><div className="dash-table"><table><thead><tr><th>Station</th><th>Selected charged</th><th>Selected risk /100</th></tr></thead><tbody>
                {decision.stationRisks.map(s=>{const r=selectedPolicy==='optimized'?s.candidate:s.baseline;return <tr key={s.stationId}><td>{s.name}</td><td>{r.initialCharged}</td><td>{r.riskScore}</td></tr>})}
                </tbody></table></div>
                <p className="muted">Selected served: {decision.benchmark.baseline.served} baseline → {selected.served} selected. {decision.benchmark.regressed} candidate regression(s).</p>
                {routing.evaluation&&<p className="muted">Destination review: {routing.evaluation.action.replaceAll('-',' ')} · {localityLabel(routing.evaluation.activeStationId)}</p>}
            </section>
        </div>
    </>;
}

export default function DashboardIntelligence({review,go}:{review:ReviewController;go:(page:Destination)=>void}) {
    const {config,result,error,busy,valid,run}=review;
    return <section className="panel dash-review" aria-label="Intelligence dashboard">
        <div className="panel-head"><div><h2>Intelligence dashboard</h2><p>Forecast, risk, optimization and routing from one shared virtual experiment.</p></div>
            <div className="dash-actions"><button className="secondary" onClick={()=>go('Unified intelligence')}> {result?'View full review':'Configure review'} <ArrowRight size={14}/></button><button className="primary" disabled={busy||!valid} onClick={()=>void run()}>{busy?'Running intelligence review…':result?'Rerun intelligence review':'Run intelligence review'}</button></div>
        </div>
        <p className="dash-scope">S01 / S02 · {config.charged.map((n,i)=>`${i===0?'S01':'S02'}: ${Number.isFinite(n)?n:'—'} charged`).join(' · ')} · {config.budget} exchange budget · {config.trials} trials · Origin: {localityLabel(config.origin)} · Destination: {localityLabel(config.destination)} · {config.scenario.replaceAll('-',' ')}{config.scenario==='none'?'':` at ${localityLabel(config.target)}`}. Separate from the network snapshot; no dispatch.</p>
        {busy&&<p role="status" className="dash-state">Retrieving the shared forecast and evaluating paired trials…</p>}
        {error&&<p role="alert" className="error">{error}. No result is shown for this run.</p>}
        {!valid&&!busy&&<p className="dash-state">Complete the review configuration before running.</p>}
        {!result&&!busy&&!error&&valid&&<p className="dash-state">Run the review to populate real model outputs and simulated decision evidence. No results have been generated for this configuration yet.</p>}
        {result&&<Summary result={result} go={go}/>}
    </section>;
}
