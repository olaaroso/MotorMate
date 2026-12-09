import asyncio
from app.services.powertrain import classify_powertrain, compatible_repairs, resolve_powertrain

PARTS = ["Brake Pads", "Timing Belt", "Battery", "Spark Plugs", "Alternator", "Transmission Fluid Flush", "Suspension Struts"]

def allowed(kind, fuel=None):
    return {r["part"] for r in compatible_repairs([{"part": p} for p in PARTS], kind, fuel)}

def test_electric():
    assert classify_powertrain({"FuelTypePrimary": "Electric", "ElectrificationLevel": "BEV (Battery Electric Vehicle)"}) == "electric"
    assert allowed("electric") == {"Brake Pads", "Battery", "Suspension Struts"}

def test_gasoline():
    assert classify_powertrain({"FuelTypePrimary": "Gasoline"}) == "gasoline"
    assert allowed("gasoline") == set(PARTS)

def test_diesel():
    assert classify_powertrain({"FuelTypePrimary": "Diesel"}) == "diesel"
    assert "Spark Plugs" not in allowed("diesel")

def test_hybrid():
    assert classify_powertrain({"FuelTypePrimary": "Electric", "ElectrificationLevel": "PHEV (Plug-in Hybrid Electric Vehicle)"}) == "hybrid"
    assert "Spark Plugs" in allowed("hybrid", "Gasoline")
    assert "Spark Plugs" not in allowed("hybrid", "Diesel")

def test_unknown():
    assert classify_powertrain({}) == "unknown"
    assert "Spark Plugs" not in allowed("unknown")

def test_existing_tesla():
    vehicle = {"make": "Tesla"}
    assert asyncio.run(resolve_powertrain(vehicle)) == "electric"
    assert vehicle["powertrain"] == "electric"
