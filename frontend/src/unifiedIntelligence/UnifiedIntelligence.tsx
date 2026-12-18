import { Activity, BatteryCharging, BrainCircuit, Navigation } from 'lucide-react';
import type { UnifiedResult } from './client';
import { localities, localityLabel as label, useUnifiedReview, type ReviewController, type ReviewConfig } from './useUnifiedReview';
import OptimizationTransferMap from '../geospatial/OptimizationTransferMap';
import RoutingMap from '../intelligentRouting/RoutingMap';
import './unified.css';

const riskPercent=(value:number)=>Math.round(value*100)+'%';

function Review({result}:{result:UnifiedResult}) {
    const {decision,routing,forecast,selectedPolicy}=result;
    const network=decision.recommendations.network;
    const chosen=selectedPolicy==='optimized'?'Candidate allocation':'Baseline allocation';
    const candidates=[...(routing.selected.recommended?[routing.selected.recommended]:[]),...routing.selected.alternatives];
    const destination=routing.evaluation
        ?candidates.find(c=>c.stationId===routing.evaluation?.activeStationId)
        :routing.selected.recommended??undefined;
    return <div className="ui-results">
        <section className="panel">
            <h2><BrainCircuit size={19}/> Shared forecast snapshot</h2>
            <p className="muted">{result.model} · {new Date(result.forecastStart).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST · 120 minutes · synthetic</p>
            <div className="ui-cards">{forecast.map(f=><div className="ui-inner" key={f.stationId}><span>{label(f.stationId)}</span>
                <strong>{f.predictedDemand.toFixed(1)} swaps</strong><div className="ui-spark" aria-label="Eight forecast intervals">
                    {f.points.map(p=><div key={p.intervalStart} title={p.predictedDemand.toFixed(2)+' swaps'} style={{height:`${p.predictedDemand/Math.max(1,...f.points.map(x=>x.predictedDemand))*100}%`}}/>)}
                </div></div>)}</div>
        </section>
        <section className="panel">
            <h2><Activity size={19}/> Predictive risk and inventory</h2>
            <div className="ui-table"><table><thead><tr><th>Station</th><th>Charged: baseline → candidate</th><th>Risk score: baseline → candidate</th></tr></thead>
                <tbody>{decision.stationRisks.map(s=><tr key={s.stationId}><td>{s.name}</td><td>{s.baseline.initialCharged} → {s.candidate.initialCharged}</td><td>{s.baseline.riskScore}/100 → {s.candidate.riskScore}/100</td></tr>)}</tbody>
            </table></div>
            <h3>Baseline alerts</h3>
            {decision.alerts.length? <ul className="ui-list">{decision.alerts.map(a=><li key={a.id}><strong>{a.stationName}: {a.title}</strong><span>{riskPercent(a.frequency)} of synthetic trials · {a.severity}</span></li>)}</ul>:<p>No baseline risk events observed in these trials.</p>}
        </section>
        <section className="panel">
            <h2><BatteryCharging size={19}/> Redistribution decision</h2>
            <h3>{network.title}</h3><p className="muted">{network.explanation}</p>
            <div className="ui-cards"><div className="ui-inner"><span>Baseline served</span><strong>{decision.benchmark.baseline.served}</strong></div><div className="ui-inner"><span>Candidate served</span><strong>{decision.benchmark.optimized.served}</strong></div><div className="ui-inner"><span>Regressed trials</span><strong>{decision.benchmark.regressed} / {decision.benchmark.trials}</strong></div></div>
            <h3>Initial virtual exchange candidate</h3>
            {decision.allocations ? <OptimizationTransferMap baseline={decision.allocations.baseline}
                candidate={decision.allocations.candidate} transfers={network.transfers}
                transfersUsed={network.transfersUsed}
                demand={Object.fromEntries(decision.stationRisks.map(s=>[s.stationId,s.predictedDemand]))}
                selectedPolicy={selectedPolicy}/> : <p role="alert">Virtual inventory snapshot unavailable.</p>}
            <p><strong>Allocation used for route review: {chosen}.</strong> {selectedPolicy==='baseline'?'The candidate was not selected.':'A simulated exchange is being reviewed, not executed.'}</p>
        </section>
        <section className="panel">
            <h2><Navigation size={19}/> Destination review</h2>
            <div className="ui-cards">{([['Baseline',routing.baseline],['Selected allocation',routing.selected]] as const).map(([name,rank])=><div className="ui-inner" key={name}>
                <span>{name}</span><strong>{rank.recommended?.name??'No eligible destination'}</strong>
                {rank.recommended&&<p>Score {rank.recommended.score.toFixed(2)} / 100 (lower is better) · {rank.recommended.etaMinutes.toFixed(1)} min estimate · risk {rank.recommended.simulatedRisk}/100</p>}
                {rank.alternatives.map(a=><p key={a.stationId}>Alternative: {a.name} · score {a.score.toFixed(2)}</p>)}
                {rank.excluded.map(a=><p className="muted" key={a.stationId}>{a.name}: {a.reason.replaceAll('-',' ')}</p>)}
            </div>)}</div>
            {routing.evaluation&&<p role="status"><strong>{routing.evaluation.action==='reroute'?'Suggest reroute':routing.evaluation.action==='keep'?'Retain destination':'No eligible alternative'}:</strong> {label(routing.evaluation.activeStationId)} · {routing.evaluation.reason.replaceAll('-',' ')}</p>}
            <p className="muted">The route recommendation is advisory and uses the initial virtual allocation; routing benefits were not included in the paired benchmark.</p>
        </section>
        <RoutingMap candidates={candidates} origin={routing.origin} target={destination}/>
        <section className="panel"><h2>Review limitations</h2><ul className="ui-limit">{result.limitations.map(s=><li key={s}>{s}</li>)}</ul></section>
    </div>;
}

export function UnifiedIntelligenceView({review}:{review:ReviewController}) {
    const {config,result,busy,error,update,run,valid}=review;
    const {charged,trials,budget,origin,destination,scenario,target}=config;
    return <div className="ui-workspace">
        <section className="panel"><h2>Unified intelligence review</h2>
            <p className="muted">One 120-minute synthetic forecast powers risk analysis, paired optimization and virtual destination review. No live inventory changes.</p>
            <form onSubmit={e=>{e.preventDefault();void run();}}>
                <fieldset disabled={busy} className="ui-fields">
                    {localities.map((s,i)=><label className="ui-field" key={s.id}>{s.name} charged (capacity 10)
                        <input type="number" min="0" max="10" required value={Number.isFinite(charged[i])?charged[i]:''} onChange={e=>update({charged:charged.map((v,j)=>j===i?e.target.valueAsNumber:v)})}/></label>)}
                    <label className="ui-field">Paired trials<input type="number" min="1" max="10" required value={Number.isFinite(trials)?trials:''} onChange={e=>update({trials:e.target.valueAsNumber})}/></label>
                    <label className="ui-field">Exchange budget<input type="number" min="0" max="20" required value={Number.isFinite(budget)?budget:''} onChange={e=>update({budget:e.target.valueAsNumber})}/></label>
                    <label className="ui-field">Starting locality<select value={origin} onChange={e=>update({origin:e.target.value})}>{localities.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                    <label className="ui-field">Current destination<select value={destination} onChange={e=>update({destination:e.target.value})}><option value="">None</option>{localities.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                    <label className="ui-field">Scenario<select value={scenario} onChange={e=>update({scenario:e.target.value as ReviewConfig["scenario"]})}><option value="none">Normal demand</option><option value="demand-surge">2× demand for 30 minutes</option><option value="station-outage">30-minute station outage</option></select></label>
                    {scenario!=='none'&&<label className="ui-field">Affected station<select value={target} onChange={e=>update({target:e.target.value})}>{localities.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
                </fieldset>
                <button className="primary" type="submit" disabled={busy||!valid}>{busy?'Running unified review…':'Run unified review'}</button>
            </form>
            {error&&<p role="alert" className="error">{error}</p>}
        </section>
        {result&&<Review result={result}/>}
    </div>;
}

export default function UnifiedIntelligence() {
    const review=useUnifiedReview();
    return <UnifiedIntelligenceView review={review}/>;
}
