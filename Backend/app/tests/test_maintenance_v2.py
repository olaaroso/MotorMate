from datetime import date
import numpy as np
from app.ml_pipeline.maintenance_v2 import features, scores, FEATURE_NAMES
from app.services.maintenance_v2 import component_assessments, applicable

TODAY = date(2026, 12, 9)

def vehicle(pt="electric", **kwargs):
    return {"powertrain": pt, "year": 2020, "current_mileage": 120000, **kwargs}

def result(v, records=()):
    return {r["part"]: r for r in component_assessments(v, records, {}, today=TODAY)["components"]}

def test_powertrains():
    assert "Spark Plugs" in applicable(vehicle("gasoline"))
    assert "Glow Plugs" in applicable(vehicle("diesel"))
    assert "Spark Plugs" not in applicable(vehicle("diesel"))
    assert "Spark Plugs" in applicable(vehicle("hybrid", fuel_type="Gasoline"))
    assert "Glow Plugs" in applicable(vehicle("hybrid", fuel_type="Diesel"))
    assert "Spark Plugs" not in applicable(vehicle("unknown"))
    ev = result(vehicle())
    assert "Spark Plugs" not in ev and "Glow Plugs" not in ev and "Fuel Pump" not in ev
    assert ev["High-Voltage Battery"]["priority"] == "diagnostics_required"
    assert ev["Charging Port"]["priority"] == "diagnostics_required"
    assert "Charging Port" not in result(vehicle("hybrid"))

def test_replacement_mileage_and_dates():
    records = [{"record_type": "part_replacement", "part_name": "brake pads", "service_date": "2026-11-01", "mileage": 115000},
               {"record_type": "part_replacement", "part_name": "brake pads", "service_date": "2027-01-01", "mileage": 119000}]
    row = result(vehicle(), records)["Brake Pads"]
    assert row["miles_since_service"] == 5000
    assert row["last_service"] == "2026-11-01"
    assert result(vehicle())["Brake Pads"]["miles_since_service"] is None
    v = vehicle(mileage_history=[{"source": "correction", "recorded_at": "2026-11-02"}])
    assert result(v, records)["Brake Pads"]["miles_since_service"] is None

def test_mechanic_note_and_estimated_mileage():
    base = {"source": "mechanic_service_request", "service_date": "2026-11-01", "mileage": 115000}
    assert result(vehicle(), [{**base, "notes": "Replaced brake pads."}])["Brake Pads"]["last_service"] == "2026-11-01"
    assert result(vehicle(), [{**base, "notes": "Replaced brake pads."}])["Brake Pads"]["miles_since_service"] is None
    assert result(vehicle(), [{**base, "notes": "Replaced brake pads.", "mileage_observed": True}])["Brake Pads"]["miles_since_service"] == 5000
    assert result(vehicle(), [{**base, "notes": "Did not replace brake pads."}])["Brake Pads"]["last_service"] is None

def test_export_and_features():
    old = features("Brake Pads", "gasoline", age=10, odometer=120000, component_age=10, component_miles=120000)
    new = features("Brake Pads", "gasoline", age=10, odometer=120000, component_age=.1, component_miles=1000)
    assert len(old) == len(FEATURE_NAMES) == 35
    assert float(scores(old)) > float(scores(new))
    assert np.isfinite(scores(old))
    assert not np.array_equal(old, features("Brake Pads", "electric", age=10, odometer=120000, component_age=10, component_miles=120000))

def test_missing_data():
    assert result(vehicle(year=None))["Brake Pads"]["priority"] == "not_assessed"
    assert result(vehicle(), [{"record_type": "part_replacement", "part_name": "Battery", "mileage": 130000, "service_date": "2026-11-01"}])["Low-voltage battery"]["miles_since_service"] is None


def test_forecast_only_shows_positive_model_flags(monkeypatch):
    import app.services.maintenance_v2 as service
    # Deliberately varied scores; output must be ordered and omit negative labels.
    values = iter([.12, .55, .90, .49, .51, .01, .65])
    monkeypatch.setattr(service, "scores", lambda x: next(values))
    forecast = component_assessments(vehicle(), [], {}, today=TODAY)
    assert forecast["available"] is True
    assert [r["part"] for r in forecast["recommendations"]] == ["Tires", "Ball Joints", "Brake Rotors", "Suspension Struts"]
    assert all(r["priority"] in ("review", "monitor") for r in forecast["recommendations"])
    assert len(forecast["components"]) > len(forecast["recommendations"])


