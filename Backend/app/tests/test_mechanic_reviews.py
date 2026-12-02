"""Exercise the actual API with isolated fixtures; CI also uses disposable MongoDB."""
import asyncio
import os
from time import time
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from bson import ObjectId
from httpx import ASGITransport, AsyncClient

from app.core import firebase_auth
from app.core.database import db_instance
from app.main import app
from app.services import account_deletion
from app.api import routes_location


@pytest_asyncio.fixture
async def review_api(disposable_db, monkeypatch):
    database = db_instance.db
    for owner in ("shop-a", "shop-b"):
        await database["mechanics"].insert_one({
            "_id": ObjectId(), "owner_id": owner, "shop_name": owner,
            "zip_code": "11717", "services_offered": ["Oil Change"],
            "location": {"type": "Point", "coordinates": [-73.25, 40.78]},
            "rating": 5, "reviews": 999,  # must never be trusted
        })

    def verify(token, *, app, check_revoked):
        assert check_revoked
        if not token.startswith("fixture-"):
            raise ValueError("Invalid fixture token")
        return {"uid": token.removeprefix("fixture-"), "auth_time": int(time())}

    monkeypatch.setattr(firebase_auth, "_firebase_app", lambda: object())
    monkeypatch.setattr(firebase_auth.auth, "verify_id_token", verify)

    async def seed(customer="customer-a", mechanic="shop-a", status="completed", **fields):
        request_id = ObjectId()
        await database["service_requests"].insert_one({
            "_id": request_id, "customer_id": customer, "mechanic_id": mechanic,
            "status": status, "customer_name": "Private Name", "customer_email": "private@example.com",
            "vehicle_id": str(ObjectId()), "vehicle_summary": {"vin": "private-vin"},
            "problem_description": "Private description", "created_at": "2026-01-01T00:00:00Z",
            **fields,
        })
        return str(request_id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        async def post(request_id, uid="customer-a", payload=None):
            headers = {"Authorization": f"Bearer fixture-{uid}"} if uid else {}
            return await client.post(f"/api/service-requests/{request_id}/review", headers=headers,
                                     json={"rating": 4} if payload is None else payload)
        yield database, client, seed, post


@pytest.mark.asyncio
async def test_review_success_and_private_appointment_projection(review_api):
    db, client, seed, post = review_api
    request_id = await seed()
    response = await post(request_id, payload={"rating": 5, "comment": "  Great service!  "})
    assert response.status_code == 201, response.text
    review = response.json()["review"]
    assert review["rating"] == 5 and review["comment"] == "Great service!" and review["created_at"]
    assert (await db["service_requests"].find_one({"_id": ObjectId(request_id)}))["mechanic_review"] == review
    customer = await client.get("/api/service-requests/customer/customer-a", headers={"Authorization": "Bearer fixture-customer-a"})
    assert customer.status_code == 200, customer.text
    assert customer.json()["results"][0]["mechanic_review"] == review
    mechanic = await client.get("/api/service-requests/mechanic/shop-a", headers={"Authorization": "Bearer fixture-shop-a"})
    assert mechanic.status_code == 200, mechanic.text
    assert "mechanic_review" not in mechanic.json()["results"][0]
    duplicate = await post(request_id, payload={"rating": 1})
    assert duplicate.status_code == 409
    assert (await db["service_requests"].find_one({"_id": ObjectId(request_id)}))["mechanic_review"] == review


@pytest.mark.asyncio
async def test_review_identity_and_status(review_api):
    _, _, seed, post = review_api
    request_id = await seed()
    assert (await post(request_id, uid=None)).status_code == 401
    assert (await post(request_id, uid="customer-b")).status_code == 404
    assert (await post(request_id, uid="shop-a")).status_code == 404
    assert (await post(str(ObjectId()))).status_code == 404
    assert (await post("not-an-object-id")).status_code == 400
    for status in ("pending", "accepted", "declined", "cancelled"):
        assert (await post(await seed(status=status))).status_code == 409
    assert (await post(await seed(customer="shop-a"), uid="shop-a")).status_code == 403
    assert (await post(await seed(mechanic="missing-shop"))).status_code == 404
    assert (await post(await seed(mechanic_review=None))).status_code == 409


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", [
    {"rating": 0}, {"rating": 6}, {"rating": -1}, {"rating": 2.5}, {"rating": 4.0},
    {"rating": "5"}, {"rating": True}, {"rating": None}, {},
    {"rating": 4, "comment": "x" * 2001}, {"rating": 4, "comment": 1},
    {"rating": 4, "mechanic_id": "shop-b"}, {"rating": 4, "created_at": "fake"},
    {"rating": 4, "reviewer": "fake"}, {"rating": 4, "comment": "email me at a@example.com"},
    {"rating": 4, "comment": "call 631-555-0100"},
    {"rating": 4, "comment": "VIN 1HGCM82633A004352"},
])
async def test_review_validation(review_api, payload):
    _, _, seed, post = review_api
    assert (await post(await seed(), payload=payload)).status_code == 422


