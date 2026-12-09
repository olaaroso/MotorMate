"""Powertrain classification and conservative maintenance compatibility."""
from app.services.vin_service import vin_decoder

POWERTRAINS = {"electric", "hybrid", "gasoline", "diesel", "unknown"}

def classify_powertrain(data):
    fuel = str(data.get("FuelTypePrimary") or "").strip().lower()
    secondary = str(data.get("FuelTypeSecondary") or "").strip().lower()
    level = str(data.get("ElectrificationLevel") or "").strip().lower()
    make = str(data.get("Make") or data.get("make") or "").strip().lower()
    if "fuel cell" in level or "fcev" in level or "hydrogen" in fuel:
        return "unknown"
    if "hybrid" in level or "phev" in level or "hev" == level:
        return "hybrid"
    if "battery electric" in level or level == "bev":
        return "electric"
    if "electric" in fuel and any(x in secondary for x in ("gasoline", "diesel")):
        return "hybrid"
    if "electric" in secondary and any(x in fuel for x in ("gasoline", "diesel")):
        return "hybrid"
    if "electric" in fuel:
        return "electric"
    if "diesel" in fuel:
        return "diesel"
    if "gasoline" in fuel:
        return "gasoline"
    if make == "tesla":
        return "electric"
    return "unknown"


def decoded_fields(data):
    return {"powertrain": classify_powertrain(data),
            "powertrain_source": "vin",
            "fuel_type": data.get("FuelTypePrimary") or None,
            "secondary_fuel_type": data.get("FuelTypeSecondary") or None,
            "electrification_level": data.get("ElectrificationLevel") or None}


async def resolve_powertrain(vehicle, collection=None, decoded=None):
    """Backfill old garage records; leave unknowns retryable."""
    stored = vehicle.get("powertrain")
    if decoded is None and stored in POWERTRAINS - {"unknown"} and (stored != "hybrid" or "secondary_fuel_type" in vehicle):
        return stored
    vin = str(vehicle.get("vin") or "").strip()
    if decoded is None and len(vin) == 17:
        decoded = await vin_decoder.get_basic_info(vin)
    if decoded and "error" not in decoded and decoded.get("ErrorCode") in ("0", "1"):
        fields = decoded_fields(decoded)
    else:
        fields = {"powertrain": classify_powertrain(vehicle)}
    if fields["powertrain"] == "unknown" and stored in POWERTRAINS - {"unknown"}:
        return stored
    if fields["powertrain"] == "unknown" and classify_powertrain(vehicle) == "electric":
        fields["powertrain"] = "electric"
    if fields["powertrain"] != "unknown" and collection is not None and vehicle.get("_id") is not None:
        await collection.update_one({"_id": vehicle["_id"], "owner_id": vehicle["owner_id"]}, {"$set": fields})
    vehicle.update(fields)
    return fields["powertrain"]


def compatible_repairs(repairs, powertrain, fuel_type=None):
    from app.services.component_catalog import prediction_allowed
    return [r for r in repairs if prediction_allowed(r.get("part"), powertrain, fuel_type)]


MANUAL_SELECTIONS = {
    "unknown": ("unknown", None), "electric": ("electric", "Electric"),
    "gasoline": ("gasoline", "Gasoline"), "diesel": ("diesel", "Diesel"),
    "hybrid": ("hybrid", None), "hybrid_gasoline": ("hybrid", "Gasoline"),
    "hybrid_diesel": ("hybrid", "Diesel"),
}


def manual_fields(selection):
    kind, fuel = MANUAL_SELECTIONS[selection]
    return {"powertrain": kind, "fuel_type": fuel,
            "secondary_fuel_type": "Electric" if kind == "hybrid" and fuel else None,
            "electrification_level": None, "powertrain_source": "manual"}