def test_empty_forecast_is_not_unavailable(monkeypatch):
    import app.services.maintenance_v2 as service
    monkeypatch.setattr(service, "scores", lambda x: .10)
    forecast = component_assessments(vehicle(), [], {}, today=TODAY)
    assert forecast["available"] is True and forecast["recommendations"] == []
    forecast = component_assessments(vehicle(year=None), [], {}, today=TODAY)
    assert forecast["available"] is False and forecast["recommendations"] == []
    assert forecast["unassessed_count"] == 7


def test_primary_forecast_contract(monkeypatch):
    import app.services.maintenance_v2 as service
    values = iter([.12, .55, .90, .49, .51, .01, .65])
    monkeypatch.setattr(service, "scores", lambda x: next(values))
    assessment = component_assessments(vehicle(), [], {}, today=TODAY)
    forecast = service.primary_forecast(assessment)
    assert forecast["forecast_available"] is True
    assert forecast["model_version"] == service.VERSION
    items = forecast["upcoming_repairs"]
    assert [r["part"] for r in items] == ["Tires", "Ball Joints", "Brake Rotors", "Suspension Struts"]
    assert [r["maintenance_score"] for r in items] == [90, 65, 55, 51]
    assert items[0]["cost_estimate"]["low"] == 420
    assert items[-1]["cost_estimate"]["high"] == 1348
    assert all(r["score_kind"] == "experimental_inspection_priority" for r in items)


def test_primary_empty_and_unavailable(monkeypatch):
    import app.services.maintenance_v2 as service
    monkeypatch.setattr(service, "scores", lambda x: .10)
    good = service.primary_forecast(component_assessments(vehicle(), [], {}, today=TODAY))
    bad = service.primary_forecast(component_assessments(vehicle(year=None), [], {}, today=TODAY))
    assert good["forecast_available"] and not bad["forecast_available"]
    assert good["upcoming_repairs"] == bad["upcoming_repairs"] == []


def test_recent_service_uses_v2_history(monkeypatch):
    import app.services.maintenance_v2 as service
    monkeypatch.setattr(service, "scores", lambda x: .10)
    v = vehicle()
    rec = {"record_type": "part_replacement", "part_name": "Brake Pads", "service_date": "2026-12-02", "mileage": 118000}
    a = component_assessments(v, [rec], {}, today=TODAY)
    assert service.recent_v2_services(v, {}, a, today=TODAY) == [{"part": "Brake Pads", "service_date": "2026-12-02", "mileage": 118000}]
    typo = component_assessments(v, [{**rec, "part_name": "Break Pad Replacement"}], {}, today=TODAY)
    assert service.recent_v2_services(v, {}, typo, today=TODAY) == service.recent_v2_services(v, {}, a, today=TODAY)


def test_utc_midnight_tire_replacement_regression(monkeypatch):
    from datetime import datetime, timezone
    import app.services.maintenance_v2 as service

    class FixedClock:
        @staticmethod
        def now(tz):
            assert tz is timezone.utc
            return datetime(2026, 12, 10, 2, 49, tzinfo=tz)

    monkeypatch.setattr(service, "datetime", FixedClock)
    v = {"year": 2012, "powertrain": "gasoline", "current_mileage": 80000,
         "driving_habits": "City Commute", "climate_condition": "Moderate",
         "primary_usage": "Daily Commuting"}
    r = {"record_type": "part_replacement", "part_name": "Tires", "service_date": "2026-12-10", "mileage": 80000}
    old = service.component_assessments(v, [], {})
    new = service.component_assessments(v, [r], {})
    old_tires = next(x for x in old["components"] if x["part"] == "Tires")
    new_tires = next(x for x in new["components"] if x["part"] == "Tires")
    assert old_tires["maintenance_score"] >= 50
    assert new_tires["maintenance_score"] < 50
    assert new_tires["miles_since_service"] == 0
    assert "Tires" not in [x["part"] for x in service.primary_forecast(new)["upcoming_repairs"]]
    assert {"part": "Tires", "service_date": "2026-12-10", "mileage": 80000} in service.recent_v2_services(v, {}, new)
    future = service.component_assessments(v, [{**r, "service_date": "2026-12-11"}], {})
    assert next(x for x in future["components"] if x["part"] == "Tires")["last_service"] is None
    assert service.primary_forecast(service.component_assessments(v, [], {})) == service.primary_forecast(old)
