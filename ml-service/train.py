from pathlib import Path

import pandas as pd
import joblib

from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder
from sklearn.ensemble import RandomForestRegressor
from sklearn.pipeline import Pipeline

from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score
)

from features import (
    create_features,
    FEATURES,
    TARGET
)


# ==========================================
# 1. Configure paths
# ==========================================

BASE_DIR = Path(__file__).resolve().parent

DATA_PATH = BASE_DIR / "data" / "demand_history.csv"

MODEL_DIR = BASE_DIR / "models"

MODEL_DIR.mkdir(exist_ok=True)

MODEL_PATH = MODEL_DIR / "demand_model.joblib"


def train():

    print("=" * 50)
    print("SWAPNEXUS AI - MODEL TRAINING")
    print("=" * 50)

    # ======================================
    # 2. Load and prepare dataset
    # ======================================

    print("\nLoading dataset...")

    df = pd.read_csv(DATA_PATH)

    df = create_features(df)

    df = df.sort_values("timestamp")

    print("Total records:", len(df))

    # ======================================
    # 3. Chronological train-test split
    # ======================================

    cutoff = df["timestamp"].min() + pd.Timedelta(
        days=72
    )

    train_data = df[df["timestamp"] < cutoff]

    test_data = df[df["timestamp"] >= cutoff]

    X_train = train_data[FEATURES]
    y_train = train_data[TARGET]

    X_test = test_data[FEATURES]
    y_test = test_data[TARGET]

    print("\nTraining records:", len(X_train))
    print("Testing records:", len(X_test))
    print("Testing begins:", cutoff)

    # ======================================
    # 4. Data preprocessing
    # ======================================

    preprocessor = ColumnTransformer([
        (
            "station_encoder",
            OneHotEncoder(
                handle_unknown="ignore"
            ),
            ["station_id"]
        ),
        (
            "numeric_features",
            "passthrough",
            [
                "slot",
                "day_of_week",
                "weekend"
            ]
        )
    ])

    # ======================================
    # 5. Build Random Forest model
    # ======================================

    regressor = RandomForestRegressor(
        n_estimators=100,
        max_depth=12,
        min_samples_leaf=5,
        random_state=42,
        n_jobs=-1
    )

    model = Pipeline([
        ("preprocessor", preprocessor),
        ("regressor", regressor)
    ])

    # ======================================
    # 6. Train model
    # ======================================

    print("\nTraining Random Forest model...")

    model.fit(X_train, y_train)

    print("Training completed!")

    # ======================================
    # 7. Generate predictions
    # ======================================

    predictions = model.predict(X_test)

    # ======================================
    # 8. Evaluate model
    # ======================================

    mae = mean_absolute_error(
        y_test,
        predictions
    )

    rmse = mean_squared_error(
        y_test,
        predictions
    ) ** 0.5

    r2 = r2_score(
        y_test,
        predictions
    )

    # ======================================
    # 9. Historical average baseline
    # ======================================

    historical_average = train_data.groupby(
        ["station_id", "slot", "weekend"]
    )[TARGET].mean()

    baseline_predictions = test_data.join(
        historical_average.rename("baseline"),
        on=["station_id", "slot", "weekend"]
    )["baseline"].fillna(y_train.mean())

    baseline_mae = mean_absolute_error(
        y_test,
        baseline_predictions
    )

    # ======================================
    # 10. Print performance metrics
    # ======================================

    metrics = {
        "mae": float(mae),
        "rmse": float(rmse),
        "r2": float(r2),
        "baseline_mae": float(baseline_mae)
    }

    print("\n" + "=" * 50)
    print("MODEL PERFORMANCE")
    print("=" * 50)

    print(f"MAE: {mae:.4f}")
    print(f"RMSE: {rmse:.4f}")
    print(f"R2 Score: {r2:.4f}")
    print(f"Baseline MAE: {baseline_mae:.4f}")

    if mae < baseline_mae:
        print("Random Forest outperformed the baseline.")
    else:
        print("Historical average performed equally well or better.")

    # ======================================
    # 11. Save trained model
    # ======================================

    artifact = {
        "model": model,
        "metrics": metrics,
        "features": FEATURES,
        "model_name": "Random Forest",
        "data_source": "synthetic",
        "station_ids": sorted(
            df["station_id"].unique().tolist()
        )
    }

    joblib.dump(
        artifact,
        MODEL_PATH
    )

    print("\nModel saved successfully!")
    print("Model location:", MODEL_PATH)

    # ======================================
    # 12. Display sample predictions
    # ======================================

    results = test_data[
        ["station_id", "timestamp", TARGET]
    ].copy()

    results["predicted_demand"] = predictions.round(2)

    print("\nSample predictions:")
    print(results.head(10).to_string(index=False))

    print("\nSWAPNEXUS AI TRAINING COMPLETED!")


if __name__ == "__main__":
    train()