"""Experimental component-level inspection ranking. V1 is not modified.

Scores are learned from synthetic assumptions, not calibrated failure probabilities.
This module intentionally has no Torch runtime dependency.
"""
from functools import lru_cache
from pathlib import Path
import json
import math

import numpy as np

VERSION = "maintenance-mlp-v2-experimental"
COMPONENTS = ("Brake Pads", "Brake Rotors", "Tires", "Battery", "Suspension Struts",
              "Wheel Bearings", "Ball Joints", "Spark Plugs", "Glow Plugs", "Fuel Pump")
POWERTRAINS = ("gasoline", "diesel", "hybrid", "electric", "unknown")
DRIVING = ("City Commute", "Highway", "Mixed", "Severe / Towing")
CLIMATES = ("Moderate", "Coastal", "Extreme Heat", "Extreme Cold")
USAGES = ("Weekend Cruiser", "Daily Commuting", "Rideshare", "Heavy Towing")
FEATURE_NAMES = ("vehicle_age", "odometer", "component_age", "component_miles",
                 "component_age_known", "component_miles_known", "annual_miles", "annual_miles_known") + tuple(
    f"{prefix}:{item}" for prefix, items in (("part", COMPONENTS), ("powertrain", POWERTRAINS),
    ("driving", DRIVING), ("climate", CLIMATES), ("usage", USAGES)) for item in items)
WEIGHTS = Path(__file__).resolve().parent / "models" / f"{VERSION}.json"


def _scaled(value, divisor):
    try:
        value = float(value)
        return min(max(value / divisor, 0), 2) if math.isfinite(value) else 0.0
    except (TypeError, ValueError, OverflowError):
        return 0.0


def features(part, powertrain, *, age, odometer, component_age=None, component_miles=None,
             annual_miles=None, driving=None, climate=None, usage=None):
    if part not in COMPONENTS:
        raise ValueError("Unsupported component")
    if powertrain not in POWERTRAINS:
        powertrain = "unknown"
    values = [_scaled(age, 30), _scaled(odometer, 250000), _scaled(component_age, 30),
              _scaled(component_miles, 250000), float(component_age is not None),
              float(component_miles is not None), _scaled(annual_miles, 30000), float(annual_miles is not None)]
    for value, options in ((part, COMPONENTS), (powertrain, POWERTRAINS), (driving, DRIVING),
                           (climate, CLIMATES), (usage, USAGES)):
        values.extend(float(value == option) for option in options)
    return np.asarray(values, dtype=np.float32)


@lru_cache(maxsize=1)
def load_weights():
    raw = json.loads(WEIGHTS.read_text(encoding="utf-8"))
    if raw.get("version") != VERSION or raw.get("features") != list(FEATURE_NAMES):
        raise ValueError("V2 model manifest mismatch")
    layers = []
    for name, shape in (("w1", (64, len(FEATURE_NAMES))), ("b1", (64,)),
                        ("w2", (32, 64)), ("b2", (32,)), ("w3", (1, 32)), ("b3", (1,))):
        array = np.asarray(raw[name], dtype=np.float32)
        if array.shape != shape or not np.isfinite(array).all():
            raise ValueError(f"Invalid V2 weight: {name}")
        array.flags.writeable = False
        layers.append(array)
    return tuple(layers)


def scores(x):
    w1, b1, w2, b2, w3, b3 = load_weights()
    x = np.asarray(x, dtype=np.float32)
    h = np.maximum(x @ w1.T + b1, 0)
    h = np.maximum(h @ w2.T + b2, 0)
    logit = h @ w3.T + b3
    return np.exp(-np.logaddexp(0, -logit)).squeeze(-1)
