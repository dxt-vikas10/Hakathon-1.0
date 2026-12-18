import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, RefreshCw, ShieldAlert } from "lucide-react";
import {
    getSimulationStations, type VirtualStation, type SimulationHorizon, type DisruptionType
} from "../services/simulation";
import { runDecisionReview, riskTypes, type DecisionResponse, type Severity, type RiskType } from "./client";
import OptimizationTransferMap from "../geospatial/OptimizationTransferMap";
import "./operations.css";

const label: Record<RiskType, string> = {
    stockout: "Online stockout", queue: "Queue congestion", "station-outage": "Station offline"
};
const percentage = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(0)}%`;
const signed = (value: number) => value > 0 ? `+${value}` : String(value);

function SeverityTag({ severity }: { severity: Severity }) {
    return <span className={`ops-severity ops-${severity}`}>{severity}</span>;
}

function Results({ data }: { data: DecisionResponse }) {
    const [filter, setFilter] = useState<"all" | Severity>("all");
    const { stationRisks, alerts, recommendations, benchmark } = data;
    const displayed = alerts.filter(a => filter === "all" || a.severity === filter);
    const network = recommendations.network;
    const advisory = new Map(recommendations.advisory.map(a => [a.alertId, a]));
    const urgent = alerts.filter(a => a.severity === "critical" || a.severity === "high");
    return <div className="ops-results">
        <section className="ops-panel">
            <header className="ops-panel-heading">
                <div><h2>Forecast risk review</h2>
                    <p>{data.horizonMinutes}-minute horizon · {data.trialCount} paired seeds · {data.forecastStart}</p></div>
                <span className="ops-source"><ShieldAlert size={15}/> Synthetic model</span>
            </header>
            <div className="ops-summary">
                <div><span>Critical / high alerts</span><strong className={urgent.length ? "ops-text-critical" : ""}>{urgent.length}</strong></div>
                <div><span>Stations with risk signals</span><strong>{stationRisks.filter(s => s.baseline.riskScore > 0).length}/{stationRisks.length}</strong></div>
                <div><span>Earliest baseline signal</span><strong>{alerts.length ? `Min ${Math.min(...alerts.map(a => a.earliestMinute ?? Infinity))}` : "None"}</strong></div>
                <div><span>Candidate trials improved / tied / regressed</span><strong>{benchmark.improved} / {benchmark.tied} / {benchmark.regressed}</strong></div>
            </div>
            <p className="ops-note">Event frequency is the fraction of sampled synthetic trials containing the event, not a calibrated probability. Minute 0 is the end of the first simulated minute. No alerts does not guarantee risk-free operations.</p>
        </section>

        <section className="ops-panel">
            <header className="ops-panel-heading">
                <div><h2>Prioritized early warnings</h2><p>Baseline events, ranked by severity, earliest observation and frequency.</p></div>
                <label className="ops-filter">Severity
                    <select value={filter} onChange={e=>setFilter(e.target.value as "all" | Severity)}>
                        <option value="all">All alerts</option>
                        {(["critical","high","medium","low"] as const).map(s=><option key={s} value={s}>{s}</option>)}
                    </select>
                </label>
            </header>
            {!displayed.length ? <div className="ops-empty"><CheckCircle2 size={22}/><span>{alerts.length ? "No alerts match this filter." : "No risk events were observed in the sampled baseline trials."}</span></div> :
                <div className="ops-alerts">{displayed.map(a=>{
                    const suggestion=advisory.get(a.id);
                    return <article className={`ops-alert ops-alert-${a.severity}`} key={a.id}>
                        <div className="ops-alert-top">
                            <div className="ops-alert-title"><AlertTriangle size={18}/><div><h3>{a.stationName} · {a.title}</h3><small>{a.stationId}</small></div></div>
                            <SeverityTag severity={a.severity}/>
                        </div>
                        <div className="ops-alert-evidence">
                            <span><strong>{a.occurrences}/{a.trialCount}</strong> trials</span>
                            <span><strong>{percentage(a.frequency)}</strong> frequency</span>
                            <span><Clock size={14}/> Earliest <strong>min {a.earliestMinute}</strong></span>
                            <span>Median first event <strong>{a.medianFirstMinute === null ? "—" : `min ${a.medianFirstMinute}`}</strong></span>
                        </div>
                        <p>{a.explanation}</p>
                        {suggestion && <div className="ops-advisory">
                            <strong>{suggestion.title}</strong><span>Advisory · not separately evaluated</span>
                            <p>{suggestion.explanation}</p>
                        </div>}
                    </article>;
                })}</div>}
        </section>

        <section className="ops-panel">
            <h2>Virtual redistribution decision</h2>
            <p>Only the initial charged/depleted exchange plan is evaluated; there is no physical dispatch or automatic rerouting.</p>
            <div className={`ops-decision ${network.status === "simulation-supported" ? "ops-supported" : ""}`}>
                <div><div className="ops-decision-status">{network.status.replaceAll("-"," ")}</div>
                    <h3>{network.title}</h3><p>{network.explanation}</p></div>
                <strong className="ops-transfer-count">{network.transfersUsed}<small>virtual exchanges</small></strong>
            </div>
            <div className="ops-impact">
                {[
                    {label:"Served drivers",before:benchmark.baseline.served,after:benchmark.optimized.served,delta:network.delta.additionalServed},
                    {label:"Expired requests",before:benchmark.baseline.expired,after:benchmark.optimized.expired,delta:network.delta.expiredReduced},
                    {label:"Queue-minutes",before:benchmark.baseline.totalQueueMinutes,after:benchmark.optimized.totalQueueMinutes,delta:network.delta.queueMinutesReduced}
                ].map(r=><div key={r.label}><span>{r.label}</span>
                    <strong>{r.before} <ArrowRight size={15}/> {r.after}</strong>
                    <small className={r.delta>0?"ops-positive":r.delta<0?"ops-text-critical":""}>
                        {r.delta>0?"Improvement ":r.delta<0?"Regression ":"No change "}{signed(r.delta)}
                    </small></div>)}
            </div>
            <p className="ops-note">Baseline → evaluated candidate, totals across the same simulated drivers and seeds. Comparing unfulfilled arrivals first, then expired requests and queue-minutes. Ties favor the baseline.</p>
            {data.allocations ? <OptimizationTransferMap baseline={data.allocations.baseline}
                candidate={data.allocations.candidate} transfers={network.transfers}
                transfersUsed={network.transfersUsed}
                demand={Object.fromEntries(stationRisks.map(s=>[s.stationId,s.predictedDemand]))}
                selectedPolicy={network.action==="review-virtual-redistribution"?"optimized":"baseline"}/>
                : <p role="alert">Virtual inventory snapshot unavailable.</p>}
            {(network.regressedTrials>0 || network.deteriorations.length>0) && <div className="ops-tradeoffs" role="note">
                <strong>Trade-offs to review</strong>
                <p>{network.regressedTrials} of {data.trialCount} trials regressed.</p>
                {network.deteriorations.length>0 && <ul>{network.deteriorations.map(d=>
                    <li key={`${d.stationId}:${d.type}`}>{d.stationId} · {label[d.type]}: {percentage(d.before)} → {percentage(d.after)}</li>
                )}</ul>}
            </div>}
        </section>

        <section className="ops-panel">
            <h2>Station risk comparison</h2>
            <p>Baseline → candidate event frequencies. Score = 100 × largest event frequency, without double-counting overlaps.</p>
            <div className="ops-table-wrap"><table>
                <thead><tr><th>Station</th><th>Expected swaps</th><th>Initial charged</th><th>Risk score /100</th>
                    {riskTypes.map(t=><th key={t}>{label[t]}</th>)}</tr></thead>
                <tbody>{stationRisks.map(s=><tr key={s.stationId}>
                    <td><strong>{s.name}</strong><small>{s.stationId} · <SeverityTag severity={s.baseline.severity}/></small></td>
                    <td>{s.predictedDemand.toFixed(1)}</td><td>{s.baseline.initialCharged} → {s.candidate.initialCharged}</td>
                    <td>{s.baseline.riskScore} → {s.candidate.riskScore}</td>
                    {riskTypes.map(t=><td key={t}>{percentage(s.baseline.events[t].frequency)} → {percentage(s.candidate.events[t].frequency)}</td>)}
                </tr>)}</tbody>
            </table></div>
            <p className="ops-note">Queue event: at least {data.queueThreshold} waiting drivers at the end of a minute. Stockout: online with zero charged batteries. Outage: offline; not counted as online stockout.</p>
        </section>
        <section className="ops-panel">
            <h2>Trial evidence</h2><p>Each row uses one shared arrival schedule for both policies.</p>
            <div className="ops-table-wrap"><table>
                <thead><tr><th>Seed</th><th>Arrivals</th><th>Served (baseline)</th><th>Served (candidate)</th><th>Outcome</th><th>Schedule hash</th></tr></thead>
                <tbody>{data.trials.map(t=><tr key={t.seed}><td>{t.seed}</td><td>{t.arrivalCount}</td>
                    <td>{t.baselineServed}</td><td>{t.candidateServed}</td>
                    <td className={t.outcome==="regressed"?"ops-text-critical":t.outcome==="improved"?"ops-positive":""}>{t.outcome}</td>
                    <td><code title={t.arrivalScheduleHash}>{t.arrivalScheduleHash.slice(0,12)}…</code></td></tr>)}</tbody>
            </table></div>
            <p className="ops-note">{data.trials.every(t=>t.conservationPassed)?"Battery and driver conservation passed across all paired trials.":"Conservation checks failed."} Results are not real-world forecasts of service outcomes.</p>
        </section>
    </div>;
}

export default function OperationsIntelligence() {
    const [stations,setStations]=useState<VirtualStation[]>([]);
    const [minutes,setMinutes]=useState<SimulationHorizon>(60);
    const [seed,setSeed]=useState(42);
    const [trials,setTrials]=useState(10);
    const [maxTransfers,setMaxTransfers]=useState(3);
    const [queueThreshold,setQueueThreshold]=useState(2);
    const [disruption,setDisruption]=useState<"none" | DisruptionType>("none");
    const [target,setTarget]=useState("");
    const [reload,setReload]=useState(0);
    const [loading,setLoading]=useState(true);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");
    const [result,setResult]=useState<DecisionResponse|null>(null);
    const running=useRef<AbortController|null>(null);

    useEffect(()=>{
        const controller=new AbortController();
        setLoading(true);setError("");
        getSimulationStations(controller.signal).then(data=>{
            if (!controller.signal.aborted) {
                setStations(data.stations);setTarget(data.stations[0]?.id ?? "");
            }
        }).catch(e=>{
            if (!controller.signal.aborted) setError(e instanceof Error?e.message:String(e));
        }).finally(()=>{
            if (!controller.signal.aborted) setLoading(false);
        });
        return ()=>{controller.abort();running.current?.abort();};
    },[reload]);

    function updateStation(id:string,patch:Partial<VirtualStation>) {
        setStations(previous=>previous.map(s=>s.id===id?{...s,...patch}:s));
        setResult(null);
    }

    async function submit(e:FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if(busy || !stations.length)return;
        const controller=new AbortController();
        running.current=controller;
        setBusy(true);setResult(null);setError("");
        try {
            const config=stations.map(({id,capacity,charged,depleted,online,chargingSlots,chargingMinutes,maxWaitMinutes})=>
                ({id,capacity,charged,depleted,online,chargingSlots,chargingMinutes,maxWaitMinutes}));
            const disruptions=disruption==="none"?[]:[{
                type:disruption,stationId:target,startMinute:0,endMinute:15,
                ...(disruption==="demand-surge"?{factor:2}:{})
            }];
            const data=await runDecisionReview({minutes,seed,trials,maxTransfers,queueThreshold,stations:config,disruptions},controller.signal);
            if(!controller.signal.aborted)setResult(data);
        } catch(e) {
            if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e));
        } finally {
            if(!controller.signal.aborted)setBusy(false);
        }
    }
    return <div className="ops-workspace">
        <section className="ops-panel">
            <header className="ops-panel-heading"><div><h2>Run predictive operations review</h2>
                <p>Use one ML forecast window and paired Digital Twin trials to identify future virtual service pressure.</p></div>
                <button className="secondary" type="button" disabled={loading||busy} onClick={()=>{setResult(null);setReload(n=>n+1);}}><RefreshCw size={15}/> Reset inventory</button>
            </header>
            {error&&<p role="alert" className="error">{error}</p>}
            {loading?<p role="status">Loading virtual station configuration…</p>:<form onSubmit={submit}>
                <fieldset className="ops-fieldset" disabled={busy||stations.length===0} onChange={()=>setResult(null)}>
                    <div className="ops-controls">
                        <label>Forecast horizon<select value={minutes} onChange={e=>setMinutes(Number(e.target.value) as SimulationHorizon)}>
                            {[30,60,120].map(m=><option key={m} value={m}>{m} minutes</option>)}</select></label>
                        <label>Seed<input required type="number" min={0} max={4294967295} step={1} value={Number.isNaN(seed)?"":seed} onChange={e=>setSeed(e.currentTarget.valueAsNumber)}/></label>
                        <label>Sampled trials<input required type="number" min={1} max={10} step={1} value={Number.isNaN(trials)?"":trials} onChange={e=>setTrials(e.currentTarget.valueAsNumber)}/></label>
                        <label>Queue threshold<input required type="number" min={1} max={100} step={1} value={Number.isNaN(queueThreshold)?"":queueThreshold} onChange={e=>setQueueThreshold(e.currentTarget.valueAsNumber)}/></label>
                        <label>Transfer budget<input required type="number" min={0} max={200} step={1} value={Number.isNaN(maxTransfers)?"":maxTransfers} onChange={e=>setMaxTransfers(e.currentTarget.valueAsNumber)}/></label>
                        <label>First 15-minute disruption<select value={disruption} onChange={e=>setDisruption(e.target.value as "none"|DisruptionType)}>
                            <option value="none">None</option><option value="demand-surge">Demand ×2</option><option value="station-outage">Station outage</option><option value="power-outage">Power interruption</option></select></label>
                        {disruption!=="none"&&<label>Affected station<select value={target} onChange={e=>setTarget(e.target.value)}>
                            {stations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
                    </div>
                    <h3>Virtual starting conditions</h3>
                    <div className="ops-stations">{stations.map(s=><div key={s.id} className="ops-station">
                        <strong>{s.name} <small>{s.id}</small></strong>
                        <label>Charged batteries ({s.charged})<input aria-label={`${s.name} charged batteries`} type="range" min={0} max={s.charged+s.depleted} step={1} value={s.charged} onChange={e=>{
                            const charged=Number(e.target.value);updateStation(s.id,{charged,depleted:s.charged+s.depleted-charged});
                        }}/></label>
                        <small>{s.depleted} depleted · {s.charged+s.depleted}/{s.capacity} total inventory</small>
                        <label className="ops-check"><input type="checkbox" checked={s.online} onChange={e=>updateStation(s.id,{online:e.target.checked})}/> Online</label>
                    </div>)}</div>
                    <button className="primary" type="submit"><ShieldAlert size={17}/>{busy?"Analyzing virtual risk…":"Generate risk review"}</button>
                </fieldset>
            </form>}
            {busy&&<p role="status" className="ops-note">Fetching a shared forecast and evaluating baseline and candidate scenarios…</p>}
        </section>
        {result&&<Results data={result}/>}
    </div>;
}
