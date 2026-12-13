from pathlib import Path

import pandas as pd

from features import (
    create_features,
    FEATURES,
    TARGET
)


BASE_DIR = Path(__file__).resolve().parent

DATA_PATH = (
    BASE_DIR / "data" / "demand_history.csv"
)


# Load dataset

df = pd.read_csv(DATA_PATH)

print("=" * 50)
print("SWAPNEXUS AI - DATA ANALYSIS")
print("=" * 50)


# Basic dataset information

print("\nDataset shape:")
print(df.shape)

print("\nMissing values:")
print(df.isnull().sum())

print("\nDuplicate station-time records:")
print(
    df.duplicated(
        ["station_id", "timestamp"]
    ).sum()
)

print("\nDemand statistics:")
print(df[TARGET].describe())


# Feature engineering

df = create_features(df)

print("\nEngineered features:")
print(df.head(10))


# Station-wise demand

print("\nTotal demand by station:")

print(
    df.groupby("station_id")[TARGET].sum()
)


# Hourly demand

print("\nAverage hourly demand:")

print(
    df.groupby("hour")[TARGET].mean()
)


# Weekday versus weekend demand

print("\nWeekday vs weekend:")

print(
    df.groupby("weekend")[TARGET].mean()
)


# Separate inputs and target

X = df[FEATURES]

y = df[TARGET]

print("\nInput features shape:", X.shape)

print("Target shape:", y.shape)


# Save engineered dataset

output = (
    BASE_DIR / "data" / "processed_demand.csv"
)

df.to_csv(output, index=False)

print("\nProcessed dataset saved to:")
print(output)

print("\nFeature engineering completed!")