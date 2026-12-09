"""Shared part suggestions and exact-name validation, not a vehicle parts database."""
import re

COMMON = ("Battery", "Brake Pads", "Brake Rotors", "Suspension Struts", "Cabin Air Filter",
          "Windshield Wiper Blades", "Tires", "Wheel Bearings", "Ball Joints")
ENGINE = ("Engine Oil and Filter", "Engine Air Filter", "Timing Belt", "Alternator",
          "Transmission Fluid Flush", "Spark Plugs", "Glow Plugs", "Fuel Filter", "Fuel Pump",
          "Timing Chain", "Engine Coolant", "Exhaust System", "Starter Motor", "Ignition Coils")
ALIASES = {
    "Spark Plugs": ("spark plug", "spark plugs", "spark plug replacement", "spark plugs replacement"),
    "Glow Plugs": ("glow plug", "glow plugs", "glow plug replacement"),
    "Engine Oil and Filter": ("oil change", "engine oil", "engine oil change", "engine oil filter", "oil filter", "oil and filter change", "engine oil and filter", "synthetic oil change"),
    "Engine Air Filter": ("engine air filter", "engine air filter replacement"),
    "Timing Belt": ("timing belt", "timing belt replacement"),
    "Timing Chain": ("timing chain", "timing chain replacement"),
    "Alternator": ("alternator", "alternator replacement"),
    "Transmission Fluid Flush": ("transmission fluid", "transmission fluid flush", "transmission flush", "transmission fluid change"),
    "Fuel Filter": ("fuel filter", "fuel filter replacement"),
    "Fuel Pump": ("fuel pump", "fuel pump replacement"),
    "Starter Motor": ("starter motor", "starter", "starter replacement"),
    "Ignition Coils": ("ignition coil", "ignition coils", "ignition coil replacement"),
    "Exhaust System": ("exhaust system", "exhaust", "muffler", "catalytic converter"),
    "Battery": ("battery", "12v battery", "low voltage battery", "low-voltage battery", "auxiliary battery"),
    "Cabin Air Filter": ("cabin air filter", "cabin filter", "cabin air filter replacement"),
    "Windshield Wiper Blades": ("windshield wiper blades", "wiper blades", "wiper blade", "wipers"),
}

def normalize(value):
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()

def canonical_part(value):
    name = normalize(value)
    candidates = [name]
    # Only strip explicit action prefixes/suffixes; do not match arbitrary substrings.
    candidates.append(re.sub(r"^(replace|replaced|change|changed|install|installed) ", "", name))
    candidates += [re.sub(r" (replacement|change|service)$", "", item) for item in candidates[:]]
    for part in COMMON + ENGINE:
        names = {normalize(x) for x in (part, *ALIASES.get(part, ()))}
        if names.intersection(candidates):
            return part
    return None

def fuel_text(vehicle):
    return " ".join(str(vehicle.get(k) or "") for k in ("fuel_type", "secondary_fuel_type")).lower()

def engine_fuel(powertrain, fuel_type=None):
    if powertrain in ("gasoline", "diesel"):
        return powertrain
    fuel = str(fuel_type or "").lower()
    if powertrain == "hybrid":
        if "diesel" in fuel and "gasoline" not in fuel:
            return "diesel"
        if "gasoline" in fuel and "diesel" not in fuel:
            return "gasoline"
    return "unknown"

def incompatible_part(value, powertrain, fuel_type=None):
    part = canonical_part(value)
    # Only reject mechanically impossible known parts. EV gear oil/coolant are real;
    # hybrid transmissions, timing belts and alternators depend on the design.
    if powertrain == "electric" and part in set(ENGINE) - {"Transmission Fluid Flush", "Engine Coolant"}:
        return part
    fuel = engine_fuel(powertrain, fuel_type)
    if (fuel == "diesel" and part in {"Spark Plugs", "Ignition Coils"}) or (fuel == "gasoline" and part == "Glow Plugs"):
        return part
    return None

def suggested_parts(powertrain, fuel_type=None):
    parts = list(COMMON)
    if powertrain in ("gasoline", "diesel", "hybrid"):
        parts += ["Engine Oil and Filter", "Engine Air Filter", "Fuel Filter"]
    if powertrain in ("gasoline", "diesel"):
        parts += ["Timing Belt", "Alternator", "Transmission Fluid Flush"]
    fuel = engine_fuel(powertrain, fuel_type)
    if fuel == "gasoline":
        parts.append("Spark Plugs")
    elif fuel == "diesel":
        parts.append("Glow Plugs")
    if powertrain in ("electric", "hybrid"):
        parts += ["Drive Unit Fluid", "High-Voltage Battery", "Charging Port"] if powertrain == "electric" else ["High-Voltage Battery"]
    return parts

def prediction_allowed(value, powertrain, fuel_type=None):
    part = canonical_part(value)
    if incompatible_part(value, powertrain, fuel_type):
        return False
    if powertrain in ("electric", "hybrid", "unknown") and part in {"Timing Belt", "Alternator", "Transmission Fluid Flush"}:
        return False
    if part == "Spark Plugs" and engine_fuel(powertrain, fuel_type) != "gasoline":
        return False
    return True
