"""Artifact-backed API tests; regenerate and train before running."""
import json
import unittest
from fastapi import HTTPException
from main import health, get_metrics, predict, get_stations


class ApiTests(unittest.TestCase):
    def test_health_and_stations(self):
        self.assertTrue(health()["model_loaded"])
        self.assertEqual(get_stations()["total_stations"], 10)

    def test_metrics_and_holdout_metadata(self):
        response = get_metrics()
        self.assertEqual(response["data_source"], "synthetic")
        metrics = response["metrics"]
        self.assertEqual(response["outperforms_baseline"],
                         metrics["mae"] < metrics["baseline_mae"])
        evaluation = response["evaluation"]
        self.assertEqual(response["model"], evaluation["selection"])
        winner = min(evaluation["validation_candidates"],
                     key=lambda item: item["validation_mae"])
        self.assertEqual(winner["model"], response["model"])
        self.assertGreater(evaluation["holdout_rows"], 0)
        json.dumps(response, allow_nan=False)

    def test_all_stations_and_horizons(self):
        for station in get_stations()["stations"]:
            for minutes in (30, 60, 120):
                result = predict(station, minutes)
                self.assertEqual(result["station_id"], station)
                self.assertEqual(len(result["points"]), minutes // 15)
                self.assertTrue(all(p["predicted_demand"] >= 0 for p in result["points"]))
                self.assertAlmostEqual(sum(p["predicted_demand"] for p in result["points"]),
                                       result["total_predicted_demand"], delta=.05)
                json.dumps(result, allow_nan=False)

    def test_invalid_station_and_horizon(self):
        for args, code in [(("S99", 60), 404), (("S01", 15), 400)]:
            with self.assertRaises(HTTPException) as exc:
                predict(*args)
            self.assertEqual(exc.exception.status_code, code)


if __name__ == "__main__":
    unittest.main()
