from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo

import joblib
import pandas as pd
import numpy as np

from fastapi import FastAPI, HTTPException, Query

from features import create_features, FEATURES


# ==========================================
# 1. Configure model location
# ==========================================

BASE_DIR = Path(__file__).resolve().parent

MODEL_PATH = (
    BASE_DIR / "models" / "demand_model.joblib"
)


# ==========================================
# 2. Load trained machine learning model
# ==========================================

if not MODEL_PATH.exists():
    raise RuntimeError(
        "Model not found. Run python train.py first."
    )

artifact = joblib.load(MODEL_PATH)

model = artifact["model"]

metrics = artifact["metrics"]

station_ids = artifact["station_ids"]

model_name = artifact["model_name"]
model_features = artifact.get("features", FEATURES)


# ==========================================
# 3. Initialize FastAPI
# ==========================================

app = FastAPI(
    title="SwapNexus AI - ML Service",
    description="EV Battery Demand Forecasting API",
    version="1.0.0"
)


# ==========================================
# 4. Home endpoint
# ==========================================

@app.get("/")
def home():

    return {
        "project": "SwapNexus AI",
        "service": "Machine Learning API",
        "version": "1.0.0",
        "model": model_name,
        "status": "running",
        "data_source": "synthetic"
    }


# ==========================================
# 5. Health endpoint
# ==========================================

@app.get("/health")
def health():

    return {
        "status": "healthy",
        "model_loaded": True,
        "model": model_name,
        "total_stations": len(station_ids)
    }


# ==========================================
# 6. Model performance endpoint
# ==========================================

@app.get("/metrics")
def get_metrics():

    return {
        "model": model_name,
        "data_source": "synthetic",
        "metrics": metrics,
        "evaluation": artifact.get("evaluation"),
        "outperforms_baseline": (
            metrics["mae"] < metrics["baseline_mae"]
        )
    }


# ==========================================
# 7. Available stations endpoint
# ==========================================

@app.get("/stations")
def get_stations():

    return {
        "total_stations": len(station_ids),
        "stations": station_ids
    }


# ==========================================
# 8. Machine learning prediction endpoint
# ==========================================

@app.get("/predict")
def predict(
    station_id: str = "S01",
    minutes: int = Query(default=60)
):

    # Validate station

    station_id = station_id.strip().upper()

    if station_id not in station_ids:
        raise HTTPException(
            status_code=404,
            detail="Invalid station ID"
        )

    # Validate forecast duration

    if minutes not in [30, 60, 120]:
        raise HTTPException(
            status_code=400,
            detail="Use 30, 60 or 120 minutes"
        )

    # Generate future timestamps

    now = pd.Timestamp(
        datetime.now(
            ZoneInfo("Asia/Kolkata")
        )
    )

    start = now.floor("15min") + pd.Timedelta(
        minutes=15
    )

    timestamps = pd.date_range(
        start=start,
        periods=minutes // 15,
        freq="15min"
    )

    # Create prediction input

    df = pd.DataFrame({
        "station_id": station_id,
        "timestamp": timestamps
    })

    # Apply existing feature engineering

    df = create_features(df)

    X = df[model_features]

    # Run trained model

    predictions = model.predict(X)

    predictions = np.maximum(
        0,
        predictions
    )

    # Build forecast response

    forecast = []

    for timestamp, demand in zip(
        timestamps,
        predictions
    ):

        forecast.append({
            "interval_start": timestamp.isoformat(),
            "time": timestamp.strftime("%H:%M"),
            "predicted_demand": round(
                float(demand), 2
            )
        })

    return {
        "station_id": station_id,
        "model": model_name,
        "data_source": "synthetic",
        "timezone": "Asia/Kolkata",
        "forecast_start": start.isoformat(),
        "horizon_minutes": minutes,
        "interval_minutes": 15,
        "total_predicted_demand": round(
            float(predictions.sum()), 2
        ),
        "points": forecast
    }
