import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, BatteryCharging, FlaskConical, RefreshCw } from "lucide-react";
import {
    getSimulationStations, type DisruptionType, type SimulationHorizon,
    type VirtualStation
} from "../services/simulation";
import { runOptimization, type OptimizationResponse } from "../services/optimization";
import "./NetworkOptimization.css";

const percent = (value: number | null) =>
    value === null ? "—" : `${(value * 100).toFixed(1)}%`;
const number = (value: number | null) =>
    value === null ? "—" : value.toLocaleString("en-IN", { maximumFractionDigits: 1 });

function Result({ result }: { result: OptimizationResponse }) {
    const { plan, benchmark, primary } = result;
    const stats = [
        ["Served drivers", benchmark.baseline.served, benchmark.optimized.served],
        ["Unfulfilled drivers", benchmark.baseline.arrived - benchmark.baseline.served,
            benchmark.optimized.arrived - benchmark.optimized.served],
        ["Expired requests", benchmark.baseline.expired, benchmark.optimized.expired],
        ["Queue-minutes", benchmark.baseline.totalQueueMinutes, benchmark.optimized.totalQueueMinutes]
    ] as const;
    return <div className="opt-results">
        <section className="opt-panel" aria-label="Benchmark results">
            <div className="opt-heading">
                <div><h2>Paired simulation benchmark</h2>
                    <p>{benchmark.trials} seed{benchmark.trials === 1 ? "" : "s"} · same arrivals per policy · synthetic forecasts</p></div>
                <span className="opt-tag">{benchmark.preferredPolicy === "optimized" ? "Candidate preferred" : "Baseline preferred"}</span>
            </div>
            <div className="opt-summary">
                <div><span>Initial demand uncovered</span><strong>{plan.improvement.uncoveredDemandBefore} <ArrowRight size={16}/> {plan.improvement.uncoveredDemandAfter}</strong></div>
                <div><span>Virtual transfers</span><strong>{plan.transfersUsed} <small>/ {result.maxTransfers}</small></strong></div>
                <div><span>Fulfillment (all trials)</span><strong>{percent(benchmark.baseline.fulfillmentRate)} <ArrowRight size={16}/> {percent(benchmark.optimized.fulfillmentRate)}</strong></div>
                <div><span>Trials improved / tied / regressed</span><strong>{benchmark.improved} / {benchmark.tied} / {benchmark.regressed}</strong></div>
            </div>
            <div className="opt-legend"><span><i className="opt-baseline"/> Baseline</span><span><i className="opt-candidate"/> Candidate</span></div>
            {stats.map(([label,before,after]) => {
                const max = Math.max(before, after, 1);
                return <div className="opt-comparison" key={label}>
                    <strong>{label}</strong>
                    <div><span>Baseline</span><div className="opt-track"><i className="opt-baseline" style={{width:`${100*before/max}%`}}/></div><b>{number(before)}</b></div>
                    <div><span>Candidate</span><div className="opt-track"><i className="opt-candidate" style={{width:`${100*after/max}%`}}/></div><b>{number(after)}</b></div>
                </div>;
            })}
            <p className="opt-note">Actual simulated outcomes are shown without suppressing regressions. Preference compares unfulfilled drivers, expired requests, then queue-minutes; ties favor no transfers.</p>
        </section>
        <div className="opt-columns">
            <section className="opt-panel">
                <h2>Initial inventory allocation</h2>
                <p>Forecast from {result.forecastStart}. Each station keeps its original total inventory.</p>
                <div className="opt-table-wrap"><table>
                    <thead><tr><th>Station</th><th>Expected swaps</th><th>Before</th><th>Candidate</th></tr></thead>
                    <tbody>{plan.baseline.allocation.stations.map(s => {
                        const next = plan.optimized.allocation.stations.find(n => n.id === s.id);
                        return <tr key={s.id}><td>{s.name}<small>{s.id}{s.online ? "" : " · offline"}</small></td>
                            <td>{number(result.demandByStation[s.id])}</td><td>{s.charged}</td><td>{next?.charged ?? "—"}</td></tr>;
                    })}</tbody>
                </table></div>
            </section>
            <section className="opt-panel">
                <h2>Virtual exchange plan</h2>
                <p>Charged battery movement is paired with an equal depleted battery return.</p>
                {plan.transfers.length ? <ul className="opt-transfers">{plan.transfers.map((t,i) =>
                    <li key={i}><BatteryCharging size={17}/><span>{t.fromStationId} <ArrowRight size={14}/> {t.toStationId}</span><strong>{t.batteries}</strong></li>
                )}</ul> : <p className="opt-note">No exchange needed or feasible within the budget.</p>}
                <p className="opt-note">Instant pre-simulation exchange only. No transport time, costs, compatibility or geographical routing constraints.</p>
            </section>
        </div>
        <section className="opt-panel">
            <h2>Trial evidence</h2>
            <p>Seed {primary.seed} schedule: {primary.arrivalCount} arrivals · SHA-256 {primary.arrivalScheduleHash.slice(0,16)}…</p>
            <div className="opt-table-wrap"><table>
                <thead><tr><th>Seed</th><th>Arrivals</th><th>Baseline served</th><th>Candidate served</th><th>Baseline queue-min</th><th>Candidate queue-min</th><th>Outcome</th></tr></thead>
                <tbody>{result.trials.map(t => <tr key={t.seed}>
                    <td>{t.seed}</td><td>{t.arrivalCount}</td><td>{t.baseline.served}</td><td>{t.optimized.served}</td>
                    <td>{t.baseline.totalQueueMinutes}</td><td>{t.optimized.totalQueueMinutes}</td>
                    <td><span className={`opt-outcome ${t.outcome}`}>{t.outcome}</span></td>
                </tr>)}</tbody>
            </table></div>
            <p className="opt-note">{result.trials.every(t => t.baseline.conservationPassed && t.optimized.conservationPassed)
                ? "Battery and driver conservation passed for every trial." : "Conservation validation failed."}
                {" "}Results are synthetic simulation evidence only, not field-validated savings.</p>
        </section>
    </div>;
}

