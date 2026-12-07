"""Community posts API, using the same isolated fixtures as the mechanic review tests."""
from time import time

import pytest
import pytest_asyncio
from bson import ObjectId
from httpx import ASGITransport, AsyncClient

from app.core import firebase_auth
from app.core.database import db_instance
from app.main import app
from app.services import account_deletion, community

VIN = "1HGCM82633A004352"


@pytest_asyncio.fixture
async def community_api(disposable_db, monkeypatch):
    database = db_instance.db
    profiles = {"owner-a": {"firstName": "Jason", "lastName": "martinez", "email": "jason@example.com"}}

    def verify(token, *, app, check_revoked):
        assert check_revoked
        if not token.startswith("fixture-"):
            raise ValueError("Invalid fixture token")
        return {"uid": token.removeprefix("fixture-"), "auth_time": int(time())}

    monkeypatch.setattr(firebase_auth, "_firebase_app", lambda: object())
    monkeypatch.setattr(firebase_auth.auth, "verify_id_token", verify)
    monkeypatch.setattr(community, "load_user_profile", lambda uid: profiles.get(uid))

    async def add_vehicle(owner="owner-a", **fields):
        vehicle_id = ObjectId()
        await database["vehicles"].insert_one({
            "_id": vehicle_id, "owner_id": owner, "vin": VIN, "make": "Honda", "model": "Civic",
            "year": 2018, "current_mileage": 84000, "driving_habits": "Highway",
            "documents": [{"id": "doc1", "name": "Title", "url": "https://example.com/title.pdf"}],
            **fields,
        })
        return str(vehicle_id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        async def call(method, path, uid="owner-a", **kwargs):
            headers = {"Authorization": f"Bearer fixture-{uid}"} if uid else {}
            return await client.request(method, f"/api/community{path}", headers=headers, **kwargs)

        async def create(uid="owner-a", **fields):
            payload = {"title": "Squealing brakes", "body": "Noise when stopping.", "category": "brakes", **fields}
            return await call("POST", "/posts", uid, json=payload)

        yield database, call, create, add_vehicle, profiles


@pytest.mark.asyncio
async def test_authentication_required(community_api):
    _, call, create, _, _ = community_api
    post_id = str(ObjectId())
    assert (await create(uid=None)).status_code == 401
    assert (await call("GET", "/posts", uid=None)).status_code == 401
    assert (await call("GET", f"/posts/{post_id}", uid=None)).status_code == 401
    assert (await call("DELETE", f"/posts/{post_id}", uid=None)).status_code == 401


@pytest.mark.asyncio
async def test_create_post_stores_token_identity_and_hides_it(community_api):
    db, _, create, _, _ = community_api
    response = await create(title="  Squealing brakes  ", body="\n  Noise when stopping.  \n")
    assert response.status_code == 201, response.text
    post = response.json()["post"]
    assert set(post) == {
        "id", "author_name", "title", "body", "category", "vehicle", "vote_count", "comment_count",
        "solved", "accepted_comment_id", "created_at", "updated_at", "is_mine", "can_mark_solution",
        "viewer_has_voted",
    }
    assert post["title"] == "Squealing brakes" and post["body"] == "Noise when stopping."
    assert post["author_name"] == "Jason M."
    assert post["category"] == "brakes" and post["vehicle"] is None
    assert (post["vote_count"], post["comment_count"], post["solved"], post["accepted_comment_id"]) == (0, 0, False, None)
    assert post["created_at"] == post["updated_at"] and post["is_mine"] is True
    assert "owner-a" not in response.text and "example.com" not in response.text

    stored = await db["community_posts"].find_one({"_id": ObjectId(post["id"])})
    assert stored["author_id"] == "owner-a" and stored["vehicle_id"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("field", ["author_id", "author_name", "vote_count", "solved", "vehicle", "created_at"])
async def test_client_cannot_supply_server_fields(community_api, field):
    db, _, create, _, _ = community_api
    response = await create(**{field: "owner-b"})
    assert response.status_code == 422
    assert await db["community_posts"].count_documents({}) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("profile, expected", [
    (None, "MotorMate Member"),
    ({}, "MotorMate Member"),
    ({"email": "someone@example.com"}, "MotorMate Member"),
    ({"firstName": "  ", "lastName": "Smith"}, "MotorMate Member"),
    ({"firstName": 7, "lastName": "Smith"}, "MotorMate Member"),
    ({"firstName": "me@example.com"}, "MotorMate Member"),
    ({"firstName": "Ana"}, "Ana"),
    ({"firstName": " Mary  Ann ", "lastName": " lopez"}, "Mary Ann L."),
])
async def test_author_name_from_profile(community_api, profile, expected):
    _, _, create, _, profiles = community_api
    profiles["owner-b"] = profile
    response = await create(uid="owner-b")
    assert response.status_code == 201, response.text
    assert response.json()["post"]["author_name"] == expected


@pytest.mark.asyncio
async def test_failed_name_lookup_falls_back(community_api, monkeypatch):
    _, _, create, _, _ = community_api

    def broken(uid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(community, "load_user_profile", broken)
    response = await create()
    assert response.status_code == 201, response.text
    assert response.json()["post"]["author_name"] == "MotorMate Member"


@pytest.mark.asyncio
@pytest.mark.parametrize("fields", [
    {"title": "Hey"}, {"title": "   Hey   "}, {"title": "x" * 151}, {"title": "     "}, {"title": 12345},
    {"title": None}, {"body": ""}, {"body": "   \n  "}, {"body": "x" * 5001}, {"body": ["text"]},
    {"category": "Brakes"}, {"category": "random"}, {"category": None}, {"vehicle_id": 123},
])
async def test_validation(community_api, fields):
    db, _, create, _, _ = community_api
    assert (await create(**fields)).status_code == 422
    assert await db["community_posts"].count_documents({}) == 0


@pytest.mark.asyncio
async def test_length_limits_apply_after_trimming(community_api):
    _, _, create, _, _ = community_api
    response = await create(title="  " + "t" * 150 + "  ", body="  " + "b" * 5000 + "  ")
    assert response.status_code == 201, response.text
    assert (await create(title="  Brake  ")).json()["post"]["title"] == "Brake"


@pytest.mark.asyncio
@pytest.mark.parametrize("fields", [
    {"body": "Email me at owner@example.com"},
    {"body": "Call 631-555-0100 if you know"},
    {"body": f"My VIN is {VIN}"},
    {"title": "Contact owner@example.com"},
    {"title": f"VIN {VIN.lower()} problem"},
])
async def test_private_text_rejected(community_api, fields):
    db, _, create, _, _ = community_api
    response = await create(**fields)
    assert response.status_code == 422
    assert "community posts" in response.text
    assert await db["community_posts"].count_documents({}) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("category", [
    "general", "engine", "brakes", "electrical", "maintenance", "tires_wheels", "modifications",
])
async def test_allowed_categories(community_api, category):
    _, _, create, _, _ = community_api
    response = await create(category=category)
    assert response.status_code == 201, response.text
    assert response.json()["post"]["category"] == category


@pytest.mark.asyncio
async def test_post_with_owned_vehicle_snapshot(community_api):
    db, _, create, add_vehicle, _ = community_api
    vehicle_id = await add_vehicle()
    response = await create(vehicle_id=vehicle_id)
    assert response.status_code == 201, response.text
    post = response.json()["post"]
    assert post["vehicle"] == {"year": 2018, "make": "Honda", "model": "Civic", "mileage": 84000}
    for private in (vehicle_id, VIN, "Highway", "title.pdf", "owner-a"):
        assert private not in response.text

    stored = await db["community_posts"].find_one({"_id": ObjectId(post["id"])})
    assert stored["vehicle_id"] == vehicle_id
    assert stored["vehicle"] == post["vehicle"]
    assert VIN not in str(stored)


@pytest.mark.asyncio
async def test_legacy_vehicle_fields_are_snapshotted(community_api):
    _, _, create, add_vehicle, _ = community_api
    vehicle_id = await add_vehicle(
        make=None, model=None, year=None, current_mileage=None,
        Make="TOYOTA", Model="Camry", ModelYear="2012", current_milage=150000,
    )
    response = await create(vehicle_id=vehicle_id)
    assert response.status_code == 201, response.text
    assert response.json()["post"]["vehicle"] == {"year": 2012, "make": "TOYOTA", "model": "Camry", "mileage": 150000}


@pytest.mark.asyncio
async def test_vehicle_must_be_valid_and_owned(community_api):
    db, _, create, add_vehicle, _ = community_api
    other_vehicle = await add_vehicle(owner="owner-b")
    assert (await create(vehicle_id="not-an-object-id")).status_code == 400
    assert (await create(vehicle_id="")).status_code == 400
    assert (await create(vehicle_id=str(ObjectId()))).status_code == 404
    response = await create(vehicle_id=other_vehicle)
    assert response.status_code == 404
    assert response.json()["detail"] == "Vehicle not found in your garage."
    assert await db["community_posts"].count_documents({}) == 0
    assert (await create(uid="owner-b", vehicle_id=other_vehicle)).status_code == 201


@pytest.mark.asyncio
async def test_list_newest_first_with_pagination(community_api):
    db, call, create, _, _ = community_api
    ids = []
    for index in range(3):
        response = await create(uid="owner-a" if index != 1 else "owner-b", title=f"Post number {index}")
        ids.append(response.json()["post"]["id"])
    # Equal timestamps still sort newest-first by _id.
    await db["community_posts"].update_many({}, {"$set": {"created_at": "2026-12-05T00:00:00+00:00"}})

    response = await call("GET", "/posts")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["count"] == 3 and (data["offset"], data["limit"]) == (0, 20)
    assert [post["id"] for post in data["results"]] == ids[::-1]
    assert [post["is_mine"] for post in data["results"]] == [True, False, True]
    assert "owner-a" not in response.text and "owner-b" not in response.text
    for post in data["results"]:
        assert not {"_id", "author_id", "vehicle_id"} & set(post)

    page = (await call("GET", "/posts?offset=1&limit=1")).json()
    assert page["count"] == 3 and [post["id"] for post in page["results"]] == [ids[1]]
    for query in ("limit=0", "limit=51", "offset=-1"):
        assert (await call("GET", f"/posts?{query}")).status_code == 422


@pytest.mark.asyncio
async def test_get_one_post(community_api):
    _, call, create, add_vehicle, _ = community_api
    vehicle_id = await add_vehicle()
    first = (await create(title="First problem")).json()["post"]
    second = (await create(title="Second problem", vehicle_id=vehicle_id)).json()["post"]

    response = await call("GET", f"/posts/{second['id']}")
    assert response.status_code == 200, response.text
    assert response.json()["post"] == second
    assert vehicle_id not in response.text
    other_view = (await call("GET", f"/posts/{first['id']}", uid="owner-b")).json()["post"]
    assert other_view["title"] == "First problem" and other_view["is_mine"] is False
    assert (await call("GET", "/posts/not-an-object-id")).status_code == 400
    assert (await call("GET", f"/posts/{ObjectId()}")).status_code == 404


@pytest.mark.asyncio
async def test_only_author_can_delete(community_api):
    db, call, create, _, _ = community_api
    post_id = (await create()).json()["post"]["id"]

    wrong_owner = await call("DELETE", f"/posts/{post_id}", uid="owner-b")
    missing = await call("DELETE", f"/posts/{ObjectId()}", uid="owner-b")
    assert wrong_owner.status_code == missing.status_code == 404
    assert wrong_owner.json() == missing.json()
    assert await db["community_posts"].count_documents({}) == 1
    assert (await call("DELETE", "/posts/not-an-object-id")).status_code == 400

    response = await call("DELETE", f"/posts/{post_id}")
    assert response.status_code == 200, response.text
    assert response.json() == {"message": "Post deleted.", "post_id": post_id}
    assert (await call("GET", f"/posts/{post_id}")).status_code == 404
    assert (await call("DELETE", f"/posts/{post_id}")).status_code == 404


@pytest.mark.asyncio
async def test_account_deletion_removes_authored_posts(community_api, monkeypatch):
    db, call, create, _, _ = community_api
    for uid in ("owner-a", "owner-a", "owner-b"):
        assert (await create(uid=uid)).status_code == 201
    monkeypatch.setattr(account_deletion, "remove_firebase_records", lambda uid: None)
    await account_deletion.process_deletion(db, "owner-a")
    assert await db["community_posts"].count_documents({"author_id": "owner-a"}) == 0
    assert await db["community_posts"].count_documents({"author_id": "owner-b"}) == 1
    assert (await call("GET", "/posts", uid="owner-b")).json()["count"] == 1
