"""Powertrain-aware V2 inspection guidance, separate from V1 failure estimates."""
from datetime import date, datetime, timezone
import re
import logging
import math
from app.services.repair_costs import estimate_cost

from app.ml_pipeline.maintenance_v2 import features, scores, VERSION

logger = logging.getLogger(__name__)
COMMON = ("Brake Pads", "Brake Rotors", "Tires", "Battery", "Suspension Struts", "Wheel Bearings", "Ball Joints")
ALIASES = {
    "Battery": ("battery", "12v battery", "low voltage battery", "auxiliary battery"),
    "Brake Pads": ("brake pads", "brake pad", "break pads", "break pad"), "Brake Rotors": ("brake rotors", "brake rotor"),
    "Tires": ("tires", "tire"), "Suspension Struts": ("suspension struts", "struts", "strut"),
    "Wheel Bearings": ("wheel bearings", "wheel bearing"), "Ball Joints": ("ball joints", "ball joint"),
    "Spark Plugs": ("spark plugs", "spark plug"), "Glow Plugs": ("glow plugs", "glow plug"),
    "Fuel Pump": ("fuel pump",),
}
EV_DIAGNOSTICS = ("High-Voltage Battery", "Electric Drive Unit", "Power Inverter", "Battery Cooling System")


def norm(value):
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def number(value):
    try:
        n = int(value)
        return n if n >= 0 else None
    except (TypeError, ValueError, OverflowError):
        return None


def applicable(vehicle):
    powertrain = vehicle.get("powertrain", "unknown")
    fuel = " ".join(str(vehicle.get(k) or "").lower() for k in ("fuel_type", "secondary_fuel_type"))
    parts = list(COMMON)
    engine = powertrain if powertrain in ("gasoline", "diesel") else None
    if powertrain == "hybrid":
        if "gasoline" in fuel and "diesel" not in fuel:
            engine = "gasoline"
        elif "diesel" in fuel and "gasoline" not in fuel:
            engine = "diesel"
    if engine == "gasoline": parts += ["Spark Plugs", "Fuel Pump"]
    if engine == "diesel": parts += ["Glow Plugs", "Fuel Pump"]
    return parts


def exact_replacement(record, part):
    aliases = set(ALIASES[part])
    if record.get("record_type") == "part_replacement" and record.get("source") != "mechanic_service_request":
        name = norm(record.get("part_name"))
        return name in aliases or name.removesuffix(" replacement") in aliases
    if record.get("source") != "mechanic_service_request": return False
    # Do not treat requested work, negated actions or recommendations as completed.
    for clause in re.split(r"[.;!\n]+", str(record.get("notes") or "")):
        clause = norm(clause)
        if re.search(r"\b(no|not|never|needs?|recommend\w*|should|will|could|would|pending|declined|unable|planned|if|suspect\w*|but|however)\b", clause): continue
        match = re.fullmatch(r"(?:we |i )?(?:replaced|installed|changed) (?:the |a new |new |a )?(.+)", clause)
        if match and match.group(1) in aliases: return True
        match = re.fullmatch(r"(.+?) (?:was |were )?(?:replaced|installed|changed)(?: successfully)?", clause)
        if match and match.group(1) in aliases: return True
    return False


def last_replacement(part, records, today, odometer, part_matches=None, mechanic_replaced=None):
    matched = []
    for record in records:
        is_mechanic = record.get("source") == "mechanic_service_request"
        # Mechanic notes, not the requested title, establish completed work.
        match = exact_replacement(record, part)
        if is_mechanic:
            match = match or bool(mechanic_replaced and mechanic_replaced(record, part))
        elif record.get("record_type") == "part_replacement":
            match = match or bool(part_matches and part_matches(record.get("part_name"), part, fuzzy=True))
        if not match: continue
        try: done = date.fromisoformat(record["service_date"])
        except (KeyError, TypeError, ValueError): continue
        if done > today: continue
        miles = number(record.get("mileage"))
        if (is_mechanic and not record.get("mileage_observed")) or miles == 0 or odometer is None or (miles is not None and miles > odometer):
            miles = None
        matched.append((done, miles))
    if not matched: return None, None
    last = max(d for d, _ in matched)
    readings = {m for d, m in matched if d == last and m is not None}
    return last, next(iter(readings)) if len(readings) == 1 else None


