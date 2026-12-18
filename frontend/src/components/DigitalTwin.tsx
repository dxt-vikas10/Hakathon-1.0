import { useEffect, useRef, useState } from "react";

import {
    Activity,
    BatteryCharging,
    Clock,
    FlaskConical,
    Pause,
    Play,
    RotateCcw,
    ShieldCheck
} from "lucide-react";

import {
    getSimulationHealth,
    getSimulationStations,
    getSimulationScenarios,
    runSimulation,
    type VirtualStation,
    type ScenarioDefinition,
    type SimulationHorizon,
    type DisruptionType,
    type Disruption,
    type SimulationResponse,
    type TimelinePoint
} from "../services/simulation";

import "./DigitalTwin.css";


function percent(value: number | null) {
    return value === null
        ? "N/A"
        : `${(value * 100).toFixed(1)}%`;
}

function decimal(value: number | null) {
    return value === null
        ? "N/A"
        : value.toFixed(2);
}

function errorMessage(error: unknown) {
    return error instanceof Error
        ? error.message
        : String(error);
}


// Network timeline chart

function TimelineChart({
    history,
    minute
}: {
    history: TimelinePoint[];
    minute: number;
}) {
    const width = 760;
    const height = 260;

    const left = 45;
    const right = 20;
    const top = 20;
    const bottom = 35;

    const chartWidth = width - left - right;
    const chartHeight = height - top - bottom;

    const max = Math.max(
        4,
        Math.ceil(
            Math.max(
                ...history.map(row => row.arrived)
            ) / 4
        ) * 4
    );

    const x = (index: number) =>
        left + index /
        Math.max(1, history.length - 1) *
        chartWidth;

    const y = (value: number) =>
        top + chartHeight -
        value / max * chartHeight;

    const series = [
        {
            key: "arrived",
            label: "Arrivals",
            color: "#60a5fa"
        },
        {
            key: "served",
            label: "Served",
            color: "#55e9b3"
        },
        {
            key: "expired",
            label: "Expired",
            color: "#ff7891"
        },
        {
            key: "waiting",
            label: "Waiting",
            color: "#f2c16a"
        }
    ] as const;

    return (
        <>
            <div className="dt-chart">
                <svg
                    viewBox={`0 0 ${width} ${height}`}
                    role="img"
                    aria-label="Simulated driver demand and service timeline"
                >
                    {Array.from(
                        { length: 5 },
                        (_, i) => max * i / 4
                    ).map(value => (
                        <g key={value}>
                            <line
                                x1={left}
                                x2={width - right}
                                y1={y(value)}
                                y2={y(value)}
                                stroke="#2a3e4c"
                                strokeDasharray="4 5"
                            />
                            <text
                                x={left - 10}
                                y={y(value) + 4}
                                textAnchor="end"
                                fill="#91a7ba"
                                fontSize="11"
                            >
                                {value}
                            </text>
                        </g>
                    ))}

                    {series.map(item => (
                        <polyline
                            key={item.key}
                            points={history.map(
                                (row, index) =>
                                    `${x(index)},${y(row[item.key])}`
                            ).join(" ")}
                            fill="none"
                            stroke={item.color}
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                        />
                    ))}

                    <line
                        x1={x(minute)}
                        x2={x(minute)}
                        y1={top}
                        y2={height - bottom}
                        stroke="#ffffff"
                        strokeDasharray="4 4"
                        opacity=".6"
                    />

                    {series.map(item => (
                        <circle
                            key={item.key}
                            cx={x(minute)}
                            cy={y(history[minute][item.key])}
                            r="4"
                            fill={item.color}
                        />
                    ))}

                    {Array.from(
                        new Set([
                            0,
                            Math.floor(
                                (history.length - 1) / 4
                            ),
                            Math.floor(
                                (history.length - 1) / 2
                            ),
                            Math.floor(
                                (history.length - 1) * 3 / 4
                            ),
                            history.length - 1
                        ])
                    ).map(index => (
                        <text
                            key={index}
                            x={x(index)}
                            y={height - 10}
                            textAnchor="middle"
                            fill="#91a7ba"
                            fontSize="11"
                        >
                            {history[index].minute}m
                        </text>
                    ))}
                </svg>
            </div>

            <div className="dt-legend">
                {series.map(item => (
                    <span key={item.key}>
                        <i style={{
                            background: item.color
                        }}/>
                        {item.label}
                    </span>
                ))}
            </div>
        </>
    );
}


