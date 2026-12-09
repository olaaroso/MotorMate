from datetime import date
from app.services.component_catalog import incompatible_part, suggested_parts, prediction_allowed
from app.services.mileage_history import mileage_update, summarize_mileage, reading
from app.services.powertrain import manual_fields, classify_powertrain


def test_electric_automatic_parts():
    for make in ("Ford", "Hyundai", "Nissan", "Tesla", "Rivian"):
        kind = classify_powertrain({"Make":make, "FuelTypePrimary":"Electric", "ElectrificationLevel":"BEV (Battery Electric Vehicle)"})
        assert kind == "electric"
        assert "Cabin Air Filter" in suggested_parts(kind)
        assert "Spark Plugs" not in suggested_parts(kind)
        assert incompatible_part("Replace spark plugs", kind) == "Spark Plugs"
        assert incompatible_part("Oil Change", kind) == "Engine Oil and Filter"
        assert not prediction_allowed("Transmission Fluid Flush", kind)
        assert not incompatible_part("Drive Unit Fluid", kind)
        assert not incompatible_part("High-Voltage Battery", kind)


def test_hybrid_and_diesel():
    assert "Spark Plugs" in suggested_parts("hybrid", "Electric Gasoline")
    assert "Spark Plugs" not in suggested_parts("hybrid", "Electric Diesel")
    assert "Glow Plugs" in suggested_parts("hybrid", "Electric Diesel")
    assert incompatible_part("spark plug", "diesel") == "Spark Plugs"
    assert not incompatible_part("Timing Belt", "hybrid", "Gasoline")
    assert not prediction_allowed("Timing Belt", "hybrid", "Gasoline")
    assert not incompatible_part("custom bracket", "electric")
    assert "Spark Plugs" not in suggested_parts("unknown")
    assert manual_fields("hybrid_diesel")["fuel_type"] == "Diesel"
    assert manual_fields("electric")["powertrain_source"] == "manual"


def test_odometer_update_and_guard():
    v = {"current_mileage":50000, "mileage_history":[reading(50000, "registration", "2026-10-01")]}
    update, guard = mileage_update(v, {"current_mileage":51000, "driving_habits":"Mixed"})
    assert guard == {"current_mileage":50000}
    assert len(update["$set"]["mileage_history"]) == 2
    assert update["$set"]["mileage_history"][-1]["mileage"] == 51000
    assert "mileage_history" not in mileage_update(v, {"current_mileage":50000})[0]["$set"]
    assert "mileage_history" not in mileage_update(v, {"driving_habits":"Mixed"})[0]["$set"]
    assert mileage_update(v, {"current_mileage":49000})[0]["$set"]["mileage_history"][-1]["source"] == "correction"


def test_mileage_statistics():
    vehicle = {"current_mileage":52000, "mileage_history":[reading(50000,"registration","2026-10-01"), reading(52000,"owner_edit","2026-11-01")]}
    records = [{"service_date":"2026-11-01","mileage":52000}, {"service_date":"2026-10-15","mileage":0,"source":"mechanic_service_request"}]
    result = summarize_mileage(vehicle, records, date(2026,12,8))
    assert len(result["readings"]) == 2
    assert result["statistics"]["days"] == 31
    assert 1900 < result["statistics"]["average_monthly_miles"] < 2100
    vehicle["mileage_history"].append(reading(51000,"correction","2026-11-02"))
    assert summarize_mileage(vehicle, [], date(2026,12,8))["statistics"] is None


def test_no_fake_historical_reading():
    assert summarize_mileage({"current_mileage":12345}, [])["readings"] == []
