"""Odometer observations; existing service records are read, not copied or mutated."""
from datetime import date, datetime, timezone


def reading(mileage, source, at=None):
    return {"mileage": int(mileage), "recorded_at": at or datetime.now(timezone.utc).isoformat(), "source": source}


def mileage_update(vehicle, updates, source="owner_edit"):
    """Return atomic Mongo update, compare-and-set query fragment, no duplicate unchanged readings."""
    updates = dict(updates)
    if "current_mileage" not in updates:
        return {"$set": updates}, {}
    old = vehicle.get("current_mileage")
    new = updates["current_mileage"]
    guard = {"current_mileage": old}
    try:
        previous = int(old) if old is not None else None
    except (ValueError, TypeError):
        previous = None
    if previous is not None and previous == int(new):
        return {"$set": updates}, guard
    entries = list(vehicle.get("mileage_history") or [])
    entries.append(reading(new, "correction" if previous is not None and int(new) < previous else source))
    updates["mileage_history"] = entries[-500:]
    return {"$set": updates}, guard


def summarize_mileage(vehicle, records, today=None):
    today = today or datetime.now(timezone.utc).date()
    observations = []
    def add(value, when, source):
        try:
            d = date.fromisoformat(str(when)[:10]); miles = int(value)
        except (ValueError, TypeError):
            return
        if 0 <= miles and d <= today:
            observations.append({"date": d.isoformat(), "mileage": miles, "source": source})
    for entry in vehicle.get("mileage_history") or []:
        add(entry.get("mileage"), entry.get("recorded_at"), entry.get("source", "owner_edit"))
    for entry in records:
        # Old mechanic records may contain copied odometer estimates rather than observations.
        if entry.get("source") == "mechanic_service_request" and not entry.get("mileage_observed"):
            continue
        add(entry.get("mileage"), entry.get("service_date"), "service_record")
    # Same day/same mileage is one observation; explicit corrections retain their marker.
    unique = {}
    for item in observations:
        key = (item["date"], item["mileage"])
        if key not in unique or item["source"] == "correction":
            unique[key] = item
    points = sorted(unique.values(), key=lambda x: (x["date"], x["mileage"]))
    # Only use unambiguous days. Do not extrapolate across a correction or a falling odometer.
    daily = {}
    for item in points:
        daily.setdefault(item["date"], []).append(item)
    clean = [items[0] for items in daily.values() if len(items) == 1]
    correction_dates = [x["date"] for x in points if x["source"] == "correction"]
    if correction_dates:
        clean = [x for x in clean if x["date"] > max(correction_dates)]
    stats = None
    if len(clean) >= 2 and all(b["mileage"] >= a["mileage"] for a,b in zip(clean, clean[1:])):
        days = (date.fromisoformat(clean[-1]["date"]) - date.fromisoformat(clean[0]["date"])).days
        if days >= 7:
            per_day = (clean[-1]["mileage"] - clean[0]["mileage"]) / days
            stats = {"days": days, "average_monthly_miles": round(per_day * 30.4375), "projected_annual_miles": round(per_day * 365.25)}
    return {"readings": points, "statistics": stats, "current_mileage": vehicle.get("current_mileage")}