// Performance indicator

function Metric({
    label,
    value,
    note
}: {
    label: string;
    value: string | number;
    note?: string;
}) {
    return (
        <div className="dt-metric">
            <span>{label}</span>
            <strong>{value}</strong>
            {note && <small>{note}</small>}
        </div>
    );
}


// Main digital twin dashboard

export default function DigitalTwin() {

    const [stations, setStations] =
        useState<VirtualStation[]>([]);

    const [defaults, setDefaults] =
        useState<VirtualStation[]>([]);

    const [scenarios, setScenarios] =
        useState<ScenarioDefinition[]>([]);

    const [minutes, setMinutes] =
        useState<SimulationHorizon>(60);

    const [seed, setSeed] = useState(42);

    const [scenario, setScenario] =
        useState<DisruptionType | "normal">("normal");

    const [stationId, setStationId] =
        useState("S01");

    const [startMinute, setStartMinute] =
        useState(15);

    const [endMinute, setEndMinute] =
        useState(30);

    const [factor, setFactor] = useState(2);

    const [health, setHealth] =
        useState<"checking" | "online" | "offline">(
            "checking"
        );

    const [loading, setLoading] = useState(true);

    const [busy, setBusy] = useState(false);

    const [configError, setConfigError] = useState("");

    const [error, setError] = useState("");

    const [reload, setReload] = useState(0);

    const [result, setResult] =
        useState<SimulationResponse | null>(null);

    const [minute, setMinute] = useState(0);

    const [playing, setPlaying] = useState(false);

    const runController =
        useRef<AbortController | null>(null);


    // Load station and scenario configurations

    useEffect(() => {
        const controller = new AbortController();

        setLoading(true);
        setConfigError("");

        Promise.all([
            getSimulationStations(controller.signal),
            getSimulationScenarios(controller.signal)
        ]).then(([stationData, scenarioData]) => {

            if (controller.signal.aborted) return;

            setStations(stationData.stations);

            setDefaults(
                stationData.stations.map(s => ({
                    ...s
                }))
            );

            setScenarios(scenarioData.scenarios);

            setStationId(
                stationData.stations[0]?.id || "S01"
            );

        }).catch(error => {

            if (!controller.signal.aborted) {
                setConfigError(errorMessage(error));
            }

        }).finally(() => {

            if (!controller.signal.aborted) {
                setLoading(false);
            }

        });

        return () => controller.abort();

    }, [reload]);


    // Periodically check ML service readiness

    useEffect(() => {
        const controller = new AbortController();

        let checking = false;

        async function check() {
            if (checking) return;

            checking = true;

            try {
                const status =
                    await getSimulationHealth(
                        controller.signal
                    );

                if (!controller.signal.aborted) {
                    setHealth(
                        status.mlServiceReady &&
                        status.engineReady
                            ? "online"
                            : "offline"
                    );
                }
            } catch {

                if (!controller.signal.aborted) {
                    setHealth("offline");
                }

            } finally {
                checking = false;
            }
        }

        void check();

        const timer = window.setInterval(
            check,
            15000
        );

        return () => {
            controller.abort();
            window.clearInterval(timer);
        };

    }, []);


    // Cancel simulation requests when leaving page

    useEffect(() => {
        return () => {
            runController.current?.abort();
        };
    }, []);


    // Simulation timeline playback

    useEffect(() => {

        if (!playing || !result) return;

        const last =
            result.simulation.history.length - 1;

        const timer = window.setInterval(() => {
            setMinute(previous =>
                Math.min(previous + 1, last)
            );
        }, 250);

        return () =>
            window.clearInterval(timer);

    }, [playing, result]);


    useEffect(() => {

        if (
            result &&
            minute >= result.simulation.history.length - 1
        ) {
            setPlaying(false);
        }

    }, [minute, result]);


    function updateInventory(
        id: string,
        field: "charged" | "depleted",
        value: number
    ) {
        setStations(previous =>
            previous.map(station =>
                station.id === id
                    ? { ...station, [field]: value }
                    : station
            )
        );
    }


    async function executeSimulation() {

        if (busy || stations.length === 0) return;

        setError("");

        if (
            !Number.isSafeInteger(seed) ||
            seed < 0 ||
            seed > 4294967295
        ) {
            setError(
                "Enter a valid unsigned 32-bit seed."
            );
            return;
        }

        if (stations.some(station =>
            !Number.isInteger(station.charged) ||
            !Number.isInteger(station.depleted) ||
            station.charged < 0 ||
            station.depleted < 0 ||
            station.charged + station.depleted >
                station.capacity
        )) {
            setError(
                "Battery inventory must fit station capacity."
            );
            return;
        }

        const disruptions: Disruption[] = [];

        if (scenario !== "normal") {

            if (
                !Number.isInteger(startMinute) ||
                !Number.isInteger(endMinute) ||
                startMinute < 0 ||
                endMinute <= startMinute ||
                endMinute > minutes
            ) {
                setError("Invalid disruption time range.");
                return;
            }

            if (
                scenario === "demand-surge" &&
                (
                    startMinute % 15 !== 0 ||
                    endMinute % 15 !== 0 ||
                    !Number.isFinite(factor) ||
                    factor < 1 ||
                    factor > 5
                )
            ) {
                setError(
                    "Demand surges require 15-minute intervals " +
                    "and a factor between 1 and 5."
                );
                return;
            }

            disruptions.push({
                type: scenario,
                stationId,
                startMinute,
                endMinute,
                ...(scenario === "demand-surge"
                    ? { factor }
                    : {})
            });
        }

        const controller = new AbortController();

        runController.current = controller;

        setBusy(true);
        setPlaying(false);
        setResult(null);

        try {
            const response = await runSimulation(
                {
                    minutes,
                    seed,
                    stations: stations.map(station => ({
                        id: station.id,
                        charged: station.charged,
                        depleted: station.depleted
                    })),
                    disruptions
                },
                controller.signal
            );

            if (!controller.signal.aborted) {
                setResult(response);

                setMinute(
                    response.simulation.history.length - 1
                );
            }

        } catch (error) {

            if (!controller.signal.aborted) {
                setError(errorMessage(error));
            }

        } finally {

            if (!controller.signal.aborted) {
                setBusy(false);
            }

        }
    }


    const metrics = result?.advancedMetrics;

    const snapshot =
        result?.simulation.history[minute];

    const lastMinute = result
        ? result.simulation.history.length - 1
        : 0;


    return (
        <div className="digital-twin">

            <div className="dt-hero">
                <div>
                    <div className="dt-eyebrow">
                        PREDICTIVE NETWORK INTELLIGENCE
                    </div>

                    <h2>Digital Twin Control Center</h2>

                    <p>
                        Explore future battery demand,
                        inventory constraints and simulated
                        disruptions using ML forecasts.
                    </p>
                </div>

                <span className={`dt-health ${health}`}>
                    <i/>
                    {health === "online"
                        ? "ML service online"
                        : health === "checking"
                            ? "Checking service"
                            : "ML service unavailable"}
                </span>
            </div>


            <section className="dt-panel">

                <h3>
                    <FlaskConical size={19}/>
                    Simulation configuration
                </h3>

                <p className="dt-muted">
                    Independent virtual network.
                    No live inventory changes.
                </p>

                {loading && <p>Loading configuration...</p>}

                {configError && (
                    <div className="dt-error">
                        {configError}
                        <button
                            className="secondary"
                            onClick={() =>
                                setReload(value => value + 1)
                            }
                        >
                            Retry
                        </button>
                    </div>
                )}

                <fieldset
                    disabled={busy || loading || !!configError}
                >

                    <div className="dt-controls">

                        <label>
                            Forecast horizon
                            <select
                                value={minutes}
                                onChange={event => {
                                    const duration = Number(event.target.value) as SimulationHorizon;

                                    setMinutes(duration);

                                    if (endMinute > duration) {
                                        setStartMinute(0);
                                        setEndMinute(duration);
                                    }
                                }}
                            >
                                <option value={30}>30 minutes</option>
                                <option value={60}>60 minutes</option>
                                <option value={120}>120 minutes</option>
                            </select>
                        </label>

                        <label>
                            Random seed
                            <input
                                type="number"
                                min={0}
                                max={4294967295}
                                value={seed}
                                onChange={event =>
                                    setSeed(Number(event.target.value))
                                }
                            />
                        </label>

                        <label>
                            Scenario
                            <select
                                value={scenario}
                                onChange={event =>
                                    setScenario(
                                        event.target.value as
                                            DisruptionType | "normal"
                                    )
                                }
                            >
                                <option value="normal">
                                    Normal operations
                                </option>

                                {scenarios.map(item => (
                                    <option
                                        key={item.type}
                                        value={item.type}
                                    >
                                        {item.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        {scenario !== "normal" && (
                            <>
                                <label>
                                    Affected station
                                    <select
                                        value={stationId}
                                        onChange={event =>
                                            setStationId(event.target.value)
                                        }
                                    >
                                        {stations.map(station => (
                                            <option
                                                key={station.id}
                                                value={station.id}
                                            >
                                                {station.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                <label>
                                    Start minute
                                    <input
                                        type="number"
                                        min={0}
                                        max={minutes - 1}
                                        step={scenario === "demand-surge"
                                            ? 15 : 1}
                                        value={startMinute}
                                        onChange={event =>
                                            setStartMinute(
                                                Number(event.target.value)
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    End minute
                                    <input
                                        type="number"
                                        min={1}
                                        max={minutes}
                                        step={scenario === "demand-surge"
                                            ? 15 : 1}
                                        value={endMinute}
                                        onChange={event =>
                                            setEndMinute(
                                                Number(event.target.value)
                                            )
                                        }
                                    />
                                </label>

                                {scenario === "demand-surge" && (
                                    <label>
                                        Demand multiplier
                                        <input
                                            type="number"
                                            min={1}
                                            max={5}
                                            step={0.5}
                                            value={factor}
                                            onChange={event =>
                                                setFactor(
                                                    Number(event.target.value)
                                                )
                                            }
                                        />
                                    </label>
                                )}
                            </>
                        )}

                    </div>

                    <h4>Initial virtual battery inventory</h4>

                    <div className="dt-station-grid">

                        {stations.map(station => (
                            <div
                                className="dt-station"
                                key={station.id}
                            >
                                <h4>{station.name}</h4>

                                <p className="dt-muted">
                                    {station.id} · Capacity: {station.capacity}
                                </p>

                                <div className="dt-controls">
                                    <label>
                                        Charged
                                        <input
                                            type="number"
                                            min={0}
                                            max={station.capacity}
                                            value={station.charged}
                                            onChange={event =>
                                                updateInventory(
                                                    station.id,
                                                    "charged",
                                                    Number(event.target.value)
                                                )
                                            }
                                        />
                                    </label>

                                    <label>
                                        Depleted
                                        <input
                                            type="number"
                                            min={0}
                                            max={station.capacity}
                                            value={station.depleted}
                                            onChange={event =>
                                                updateInventory(
                                                    station.id,
                                                    "depleted",
                                                    Number(event.target.value)
                                                )
                                            }
                                        />
                                    </label>
                                </div>
                            </div>
                        ))}

                    </div>

                    <div className="dt-actions">

                        <button
                            className="primary"
                            disabled={busy || stations.length === 0}
                            onClick={() => void executeSimulation()}
                        >
                            <Play size={17}/>
                            {busy
                                ? "Running simulation..."
                                : "Run AI simulation"}
                        </button>

                        <button
                            className="secondary"
                            onClick={() =>
                                setStations(
                                    defaults.map(station => ({
                                        ...station
                                    }))
                                )
                            }
                        >
                            <RotateCcw size={16}/>
                            Reset inventory
                        </button>

                    </div>

                </fieldset>

                {error && (
                    <p role="alert" className="dt-error">
                        {error}
                    </p>
                )}

            </section>


            {!result && !busy && (
                <section className="dt-panel dt-empty">
                    <Activity size={42}/>
                    <h3>Ready for simulation</h3>
                    <p>
                        Configure the virtual network and run
                        a simulation to view AI-driven results.
                    </p>
                </section>
            )}


            {result && metrics && snapshot && (
                <>

                    <section className="dt-panel">

                        <h3>Final simulation performance</h3>

                        <p className="dt-muted">
                            Forecast: {result.forecastStart}
                            {" · "}
                            {result.horizonMinutes} minutes
                            {" · "}
                            Seed: {result.seed}
                        </p>

                        <div className="dt-metrics">

                            <Metric
                                label="Arrival fulfillment"
                                value={percent(metrics.fulfillmentRate)}
                            />

                            <Metric
                                label="Successful swaps"
                                value={metrics.served}
                            />

                            <Metric
                                label="Driver arrivals"
                                value={metrics.arrived}
                            />

                            <Metric
                                label="Waiting drivers"
                                value={metrics.waiting}
                                note="At simulation end"
                            />

                            <Metric
                                label="Expired requests"
                                value={metrics.expired}
                            />

                            <Metric
                                label="Station uptime"
                                value={percent(metrics.stationUptime)}
                            />

                            <Metric
                                label="Average served-driver wait"
                                value={
                                    metrics.averageWaitMinutes === null
                                        ? "N/A"
                                        : `${decimal(metrics.averageWaitMinutes)} min`
                                }
                            />

                            <Metric
                                label="Charging slot occupancy"
                                value={percent(metrics.chargingUtilization)}
                            />

                            <Metric
                                label="Service availability"
                                value={percent(metrics.stationServiceAvailability)}
                            />

                            <Metric
                                label="Stockout station-minutes"
                                value={metrics.stockoutStationMinutes}
                            />

                            <Metric
                                label="Average battery availability"
                                value={percent(metrics.averageBatteryAvailability)}
                            />

                            <Metric
                                label="Peak queue length"
                                value={metrics.peakQueueLength}
                            />

                        </div>

                    </section>


                    <section className="dt-panel">

                        <h3>ML demand forecasts</h3>

                        <p className="dt-muted">
                            Selected demand model predictions trained
                            on synthetic historical demand.
                        </p>

                        <div className="dt-station-grid">

                            {result.forecasts.map(forecast => (
                                <div
                                    className="dt-station"
                                    key={forecast.station_id}
                                >

                                    <h4>{forecast.station_id}</h4>

                                    <strong className="dt-big-number">
                                        {forecast.total_predicted_demand
                                            .toFixed(2)}
                                    </strong>

                                    <p className="dt-muted">
                                        Base predicted swaps
                                    </p>

                                    {forecast.points.map(point => (
                                        <div
                                            className="dt-detail"
                                            key={point.interval_start}
                                        >
                                            <span>{point.time}</span>
                                            <strong>
                                                {point.predicted_demand
                                                    .toFixed(2)}
                                            </strong>
                                        </div>
                                    ))}

                                </div>
                            ))}

                        </div>

                    </section>


                    <section className="dt-panel">

                        <h3>
                            <Clock size={19}/>
                            Simulation timeline
                        </h3>

                        <p className="dt-muted">
                            Replay recorded network states.
                        </p>

                        <TimelineChart
                            history={result.simulation.history}
                            minute={minute}
                        />

                        <div className="dt-playback">

                            <button
                                className="secondary"
                                onClick={() => {
                                    if (playing) {
                                        setPlaying(false);
                                    } else {
                                        if (minute === lastMinute) {
                                            setMinute(0);
                                        }
                                        setPlaying(true);
                                    }
                                }}
                            >
                                {playing
                                    ? <Pause size={17}/>
                                    : <Play size={17}/>}
                                {playing ? "Pause" : "Play"}
                            </button>

                            <input
                                aria-label="Simulation minute"
                                type="range"
                                min={0}
                                max={lastMinute}
                                value={minute}
                                onChange={event => {
                                    setPlaying(false);
                                    setMinute(
                                        Number(event.target.value)
                                    );
                                }}
                            />

                            <strong>
                                {minute} / {lastMinute} min
                            </strong>

                        </div>

                        <div className="dt-metrics">

                            <Metric
                                label="Arrived"
                                value={snapshot.arrived}
                            />

                            <Metric
                                label="Served"
                                value={snapshot.served}
                            />

                            <Metric
                                label="Waiting"
                                value={snapshot.waiting}
                            />

                            <Metric
                                label="Charged batteries"
                                value={snapshot.charged}
                            />

                        </div>

                    </section>


                    <section className="dt-panel">

                        <h3>
                            <BatteryCharging size={19}/>
                            Final virtual station states
                        </h3>

                        <div className="dt-station-grid">

                            {result.simulation.stations.map(station => {

                                const inventory = station.inventory;

                                const totalArrivals =
                                    station.completedSwaps +
                                    station.unservedSwaps +
                                    station.queueState.waiting;

                                return (
                                    <div
                                        key={station.id}
                                        className="dt-station"
                                    >

                                        <div className="dt-station-heading">

                                            <div>
                                                <h4>{station.name}</h4>
                                                <small>{station.id}</small>
                                            </div>

                                            <span className={
                                                station.online &&
                                                inventory.charged > 0
                                                    ? "dt-good"
                                                    : "dt-warning"
                                            }>
                                                {!station.online
                                                    ? "Offline"
                                                    : inventory.charged === 0
                                                        ? "Stockout"
                                                        : "Available"}
                                            </span>

                                        </div>

                                        <div className="dt-inventory-bar">

                                            <i style={{
                                                width: `${
                                                    inventory.charged /
                                                    inventory.capacity * 100
                                                }%`,
                                                background: "#55e9b3"
                                            }}/>

                                            <i style={{
                                                width: `${
                                                    inventory.depleted /
                                                    inventory.capacity * 100
                                                }%`,
                                                background: "#f2c16a"
                                            }}/>

                                            <i style={{
                                                width: `${
                                                    inventory.charging /
                                                    inventory.capacity * 100
                                                }%`,
                                                background: "#60a5fa"
                                            }}/>

                                        </div>

                                        <p className="dt-muted">
                                            {inventory.charged} charged
                                            {" · "}
                                            {inventory.depleted} depleted
                                            {" · "}
                                            {inventory.charging} charging
                                        </p>

                                        <div className="dt-detail">
                                            <span>Successful swaps</span>
                                            <strong>
                                                {station.completedSwaps}
                                            </strong>
                                        </div>

                                        <div className="dt-detail">
                                            <span>Waiting drivers</span>
                                            <strong>
                                                {station.queueState.waiting}
                                            </strong>
                                        </div>

                                        <div className="dt-detail">
                                            <span>Expired requests</span>
                                            <strong>
                                                {station.unservedSwaps}
                                            </strong>
                                        </div>

                                        <div className="dt-detail">
                                            <span>Arrival fulfillment</span>
                                            <strong>
                                                {percent(
                                                    totalArrivals
                                                        ? station.completedSwaps /
                                                            totalArrivals
                                                        : null
                                                )}
                                            </strong>
                                        </div>

                                    </div>
                                );

                            })}

                        </div>

                    </section>


                    <div className={
                        `dt-integrity ${
                            metrics.conservationPassed
                                ? "dt-good"
                                : "dt-warning"
                        }`
                    }>

                        <ShieldCheck size={22}/>

                        <div>
                            <strong>
                                {metrics.conservationPassed
                                    ? "Conservation checks passed"
                                    : "Conservation check failed"}
                            </strong>

                            <p>
                                {metrics.totalInventory} virtual batteries
                                {" · "}
                                {metrics.arrived} arrived driver requests
                            </p>
                        </div>

                    </div>

                </>
            )}

        </div>
    );
}