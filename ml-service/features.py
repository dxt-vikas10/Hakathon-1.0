import pandas as pd
import numpy as np


FEATURES = [
    "station_id",
    "slot",
    "day_of_week",
    "weekend"
]

TARGET = "requested_swaps"


def create_features(df):

    df = df.copy()

    df["timestamp"] = pd.to_datetime(
        df["timestamp"]
    )

    df["hour"] = df["timestamp"].dt.hour

    df["minute"] = df["timestamp"].dt.minute

    df["day_of_week"] = (
        df["timestamp"].dt.dayofweek
    )

    df["weekend"] = (
        df["day_of_week"] >= 5
    ).astype(int)

    df["month"] = df["timestamp"].dt.month

    df["slot"] = (
        df["hour"] * 4
        + df["minute"] // 15
    )

    for k in range(1, 7):
        phase = 2 * np.pi * k * df["slot"] / 96
        df[f"sin_{k}"] = np.sin(phase)
        df[f"cos_{k}"] = np.cos(phase)

    return df
