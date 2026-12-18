"""Leakage-free candidate models for quarter-hour station demand."""
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import PoissonRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from features import FEATURES

GROUPS = ["station_id", "slot", "weekend"]
PERIODIC = [f"{wave}_{k}" for k in range(1, 7) for wave in ("sin", "cos")]


class HistoricalAverage:
    """Mean station/slot/weekend demand learned from training rows only."""

    def fit(self, X, y):
        data = X[GROUPS].copy()
        data["target"] = np.asarray(y)
        self.means = data.groupby(GROUPS)["target"].mean()
        self.global_mean = float(np.mean(y))
        return self

    def predict(self, X):
        return X[GROUPS].join(
            self.means.rename("prediction"), on=GROUPS
        )["prediction"].fillna(self.global_mean).to_numpy()


def forest(depth, leaf):
    return Pipeline([
        ("preprocessor", ColumnTransformer([
            ("station", OneHotEncoder(handle_unknown="ignore"), ["station_id"]),
            ("numeric", "passthrough", ["slot", "day_of_week", "weekend"]),
        ])),
        ("regressor", RandomForestRegressor(
            n_estimators=100, max_depth=depth, min_samples_leaf=leaf,
            random_state=42, n_jobs=2,
        )),
    ])


def poisson(alpha):
    # Periodic Fourier features smooth neighboring time slots across midnight.
    # The log link models nonnegative counts and multiplicative station/weekend effects.
    return Pipeline([
        ("preprocessor", ColumnTransformer([
            ("station", OneHotEncoder(handle_unknown="ignore"), ["station_id"]),
            ("numeric", "passthrough", ["weekend", *PERIODIC]),
        ])),
        ("regressor", PoissonRegressor(alpha=alpha, max_iter=1000, tol=1e-7)),
    ])


MODEL_FEATURES = [*FEATURES, *PERIODIC]


def candidates():
    return {
        "Historical average": HistoricalAverage,
        "Random Forest (original)": lambda: forest(12, 5),
        "Random Forest (depth 10, leaf 20)": lambda: forest(10, 20),
        "Random Forest (depth 16, leaf 30)": lambda: forest(16, 30),
        "Periodic Poisson (alpha 0.0001)": lambda: poisson(0.0001),
        "Periodic Poisson (alpha 0.001)": lambda: poisson(0.001),
        "Periodic Poisson (alpha 0.01)": lambda: poisson(0.01),
    }
