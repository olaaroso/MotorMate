from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.services.vin_service import vin_decoder
from app.services.location_service import location_service
from app.core.firebase_auth import require_firebase_user
from app.main import app

pytestmark = pytest.mark.usefixtures("disposable_db")

@pytest.mark.asyncio
async def test_full_user_journey_live_api(monkeypatch):
    """Exercise the full mechanic->VIN->prediction->matching journey against the live app."""
    monkeypatch.setattr(vin_decoder, "get_basic_info", AsyncMock(return_value={
        "Make": "Chevrolet", "Model": "Volt", "ModelYear": "2012", "ErrorCode": "0",
    }))
    monkeypatch.setattr(location_service, "geocode_address", AsyncMock(return_value=None))
    identity = {"uid": "mechanic-e2e"}
    monkeypatch.setitem(app.dependency_overrides, require_firebase_user, lambda: identity.copy())
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        mechanic_payload = {
            "owner_id": identity["uid"],
            "name": "Jane Doe",
            "email": "jane@capstoneauto.com",
            "role": "mechanic",
            "shop_name": "Capstone Auto Repair",
            "address": "123 Main St, Farmingdale, NY 11735",
            "price_per_hour": 120.0,
            "services_offered": ["Brake Pads", "Timing Belt", "Battery"],
        }
        mech_res = await ac.post(
            "/api/mechanics/register",
            json=mechanic_payload,
        )
        assert mech_res.status_code == 200

        vin_payload = {
            "vin": "1G1RC6E42CU111111",
            "owner_id": "student_999",
        }
        identity["uid"] = vin_payload["owner_id"]
        vin_res = await ac.post("/api/vin/register", json=vin_payload)
        if vin_res.status_code != 200:
            print(f"\nNHTSA API Error: {vin_res.json()}")
        assert vin_res.status_code == 200

        vehicle_info = vin_res.json()["vehicle_details"]
        assert vehicle_info["vin"] == vin_payload["vin"]

        pred_payload = {"vin": "1G1RC6E42CU111111", "mileage": 145000}
        pred_res = await ac.post("/api/predict/", json=pred_payload)
        assert pred_res.status_code == 200

        pred_data = pred_res.json()
        repairs = pred_data["upcoming_repairs"]
        assert isinstance(repairs, list)

        if repairs and repairs[0]["part"] != "None expected soon":
            top_repair = repairs[0]["part"]
            search_res = await ac.get(
                f"/api/mechanics/search?zip_code=11735&service_needed={top_repair}",
            )
            assert search_res.status_code == 200
            search_data = search_res.json()
            assert isinstance(search_data["results"], list)

        print("\n=== END-TO-END TEST COMPLETE ===")
