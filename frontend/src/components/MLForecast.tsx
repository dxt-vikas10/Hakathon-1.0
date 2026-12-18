import { useEffect, useState } from "react";

import {
    BrainCircuit,
    RefreshCw,
    AlertCircle
} from "lucide-react";

import {
    getMLForecast,
    getMLMetrics,
    type ForecastDuration,
    type MLForecastResponse,
    type MLMetricsResponse
} from "../services/ml";


const STATIONS = [
    { id: "S01", name: "Connaught Place" },
    { id: "S02", name: "Karol Bagh" },
    { id: "S03", name: "Dwarka" },
    { id: "S04", name: "Saket" },
    { id: "S05", name: "Laxmi Nagar" },
    { id: "S06", name: "Noida Sector 18" },
    { id: "S07", name: "Rohini" },
    { id: "S08", name: "Shahdara" },
    { id: "S09", name: "AIIMS" },
    { id: "S10", name: "Mayur Vihar" }
];


export default function MLForecast() {

    const [station, setStation] = useState("S01");

    const [duration, setDuration] =
        useState<ForecastDuration>(60);

    const [forecast, setForecast] =
        useState<MLForecastResponse | null>(null);

    const [metrics, setMetrics] =
        useState<MLMetricsResponse | null>(null);

    const [loading, setLoading] = useState(true);

    const [error, setError] = useState("");

    const [refresh, setRefresh] = useState(0);


    // Request actual predictions from Node.js

    useEffect(() => {

        const controller = new AbortController();

        async function loadForecast() {

            setLoading(true);
            setError("");
            setForecast(null);

            try {

                const [prediction, performance] =
                    await Promise.all([

                        getMLForecast(
                            station,
                            duration,
                            controller.signal
                        ),

                        getMLMetrics(controller.signal)

                    ]);

                if (controller.signal.aborted) return;

                setForecast(prediction);
                setMetrics(performance);

            } catch (err) {

                if (controller.signal.aborted) return;

                setError(
                    err instanceof Error
                        ? err.message
                        : "ML service unavailable"
                );

            } finally {

                if (!controller.signal.aborted) {
                    setLoading(false);
                }

            }

        }

        loadForecast();

        return () => controller.abort();

    }, [station, duration, refresh]);


    // Calculate chart scale dynamically

    const maximumDemand = Math.max(
        1,
        ...(forecast?.points.map(
            point => point.predicted_demand
        ) ?? [])
    );


    return (

        <section className="panel ml-panel">

            {/* Header */}

            <div className="ml-heading">

                <div className="ml-heading-title">

                    <BrainCircuit size={25} />

                    <div>

                        <h2>AI Demand Intelligence</h2>

                        <p>
                            Machine learning powered
                            battery demand forecasting
                        </p>

                    </div>

                </div>

                <span className={
                    error
                        ? "ml-connection offline"
                        : loading
                            ? "ml-connection pending"
                            : "ml-connection online"
                }>

                    {error
                        ? "ML OFFLINE"
                        : loading
                            ? "CONNECTING"
                            : "ML ONLINE"}

                </span>

            </div>


            {/* Forecast controls */}

            <div className="ml-controls">

                <label>

                    Select station

                    <select
                        value={station}
                        onChange={event =>
                            setStation(event.target.value)
                        }
                    >

                        {STATIONS.map(item => (

                            <option
                                key={item.id}
                                value={item.id}
                            >
                                {item.id} - {item.name}
                            </option>

                        ))}

                    </select>

                </label>


                <label>

                    Forecast duration

                    <div className="segment">

                        {([30, 60, 120] as const).map(
                            minutes => (

                                <button
                                    key={minutes}
                                    className={
                                        duration === minutes
                                            ? "active"
                                            : ""
                                    }
                                    onClick={() =>
                                        setDuration(minutes)
                                    }
                                >
                                    {minutes}m
                                </button>

                            )
                        )}

                    </div>

                </label>


                <button
                    className="primary"
                    disabled={loading}
                    onClick={() =>
                        setRefresh(value => value + 1)
                    }
                >

                    <RefreshCw size={15} />

                    Refresh forecast

                </button>

            </div>


            {/* Loading state */}

            {loading && (

                <div className="ml-message" role="status">

                    Generating AI predictions...

                </div>

            )}


            {/* Error state */}

            {error && (

                <div className="ml-error" role="alert">

                    <AlertCircle size={20} />

                    <div>

                        <strong>ML service unavailable</strong>

                        <p>{error}</p>

                        <p>
                            Check Node.js on port 8000
                            and Python on port 8001.
                        </p>

                    </div>

                </div>

            )}


            {/* Prediction results */}

            {!loading && !error && forecast && metrics && (

                <>

                    <div className="ml-kpis">

                        <div className="ml-stat">

                            <span>Predicted demand</span>

                            <strong>
                                {forecast.total_predicted_demand
                                    .toFixed(2)}
                            </strong>

                            <small>
                                Next {duration} minutes
                            </small>

                        </div>


                        <div className="ml-stat">

                            <span>Mean Absolute Error</span>

                            <strong>
                                {metrics.metrics.mae.toFixed(4)}
                            </strong>

                            <small>Lower is better</small>

                        </div>


                        <div className="ml-stat">

                            <span>R² score</span>

                            <strong>
                                {metrics.metrics.r2.toFixed(4)}
                            </strong>

                            <small>Explained variation</small>

                        </div>


                        <div className="ml-stat">

                            <span>Baseline MAE</span>

                            <strong>
                                {metrics.metrics.baseline_mae
                                    .toFixed(4)}
                            </strong>

                            <small>Historical average</small>

                        </div>

                    </div>


                    {/* Dynamic prediction chart */}

                    <div className="ml-chart">

                        <h3>Predicted Battery Swap Demand</h3>

                        <p className="muted">
                            Expected swap requests per
                            15-minute interval
                        </p>

                        <div className="ml-chart-bars">

                            {forecast.points.map(point => (

                                <div
                                    className="ml-bar-column"
                                    key={point.interval_start}
                                >

                                    <div className="ml-bar-track">

                                        <div
                                            className="ml-bar"
                                            style={{
                                                height: `${
                                                    point.predicted_demand /
                                                    maximumDemand * 100
                                                }%`
                                            }}
                                        >

                                            <span>
                                                {point.predicted_demand
                                                    .toFixed(2)}
                                            </span>

                                        </div>

                                    </div>

                                    <span className="ml-bar-time">
                                        {point.time}
                                    </span>

                                </div>

                            ))}

                        </div>

                    </div>


                    {/* Model comparison */}

                    <div className="ml-model-info">

                        <h3>Model Information</h3>

                        <div className="detail-row">
                            <span>Algorithm</span>
                            <strong>{forecast.model}</strong>
                        </div>

                        <div className="detail-row">
                            <span>Training data</span>
                            <strong>{forecast.data_source}</strong>
                        </div>

                        <div className="detail-row">
                            <span>RMSE</span>
                            <strong>
                                {metrics.metrics.rmse.toFixed(4)}
                            </strong>
                        </div>

                        <div className="detail-row">
                            <span>Forecast intervals</span>
                            <strong>{forecast.points.length}</strong>
                        </div>

                        <div className="detail-row">
                            <span>Forecast start</span>
                            <strong>
                                {new Date(
                                    forecast.forecast_start
                                ).toLocaleString("en-IN", {
                                    timeZone: forecast.timezone
                                })}
                            </strong>
                        </div>

                        <div className="ml-comparison">

                            {metrics.outperforms_baseline
                                ? "The selected model outperforms the historical baseline on the held-out synthetic period."
                                : "The selected model does not outperform the historical baseline on the held-out synthetic period."}

                        </div>

                        {metrics.evaluation && (
                            <div className="ml-validation">
                                <h4>Chronological model evaluation</h4>
                                <p className="muted">
                                    Selected using expanding-window validation; the final
                                    holdout was not used for model selection.
                                </p>
                                <div className="detail-row">
                                    <span>Original Random Forest holdout MAE</span>
                                    <strong>{metrics.evaluation.original_random_forest_holdout.mae.toFixed(4)}</strong>
                                </div>
                                <div className="detail-row">
                                    <span>Held-out records</span>
                                    <strong>{metrics.evaluation.holdout_rows.toLocaleString()}</strong>
                                </div>
                                <h4>Validation MAE by candidate (lower is better)</h4>
                                {metrics.evaluation.validation_candidates.map(candidate => (
                                    <div className="detail-row" key={candidate.model}>
                                        <span>{candidate.model}{candidate.model === metrics.model ? " · selected" : ""}</span>
                                        <strong>{candidate.validation_mae.toFixed(4)}</strong>
                                    </div>
                                ))}
                            </div>
                        )}

                    </div>

                    <p className="muted">
                        Predictions are based on synthetic
                        historical data and are not verified
                        real-world operational forecasts.
                    </p>

                </>

            )}

        </section>

    );

}