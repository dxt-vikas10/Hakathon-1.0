"""Reproducible model selection with expanding chronological validation."""
import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from features import create_features, TARGET
from forecasting import MODEL_FEATURES, HistoricalAverage, candidates, forest

BASE_DIR = Path(__file__).resolve().parent
DATA_PATH = BASE_DIR / "data" / "demand_history.csv"
MODEL_PATH = BASE_DIR / "models" / "demand_model.joblib"


def prepare_data(data):
    required = {"station_id", "timestamp", TARGET}
    if not required.issubset(data.columns):
        raise ValueError("Dataset requires station_id, timestamp and requested_swaps")
    if data[list(required)].isna().any().any():
        raise ValueError("Missing station, timestamp or demand")
    data = create_features(data)
    target = pd.to_numeric(data[TARGET], errors="raise")
    if not np.isfinite(target).all() or (target < 0).any():
        raise ValueError("Demand must be finite and nonnegative")
    data[TARGET] = target
    if data.duplicated(["station_id", "timestamp"]).any():
        raise ValueError("Duplicate station/timestamp rows")
    return data.sort_values(["timestamp", "station_id"]).reset_index(drop=True)


def chronological_splits(data):
    """Whole-day 60/70/80% boundaries; final 20% never used for selection."""
    days = pd.DatetimeIndex(data["timestamp"].dt.normalize().unique()).sort_values()
    if len(days) < 20:
        raise ValueError("Need at least 20 distinct days")
    first, middle, final = (days[len(days) * percent // 100] for percent in (60, 70, 80))
    windows = [(first, middle), (middle, final)]
    folds = [(data[data["timestamp"] < start], data[
        (data["timestamp"] >= start) & (data["timestamp"] < end)
    ]) for start, end in windows]
    development = data[data["timestamp"] < final]
    holdout = data[data["timestamp"] >= final]
    return folds, development, holdout


def scores(y, prediction):
    return {
        "mae": float(mean_absolute_error(y, prediction)),
        "rmse": float(mean_squared_error(y, prediction) ** .5),
        "r2": float(r2_score(y, prediction)),
    }


def fit_model(factory, data):
    return factory().fit(data[MODEL_FEATURES], data[TARGET])


def evaluate(model, data):
    prediction = np.maximum(0, model.predict(data[MODEL_FEATURES]))
    return scores(data[TARGET], prediction)


def train(data_path=DATA_PATH, model_path=MODEL_PATH):
    data = prepare_data(pd.read_csv(data_path))
    folds, development, holdout = chronological_splits(data)
    factories = candidates()
    results = []
    for name, factory in factories.items():
        fold_scores = [evaluate(fit_model(factory, fit), validation)["mae"]
                       for fit, validation in folds]
        mean_mae = float(np.mean(fold_scores))
        results.append({"model": name, "validation_mae": mean_mae,
                        "fold_mae": fold_scores})
        print(f"{name:40} validation MAE {mean_mae:.4f}", flush=True)

    # Pick by validation only, never the test set; ties prefer earlier candidates.
    winner = min(results, key=lambda item: item["validation_mae"])["model"]
    model = fit_model(factories[winner], development)
    metrics = evaluate(model, holdout)
    baseline = evaluate(fit_model(HistoricalAverage, development), holdout)
    original = evaluate(fit_model(lambda: forest(12, 5), development), holdout)
    metrics["baseline_mae"] = baseline["mae"]
    evaluation = {
        "selection_metric": "mean expanding-window validation MAE",
        "selection": winner,
        "validation_candidates": sorted(results, key=lambda item: item["validation_mae"]),
        "folds": [{"train_end": str(fit.timestamp.max()),
                   "validation_start": str(validation.timestamp.min()),
                   "validation_end": str(validation.timestamp.max())}
                  for fit, validation in folds],
        "holdout_start": str(holdout.timestamp.min()),
        "holdout_end": str(holdout.timestamp.max()),
        "development_rows": len(development),
        "holdout_rows": len(holdout),
        "historical_average_holdout": baseline,
        "original_random_forest_holdout": original,
        "sklearn_version": sklearn.__version__,
    }
    artifact = {
        "model": model, "metrics": metrics, "features": MODEL_FEATURES,
        "model_name": winner, "data_source": "synthetic",
        "station_ids": sorted(data["station_id"].unique().tolist()),
        "evaluation": evaluation,
    }
    model_path = Path(model_path)
    model_path.parent.mkdir(exist_ok=True, parents=True)
    joblib.dump(artifact, model_path)
    report = {"model": winner, "data_source": "synthetic", "metrics": metrics,
              "evaluation": evaluation}
    model_path.with_name("evaluation.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    print(json.dumps(report, indent=2), flush=True)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=DATA_PATH)
    parser.add_argument("--model", type=Path, default=MODEL_PATH)
    args = parser.parse_args()
    train(args.data, args.model)
