"""Train V2 separately from Kenneth's V1. Synthetic inspection labels ONLY.
Run from Backend: python -m app.ml_pipeline.train_v2
"""
import json
import numpy as np
import torch
from torch import nn
from app.ml_pipeline.maintenance_v2 import (COMPONENTS, POWERTRAINS, DRIVING, CLIMATES,
    USAGES, FEATURE_NAMES, VERSION, WEIGHTS, features, scores, load_weights)

# Simulation parameters, NOT manufacturer schedules or validated service limits.
MILES_SCALE = dict(zip(COMPONENTS, (50000, 80000, 45000, 70000, 100000, 130000, 110000, 90000, 110000, 140000)))
AGE_SCALE = dict(zip(COMPONENTS, (8, 10, 6, 5, 12, 15, 12, 10, 12, 14)))


def synthetic_data(n, seed):
    rng = np.random.default_rng(seed)
    x, y = [], []
    for _ in range(n):
        p = str(rng.choice(COMPONENTS)); pt = str(rng.choice(POWERTRAINS))
        age = int(rng.integers(1, 27)); odo = int(rng.integers(1000, min(age * 26000 + 1000, 300001)))
        known = rng.random() < 0.60
        fraction = rng.uniform(0.02, 1)
        ca = age * fraction if known else None
        cm = odo * fraction if known and rng.random() < .85 else None
        annual = float(rng.uniform(2000, 35000)) if rng.random() < .65 else None
        driving = str(rng.choice(DRIVING)) if rng.random() < .85 else None
        climate = str(rng.choice(CLIMATES)) if rng.random() < .85 else None
        usage = str(rng.choice(USAGES)) if rng.random() < .85 else None
        # Hypothetical wear index; model learns this simulation, not actual failures.
        effective_age = ca if ca is not None else age * .65
        effective_miles = cm if cm is not None else odo * (.65 if ca is None else fraction)
        wear_miles = effective_miles / MILES_SCALE[p]
        if p in ("Brake Pads", "Brake Rotors") and pt in ("electric", "hybrid"):
            wear_miles *= .65  # illustrative regenerative-braking assumption
        if driving == "Severe / Towing" or usage == "Heavy Towing": wear_miles *= 1.25
        if driving == "City Commute" and p in ("Brake Pads", "Brake Rotors"): wear_miles *= 1.15
        wear_age = effective_age / AGE_SCALE[p]
        if p == "Battery" and climate in ("Extreme Heat", "Extreme Cold"): wear_age *= 1.2
        # Synthetic target is a priority for review, not a failure event or time-to-failure.
        target = float(max(wear_age, wear_miles) + (annual or 0) / 30000 * .12 >= 1)
        x.append(features(p, pt, age=age, odometer=odo, component_age=ca, component_miles=cm,
                          annual_miles=annual, driving=driving, climate=climate, usage=usage))
        y.append(target)
    return np.stack(x), np.asarray(y, dtype=np.float32).reshape(-1, 1)


def main():
    torch.manual_seed(42); torch.set_num_threads(2)
    train_x, train_y = synthetic_data(30000, 42)
    test_x, test_y = synthetic_data(6000, 12345)
    model = nn.Sequential(nn.Linear(len(FEATURE_NAMES), 64), nn.ReLU(), nn.Linear(64, 32), nn.ReLU(), nn.Linear(32, 1))
    optimizer = torch.optim.Adam(model.parameters(), lr=.002)
    loss_fn = nn.BCEWithLogitsLoss()
    loader = torch.utils.data.DataLoader(torch.utils.data.TensorDataset(torch.from_numpy(train_x), torch.from_numpy(train_y)), batch_size=256, shuffle=True, generator=torch.Generator().manual_seed(42))
    for epoch in range(25):
        model.train()
        for x, y in loader:
            optimizer.zero_grad(); loss = loss_fn(model(x), y); loss.backward(); optimizer.step()
    model.eval()
    with torch.no_grad():
        predictions = torch.sigmoid(model(torch.from_numpy(test_x))).numpy().ravel()
    truth = test_y.ravel().astype(bool); pred = predictions >= .5
    tp = int((truth & pred).sum()); fp = int((~truth & pred).sum()); fn = int((truth & ~pred).sum())
    metrics = {"synthetic_test_examples": len(truth), "synthetic_accuracy": float((truth == pred).mean()),
               "synthetic_precision": tp / max(1, tp + fp), "synthetic_recall": tp / max(1, tp + fn),
               "real_world_validated": False}
    output = {"version": VERSION, "features": list(FEATURE_NAMES), "training": "synthetic inspection priority; not failure risk", "metrics": metrics}
    for i, layer in enumerate((model[0], model[2], model[4]), 1):
        output[f"w{i}"] = layer.weight.detach().numpy().tolist(); output[f"b{i}"] = layer.bias.detach().numpy().tolist()
    WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
    WEIGHTS.write_text(json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8")
    load_weights.cache_clear()
    assert np.max(np.abs(scores(test_x) - predictions)) < 1e-5, "CPU export mismatch"
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
