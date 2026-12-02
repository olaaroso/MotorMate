import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.core.database import db_instance
from app.core.firebase_auth import require_firebase_user
from app.services.vin_service import vin_decoder

pytestmark = pytest.mark.usefixtures("disposable_db")

@pytest.mark.asyncio
async def test_health_endpoint_returns_service_status():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        response = await ac.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "Vehicle Maintenance Predictor API"


@pytest.mark.asyncio
async def test_invalid_vin_fails_fast(monkeypatch):
    payload = {"vin": "INVALID", "owner_id": "owner-123"}
    monkeypatch.setitem(app.dependency_overrides, require_firebase_user, lambda: {"uid": "owner-123"})

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        response = await ac.post("/api/vin/register", json=payload)

    assert response.status_code == 400
    assert "17 characters" in response.json()["detail"]


@pytest.mark.asyncio
async def test_password_reset_uses_firebase():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/auth/reset-password-direct", json={})
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_public_mechanic_search():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        response = await ac.get("/api/mechanics/search?zip_code=11735&service_needed=Brake%20Pads")

    assert response.status_code == 200


@pytest.mark.asyncio
async def test_register_and_lookup_vin_success(mocker, monkeypatch):
    mock_vehicle_data = {
        "Make": "HONDA",
        "Model": "ACCORD",
        "ModelYear": "2015",
        "ErrorCode": "0"
    }
    mocker.patch.object(vin_decoder, 'get_basic_info', return_value=mock_vehicle_data)

    test_vin = "1HGCM82633A000000"
    test_owner_id = "64f1a2b3c9e78a0012345678"
    monkeypatch.setitem(app.dependency_overrides, require_firebase_user, lambda: {"uid": test_owner_id})
    payload = {"vin": test_vin, "owner_id": test_owner_id}

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        response = await ac.post("/api/vin/register", json=payload)

    assert response.status_code == 200
    response_data = response.json()
    assert response_data["message"] == "Vehicle successfully decoded and saved"
    
    saved_vehicle = await db_instance.db["vehicles"].find_one({"vin": test_vin})
    assert saved_vehicle is not None