def component_assessments(vehicle, records, snapshot, *, annual_miles=None, today=None,
                          part_matches=None, mechanic_replaced=None):
    # The service-history form stores UTC calendar dates.
    today = today or datetime.now(timezone.utc).date()
    records = list(records)
    pt = vehicle.get("powertrain", "unknown")
    year = number(vehicle.get("year"))
    age = max(0, today.year - year) if year and 1900 <= year <= today.year + 1 else None
    odo = number(vehicle.get("current_mileage"))
    if odo is None: odo = number(snapshot.get("mileage"))
    # Corrections invalidate earlier component odometer differences unless verified again.
    correction_dates = [str(r.get("recorded_at", ""))[:10] for r in vehicle.get("mileage_history") or [] if r.get("source") == "correction"]
    rows = []
    ranked = []
    for part in applicable(vehicle):
        done, miles = last_replacement(part, records, today, odo, part_matches, mechanic_replaced)
        if done and any(d >= done.isoformat() for d in correction_dates): miles = None
        ca = (today - done).days / 365.25 if done else None
        cm = odo - miles if miles is not None and odo is not None else None
        display = "Low-voltage battery" if part == "Battery" else part
        reasons = []
        if done: reasons.append(f"Last recorded replacement: {done.isoformat()}.")
        else:
            reasons.append("No recorded replacement; component age is unknown.")
            if age is not None and odo is not None:
                reasons.append(f"Vehicle age: {age} years; odometer: {odo:,} miles.")
        if cm is not None: reasons.append(f"{cm:,} miles since recorded replacement.")
        else: reasons.append("Component mileage is unknown.")
        if part in ("Brake Pads", "Brake Rotors") and pt in ("electric", "hybrid"):
            reasons.append("Regenerative braking may reduce friction brake wear; inspect actual condition.")
        if part in ("Glow Plugs", "Spark Plugs"):
            reasons.append("Confirm the engine equipment and manufacturer interval.")
        priority = "not_assessed"
        score = None
        if age is not None and odo is not None:
            try:
                x = features(part, pt, age=age, odometer=odo, component_age=ca, component_miles=cm,
                             annual_miles=annual_miles, driving=vehicle.get("driving_habits"),
                             climate=vehicle.get("climate_condition"), usage=vehicle.get("primary_usage"))
                score = float(scores(x))
                if not math.isfinite(score) or not 0 <= score <= 1:
                    raise ValueError("Invalid inspection score")
                priority = "review" if score >= .65 else "monitor" if score >= .50 else "lower_rank"
            except (OSError, ValueError, TypeError, KeyError, RuntimeError):
                score = None
                logger.exception("V2 component assessment unavailable")
        if priority == "not_assessed": reasons.append("Not enough data or experimental model unavailable.")
        row = {"part": display, "priority": priority, "detail": " ".join(reasons),
               "last_service": done.isoformat() if done else None, "miles_since_service": cm,
               "maintenance_score": round(score * 100, 1) if score is not None else None,
               **estimate_cost(part, vehicle)}
        rows.append(row)
        if score is not None and priority in ("review", "monitor"):
            ranked.append((score, row))
    order = {"review": 0, "monitor": 1, "not_assessed": 2, "lower_rank": 3}
    rows.sort(key=lambda r: order[r["priority"]])
    if pt in ("electric", "hybrid"):
        diagnostics = list(EV_DIAGNOSTICS)
        if pt == "electric" or "phev" in str(vehicle.get("electrification_level", "")).lower() or "plug-in" in str(vehicle.get("electrification_level", "")).lower():
            diagnostics.append("Charging Port")
        for part in diagnostics:
            rows.append({"part": part, "priority": "diagnostics_required", "detail": "Condition cannot be inferred reliably from vehicle age and mileage. Consult vehicle-specific diagnostics and manufacturer guidance.", "last_service": None, "miles_since_service": None})
    # Only positive synthetic inspection labels become recommendations. Retain the
    # complete assessment internally for evaluation and API compatibility.
    assessed = sum(r["priority"] in ("review", "monitor", "lower_rank") for r in rows)
    unassessed = sum(r["priority"] == "not_assessed" for r in rows)
    return {"version": VERSION, "real_world_validated": False, "components": rows,
            "available": assessed > 0, "unassessed_count": unassessed,
            "recommendations": [r for _, r in sorted(ranked, key=lambda item: item[0], reverse=True)]}


def recent_v2_services(vehicle, snapshot, assessment, today=None):
    if not assessment["available"]: return []
    # The service-history form stores UTC calendar dates.
    today = today or datetime.now(timezone.utc).date()
    odo = number(vehicle.get("current_mileage"))
    if odo is None: odo = number(snapshot.get("mileage"))
    if odo is None: return []
    flagged = {r["part"] for r in assessment["recommendations"]}
    recent = []
    for row in assessment["components"]:
        if row["part"] in flagged or not row["last_service"] or row["miles_since_service"] is None:
            continue
        done = date.fromisoformat(row["last_service"])
        cm = row["miles_since_service"]
        if 0 <= (today - done).days <= 90 and 0 <= cm <= 3000:
            recent.append({"part": row["part"], "service_date": row["last_service"], "mileage": odo - cm})
    return recent


def primary_forecast(assessment):
    """Single list for all clients; no fallback to misleading or incompatible V1 flags.

    Scores are synthetic inspection-priority scores, NOT failure probabilities.
    The historical probability field is a compatibility alias only.
    """
    rows = []
    if assessment["available"]:
        for item in assessment["recommendations"]:
            score = item["maintenance_score"]
            rows.append({**item, "probability": score / 100,
                         "score_kind": "experimental_inspection_priority"})
    return {"model_version": assessment["version"],
            "forecast_available": assessment["available"],
            "unassessed_count": assessment["unassessed_count"],
            "score_kind": "experimental_inspection_priority",
            "upcoming_repairs": rows}
