from pathlib import Path

import numpy as np
import pandas as pd


# 1. Configure project paths

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

DATA_DIR.mkdir(exist_ok=True)


# 2. Configure dataset parameters

NUM_STATIONS = 10
NUM_DAYS = 90
INTERVAL_MINUTES = 15
RANDOM_SEED = 42

rng = np.random.default_rng(RANDOM_SEED)


# 3. Create station IDs

station_ids = [
    f"S{i:02d}"
    for i in range(1, NUM_STATIONS + 1)
]


# 4. Generate timestamps

timestamps = pd.date_range(
    start="2026-09-01",
    periods=NUM_DAYS * 96,
    freq="15min"
)


# 5. Generate historical demand

records = []

for index, station_id in enumerate(station_ids):

    station_factor = 0.8 + index * 0.12

    for timestamp in timestamps:

        hour = timestamp.hour + timestamp.minute / 60

        weekend = timestamp.dayofweek >= 5

        morning_rush = 8 * np.exp(
            -((hour - 9) ** 2) / 6
        )

        evening_rush = 12 * np.exp(
            -((hour - 18) ** 2) / 8
        )

        expected_demand = (
            2 + morning_rush + evening_rush
        ) * station_factor

        if weekend:
            expected_demand *= 0.75

        demand = int(
            rng.poisson(expected_demand)
        )

        records.append({
            "station_id": station_id,
            "timestamp": timestamp,
            "requested_swaps": demand
        })


# 6. Convert records into a DataFrame

df = pd.DataFrame(records)

df = df.sort_values([
    "timestamp",
    "station_id"
])


# 7. Export CSV dataset

output = DATA_DIR / "demand_history.csv"

df.to_csv(output, index=False)


# 8. Display results

print("=" * 50)
print("SWAPNEXUS AI - DATA GENERATOR")
print("=" * 50)

print("Stations:", NUM_STATIONS)
print("Historical days:", NUM_DAYS)
print("Total records:", len(df))

print("\nDataset preview:")
print(df.head(10))

print("\nDataset saved to:")
print(output)

print("\nDataset generated successfully!")