@pytest.mark.asyncio
async def test_concurrent_submission(review_api):
    db, _, seed, post = review_api
    request_id = await seed()
    first, second = await asyncio.gather(post(request_id, payload={"rating": 2}), post(request_id, payload={"rating": 5}))
    assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert (await db["service_requests"].count_documents({"mechanic_review.rating": {"$in": [2, 5]}})) == 1


@pytest.mark.asyncio
async def test_aggregates_pagination_and_hidden_history(review_api):
    _, client, seed, post = review_api
    ids = []
    for stars in (5, 4, 3):
        request_id = await seed()
        ids.append(request_id)
        response = await post(request_id, payload={"rating": stars, "comment": "  "})
        assert response.status_code == 201, response.text
        assert response.json()["review"]["comment"] == ""
    assert (await post(await seed(mechanic="shop-b"), payload={"rating": 1})).status_code == 201
    await seed(status="cancelled", mechanic_review={"rating": 1, "comment": "Ignored"})
    for uid, view in (("customer-a", "customer"), ("shop-a", "mechanic")):
        hidden = await client.delete(f"/api/service-requests/{ids[0]}?actor_id={uid}&view={view}", headers={"Authorization": f"Bearer fixture-{uid}"})
        assert hidden.status_code == 200, hidden.text
    response = await client.get("/api/mechanics/shop-a/reviews?offset=0&limit=2")
    assert response.status_code == 200, response.text
    data = response.json()
    assert (data["rating"], data["count"]) == (4, 3)
    assert data["distribution"] == {"1": 0, "2": 0, "3": 1, "4": 1, "5": 1}
    assert len(data["results"]) == 2
    next_page = (await client.get("/api/mechanics/shop-a/reviews?offset=2&limit=2")).json()
    assert len(next_page["results"]) == 1
    assert sorted(r["rating"] for r in data["results"] + next_page["results"]) == [3, 4, 5]
    for review in data["results"] + next_page["results"]:
        assert set(review) == {"reviewer", "rating", "comment", "created_at"}
        assert review["reviewer"] == "Verified customer"
        assert len(review["created_at"]) == 10  # public date, not precise appointment-linked time
    assert (await client.get("/api/mechanics/shop-a/reviews?limit=0")).status_code == 422
    assert (await client.get("/api/mechanics/shop-a/reviews?offset=-1")).status_code == 422
    assert (await client.get("/api/mechanics/missing/reviews")).status_code == 404
    browse = await client.get("/api/mechanics")
    assert browse.status_code == 200, browse.text
    shops = {shop["owner_id"]: (shop["rating"], shop["reviews"]) for shop in browse.json()["results"]}
    assert shops == {"shop-a": (4, 3), "shop-b": (1, 1)}
    profile = (await client.get("/api/mechanics/shop-a")).json()["profile"]
    assert (profile["rating"], profile["reviews"]) == (4, 3)


