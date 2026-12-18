import unittest
import numpy as np
import pandas as pd

from features import create_features, TARGET
from forecasting import HistoricalAverage, MODEL_FEATURES, candidates
from train import chronological_splits, prepare_data, fit_model, evaluate


class ForecastingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        times = pd.date_range("2026-01-01", periods=30*96, freq="15min")
        cls.data = prepare_data(pd.DataFrame({
            "station_id": "S01", "timestamp": times,
            TARGET: 4 + 3 * np.sin(2*np.pi*times.hour.to_numpy()/24)**2,
        }))

    def test_time_split_has_no_leakage(self):
        folds, development, holdout = chronological_splits(self.data)
        self.assertEqual(len(folds), 2)
        self.assertEqual(holdout.timestamp.dt.normalize().nunique(), 6)
        self.assertLess(development.timestamp.max(), holdout.timestamp.min())
        for fit, validation in folds:
            self.assertLess(fit.timestamp.max(), validation.timestamp.min())
            self.assertLess(validation.timestamp.max(), holdout.timestamp.min())

    def test_baseline_uses_only_fit_data_and_fallback(self):
        data = pd.DataFrame({"station_id": ["S01", "S01"],
                             "slot": [0, 0], "weekend": [0, 0]})
        model = HistoricalAverage().fit(data, [2, 4])
        query = data.copy()
        query.loc[1, "station_id"] = "S99"
        np.testing.assert_allclose(model.predict(query), [3, 3])

    def test_features_periodic_and_target_independent(self):
        df = pd.DataFrame({"station_id": ["S01", "S01"],
                          "timestamp": ["2026-01-01 00:00", "2026-01-02 00:00"]})
        result = create_features(df)
        self.assertTrue(set(MODEL_FEATURES).issubset(result.columns))
        self.assertNotIn(TARGET, result.columns)
        self.assertAlmostEqual(result.sin_1.iloc[0], result.sin_1.iloc[1])
        self.assertAlmostEqual(result.cos_1.iloc[0], result.cos_1.iloc[1])

    def test_poisson_predicts_finite_nonnegative_counts(self):
        folds, _, _ = chronological_splits(self.data)
        fit, validation = folds[0]
        model = fit_model(candidates()["Periodic Poisson (alpha 0.001)"], fit)
        prediction = model.predict(validation[MODEL_FEATURES])
        self.assertTrue(np.isfinite(prediction).all())
        self.assertTrue((prediction >= 0).all())
        self.assertTrue(np.isfinite(evaluate(model, validation)["mae"]))

    def test_invalid_data_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            prepare_data(pd.concat([self.data.iloc[:1], self.data.iloc[:1]]))
        invalid = self.data.iloc[:1].copy()
        invalid[TARGET] = -1
        with self.assertRaisesRegex(ValueError, "nonnegative"):
            prepare_data(invalid)


if __name__ == "__main__":
    unittest.main()