export default function NetworkOptimization() {
    const [stations,setStations] = useState<VirtualStation[]>([]);
    const [minutes,setMinutes] = useState<SimulationHorizon>(60);
    const [seed,setSeed] = useState(42);
    const [maxTransfers,setMaxTransfers] = useState(3);
    const [trials,setTrials] = useState(3);
    const [disruption,setDisruption] = useState<"none" | DisruptionType>("none");
    const [target,setTarget] = useState("");
    const [reload,setReload] = useState(0);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [result,setResult] = useState<OptimizationResponse | null>(null);
    const request = useRef<AbortController | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true); setError("");
        getSimulationStations(controller.signal)
            .then(data => { if (!controller.signal.aborted) {
                setStations(data.stations); setTarget(data.stations[0]?.id ?? "");
            }})
            .catch(e => { if (!controller.signal.aborted) setError(String(e.message || e)); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => { controller.abort(); request.current?.abort(); };
    }, [reload]);

    function updateStation(id: string, patch: Partial<VirtualStation>) {
        setStations(previous => previous.map(s => s.id === id ? { ...s, ...patch } : s));
        setResult(null);
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy || !stations.length) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true); setError(""); setResult(null);
        try {
            const config = stations.map(({ id, capacity, charged, depleted, online, chargingSlots, chargingMinutes, maxWaitMinutes }) =>
                ({ id, capacity, charged, depleted, online, chargingSlots, chargingMinutes, maxWaitMinutes }));
            const disruptions = disruption === "none" ? [] : [{
                type: disruption, stationId: target, startMinute: 0, endMinute: 15,
                ...(disruption === "demand-surge" ? { factor: 2 } : {})
            }];
            const data = await runOptimization({ minutes, seed, maxTransfers, trials, stations: config, disruptions }, controller.signal);
            if (!controller.signal.aborted) setResult(data);
        } catch (e) {
            if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
        } finally {
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    return <div className="opt-workspace">
        <section className="opt-panel">
            <div className="opt-heading"><div><h2>Configure redistribution experiment</h2>
                <p>Compare an ML-guided initial allocation against the same unmodified virtual network.</p></div>
                <button type="button" className="secondary" disabled={busy || loading} onClick={() => {setResult(null);setReload(n=>n+1);}}>
                    <RefreshCw size={15}/> Reset inventory
                </button></div>
            {error && <p className="error" role="alert">{error}</p>}
            {loading ? <p role="status">Loading virtual stations…</p> : <form onSubmit={submit}>
                <fieldset disabled={busy || stations.length === 0} className="opt-fields" onChange={() => setResult(null)}>
                    <div className="opt-controls">
                        <label>Forecast horizon<select value={minutes} onChange={e=>setMinutes(Number(e.target.value) as SimulationHorizon)}>
                            {[30,60,120].map(m=><option key={m} value={m}>{m} minutes</option>)}
                        </select></label>
                        <label>Transfer budget<input required type="number" min={0} max={200} step={1} value={Number.isNaN(maxTransfers) ? "" : maxTransfers} onChange={e=>setMaxTransfers(e.currentTarget.valueAsNumber)}/></label>
                        <label>Random seed<input required type="number" min={0} max={4294967295} step={1} value={Number.isNaN(seed) ? "" : seed} onChange={e=>setSeed(e.currentTarget.valueAsNumber)}/></label>
                        <label>Benchmark trials<input required type="number" min={1} max={10} step={1} value={Number.isNaN(trials) ? "" : trials} onChange={e=>setTrials(e.currentTarget.valueAsNumber)}/></label>
                        <label>Disruption (first 15 min)<select value={disruption} onChange={e=>setDisruption(e.target.value as "none" | DisruptionType)}>
                            <option value="none">None</option><option value="demand-surge">Demand ×2</option>
                            <option value="station-outage">Station outage</option><option value="power-outage">Power interruption</option>
                        </select></label>
                        {disruption !== "none" && <label>Affected station<select value={target} onChange={e=>setTarget(e.target.value)}>
                            {stations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                        </select></label>}
                    </div>
                    <h3>Starting inventory</h3>
                    <div className="opt-stations">
                        {stations.map(s=> <div className="opt-station" key={s.id}>
                            <strong>{s.name} <small>{s.id}</small></strong>
                            <label>Charged batteries ({s.charged})<input type="range" min={0} max={s.charged+s.depleted} step={1}
                                aria-label={`${s.name} charged batteries`} value={s.charged} onChange={e=>{
                                    const charged = Number(e.target.value);
                                    updateStation(s.id, {charged,depleted:s.charged+s.depleted-charged});
                                }}/></label>
                            <span>{s.depleted} depleted · {s.charged+s.depleted}/{s.capacity} inventory</span>
                            <label className="opt-checkbox"><input type="checkbox" checked={s.online} onChange={e=>updateStation(s.id,{online:e.target.checked})}/> Station online</label>
                        </div>)}
                    </div>
                    <button className="primary" type="submit"><FlaskConical size={17}/>{busy ? "Running paired simulations…" : "Run optimization benchmark"}</button>
                </fieldset>
            </form>}
            {busy && <p role="status" className="opt-note">Retrieving a common ML forecast and running paired seeded trials…</p>}
        </section>
        {result && <Result result={result}/>}
    </div>;
}