@pytest.mark.asyncio
async def test_no_reviews_and_account_cleanup(review_api, monkeypatch):
    db, client, seed, post = review_api
    profile = (await client.get("/api/mechanics/shop-b")).json()["profile"]
    assert (profile["rating"], profile["reviews"]) == (0, 0)
    empty = (await client.get("/api/mechanics/shop-b/reviews")).json()
    assert empty["count"] == 0 and empty["results"] == []
    customer_request = await seed()
    other_request = await seed(customer="customer-b")
    assert (await post(customer_request)).status_code == 201
    assert (await post(other_request, uid="customer-b")).status_code == 201
    monkeypatch.setattr(account_deletion, "remove_firebase_records", lambda uid: None)
    await account_deletion.process_deletion(db, "customer-a")
    assert (await db["service_requests"].find_one({"_id": ObjectId(customer_request)}))["mechanic_review"] is None
    assert (await post(customer_request)).status_code == 409
    assert (await client.get("/api/mechanics/shop-a/reviews")).json()["count"] == 1
    await account_deletion.process_deletion(db, "shop-a")
    assert (await db["service_requests"].find_one({"_id": ObjectId(other_request)}))["mechanic_review"] is None
    assert (await client.get("/api/mechanics/shop-a/reviews")).status_code == 404


@pytest.mark.asyncio
@pytest.mark.skipif(not os.getenv("MOTORMATE_TEST_MONGO_URL"), reason="GeoNear requires real MongoDB")
async def test_zip_radius_results_include_real_ratings(review_api, monkeypatch):
    _, client, seed, post = review_api
    assert (await post(await seed(), payload={"rating": 3})).status_code == 201
    monkeypatch.setattr(routes_location.location_service, "geocode_address", AsyncMock(return_value={
        "longitude": -73.25, "latitude": 40.78, "label": "Fixture ZIP",
    }))
    response = await client.get("/api/location/nearest-mechanics?address=11717&radius_km=25")
    assert response.status_code == 200, response.text
    shops = {shop["owner_id"]: (shop["rating"], shop["reviews"]) for shop in response.json()["results"]}
    assert shops == {"shop-a": (3, 1), "shop-b": (0, 0)}


@pytest.mark.asyncio
async def test_profile_write_cannot_spoof_aggregate(review_api, monkeypatch):
    _, client, seed, post = review_api
    assert (await post(await seed(), payload={"rating": 2})).status_code == 201
    monkeypatch.setattr(routes_location.location_service, "geocode_address", AsyncMock(return_value=None))
    response = await client.post("/api/mechanics/register", headers={"Authorization": "Bearer fixture-shop-a"}, json={
        "owner_id": "shop-a", "shop_name": "Updated name", "address": "10 Main St, NY 11717",
        "services_offered": ["Oil Change"], "rating": 5, "reviews": 1000,
    })
    assert response.status_code == 200, response.text
    profile = (await client.get("/api/mechanics/shop-a")).json()["profile"]
    assert profile["shop_name"] == "Updated name"
    assert (profile["rating"], profile["reviews"]) == (2, 1)
    search = await client.get("/api/mechanics/search?zip_code=11717&service_needed=Oil%20Change")
    assert search.status_code == 200, search.text
    by_owner = {shop["owner_id"]: shop for shop in search.json()["results"]}
    assert (by_owner["shop-a"]["rating"], by_owner["shop-a"]["reviews"]) == (2, 1)


@pytest.mark.asyncio
@pytest.mark.skipif(bool(os.getenv("MOTORMATE_TEST_MONGO_URL")), reason="Mock GeoNear path for in-memory fixtures")
async def test_zip_radius_results_include_ratings_in_memory(review_api, monkeypatch):
    from app.tests.fake_mongo import FakeCursor

    db, client, seed, post = review_api
    assert (await post(await seed(), payload={"rating": 3})).status_code == 201
    monkeypatch.setattr(routes_location.location_service, "geocode_address", AsyncMock(return_value={
        "longitude": -73.25, "latitude": 40.78, "label": "Fixture ZIP",
    }))

    def geo_near(pipeline):
        assert "$geoNear" in pipeline[0]
        return FakeCursor([dict(doc, distance_meters=100) for doc in db["mechanics"].documents])

    monkeypatch.setattr(db["mechanics"], "aggregate", geo_near)
    response = await client.get("/api/location/nearest-mechanics?address=11717&radius_km=25")
    assert response.status_code == 200, response.text
    shops = {shop["owner_id"]: (shop["rating"], shop["reviews"]) for shop in response.json()["results"]}
    assert shops == {"shop-a": (3, 1), "shop-b": (0, 0)}
