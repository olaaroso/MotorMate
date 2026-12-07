"""Community comments and upvotes, reusing the post tests' Firebase fixture."""
import asyncio

import pytest
from bson import ObjectId

from app.services import account_deletion
from app.tests.test_community_posts import VIN, community_api  # noqa: F401  (pytest fixture)

COMMENT_KEYS = {"id", "author_name", "body", "vote_count", "created_at", "is_mine", "is_solution", "viewer_has_voted"}


async def new_post(create, uid="owner-a"):
    response = await create(uid=uid)
    assert response.status_code == 201, response.text
    return response.json()["post"]["id"]


def commenter(call):
    async def comment(post_id, uid="owner-b", body="Check the brake pads first."):
        return await call("POST", f"/posts/{post_id}/comments", uid, json={"body": body})
    return comment


async def post_counts(db, post_id):
    post = await db["community_posts"].find_one({"_id": ObjectId(post_id)})
    return post["comment_count"], post["vote_count"]


# ---------------------------------------------------------------- comments

@pytest.mark.asyncio
async def test_create_comment_uses_token_identity(community_api):
    db, call, create, _, _ = community_api
    comment = commenter(call)
    post_id = await new_post(create)

    response = await comment(post_id, body="  \n Check the brake pads first.  ")
    assert response.status_code == 201, response.text
    data = response.json()["comment"]
    assert set(data) == COMMENT_KEYS
    assert data["body"] == "Check the brake pads first."
    assert data["author_name"] == "MotorMate Member"
    assert (data["vote_count"], data["is_mine"], data["viewer_has_voted"]) == (0, True, False)
    assert "owner-b" not in response.text

    own = (await comment(post_id, uid="owner-a")).json()["comment"]
    assert own["author_name"] == "Jason M."

    stored = await db["community_comments"].find_one({"_id": ObjectId(data["id"])})
    assert stored["author_id"] == "owner-b" and stored["post_id"] == post_id
    assert await post_counts(db, post_id) == (2, 0)
    assert (await call("GET", f"/posts/{post_id}")).json()["post"]["comment_count"] == 2


@pytest.mark.asyncio
async def test_comment_requires_authentication(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    assert (await commenter(call)(post_id, uid=None)).status_code == 401
    assert (await call("GET", f"/posts/{post_id}/comments", uid=None)).status_code == 401
    assert (await call("DELETE", f"/comments/{ObjectId()}", uid=None)).status_code == 401
    assert await post_counts(db, post_id) == (0, 0)


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", [
    {"body": ""}, {"body": "   \n "}, {"body": "x" * 3001}, {"body": 123}, {"body": None}, {},
    {"body": "Great tip", "author_id": "owner-a"}, {"body": "Great tip", "author_name": "Admin"},
    {"body": "Great tip", "vote_count": 99}, {"body": "Email me at me@example.com"},
    {"body": "Call 631-555-0100"}, {"body": f"My VIN is {VIN}"},
])
async def test_comment_validation(community_api, payload):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    response = await call("POST", f"/posts/{post_id}/comments", "owner-b", json=payload)
    assert response.status_code == 422
    assert await db["community_comments"].count_documents({}) == 0
    assert await post_counts(db, post_id) == (0, 0)


@pytest.mark.asyncio
async def test_comment_length_after_trimming_and_pii_message(community_api):
    _, call, create, _, _ = community_api
    comment = commenter(call)
    post_id = await new_post(create)
    assert (await comment(post_id, body="  " + "x" * 3000 + "  ")).status_code == 201
    response = await comment(post_id, body="reach me at me@example.com")
    assert response.status_code == 422 and "community comments" in response.text


@pytest.mark.asyncio
async def test_comment_requires_existing_post(community_api):
    db, call, _, _, _ = community_api
    comment = commenter(call)
    assert (await comment(str(ObjectId()))).status_code == 404
    assert (await comment("not-an-object-id")).status_code == 400
    assert (await call("GET", f"/posts/{ObjectId()}/comments")).status_code == 404
    assert (await call("GET", "/posts/not-an-object-id/comments")).status_code == 400
    assert await db["community_comments"].count_documents({}) == 0


@pytest.mark.asyncio
async def test_comments_load_oldest_first_with_pagination(community_api):
    db, call, create, _, _ = community_api
    comment = commenter(call)
    post_id = await new_post(create)
    other_post = await new_post(create)
    await comment(other_post, body="Different thread")
    ids = []
    for index, uid in enumerate(("owner-b", "owner-a", "owner-b")):
        ids.append((await comment(post_id, uid=uid, body=f"Comment {index}")).json()["comment"]["id"])
    # Equal timestamps still sort oldest-first by _id.
    await db["community_comments"].update_many({}, {"$set": {"created_at": "2026-12-07T00:00:00+00:00"}})

    response = await call("GET", f"/posts/{post_id}/comments", "owner-b")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["count"] == 3 and (data["offset"], data["limit"]) == (0, 50)
    assert [item["id"] for item in data["results"]] == ids
    assert [item["is_mine"] for item in data["results"]] == [True, False, True]
    for item in data["results"]:
        assert set(item) == COMMENT_KEYS
    assert "owner-a" not in response.text and "owner-b" not in response.text

    page = (await call("GET", f"/posts/{post_id}/comments?offset=1&limit=1")).json()
    assert page["count"] == 3 and [item["id"] for item in page["results"]] == [ids[1]]
    for query in ("limit=0", "limit=101", "offset=-1"):
        assert (await call("GET", f"/posts/{post_id}/comments?{query}")).status_code == 422


@pytest.mark.asyncio
async def test_only_author_can_delete_comment(community_api):
    db, call, create, _, _ = community_api
    comment = commenter(call)
    post_id = await new_post(create)
    comment_id = (await comment(post_id)).json()["comment"]["id"]
    await comment(post_id, uid="owner-a")
    assert await post_counts(db, post_id) == (2, 0)

    # The post author cannot delete someone else's comment either.
    wrong_owner = await call("DELETE", f"/comments/{comment_id}", "owner-a")
    missing = await call("DELETE", f"/comments/{ObjectId()}", "owner-a")
    assert wrong_owner.status_code == missing.status_code == 404
    assert wrong_owner.json() == missing.json()
    assert (await call("DELETE", "/comments/not-an-object-id")).status_code == 400
    assert await db["community_comments"].count_documents({}) == 2

    response = await call("DELETE", f"/comments/{comment_id}", "owner-b")
    assert response.status_code == 200, response.text
    assert response.json() == {"message": "Comment deleted.", "comment_id": comment_id}
    assert await post_counts(db, post_id) == (1, 0)
    remaining = (await call("GET", f"/posts/{post_id}/comments")).json()["results"]
    assert comment_id not in [item["id"] for item in remaining]
    assert (await call("DELETE", f"/comments/{comment_id}", "owner-b")).status_code == 404
    assert await post_counts(db, post_id) == (1, 0)


@pytest.mark.asyncio
async def test_comment_count_never_negative(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    comment_id = (await commenter(call)(post_id)).json()["comment"]["id"]
    await db["community_posts"].update_one({"_id": ObjectId(post_id)}, {"$set": {"comment_count": 0}})
    assert (await call("DELETE", f"/comments/{comment_id}", "owner-b")).status_code == 200
    assert await post_counts(db, post_id) == (0, 0)


# ---------------------------------------------------------------- votes

@pytest.mark.asyncio
async def test_post_upvotes_are_one_per_user(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    vote = f"/posts/{post_id}/vote"

    first = await call("PUT", vote, "owner-b")
    assert first.status_code == 200, first.text
    assert first.json() == {"vote_count": 1, "viewer_has_voted": True}
    assert "owner-b" not in first.text
    assert (await call("PUT", vote, "owner-b")).json() == {"vote_count": 1, "viewer_has_voted": True}
    repeated = await asyncio.gather(*(call("PUT", vote, "owner-b") for _ in range(5)))
    assert {response.json()["vote_count"] for response in repeated} == {1}
    assert await post_counts(db, post_id) == (0, 1)

    assert (await call("PUT", vote, "owner-c")).json() == {"vote_count": 2, "viewer_has_voted": True}
    assert (await call("PUT", vote, "owner-a")).json()["vote_count"] == 3
    assert await db["community_votes"].count_documents({"target_id": post_id}) == 3

    removed = await call("DELETE", vote, "owner-b")
    assert removed.json() == {"vote_count": 2, "viewer_has_voted": False}
    assert (await call("DELETE", vote, "owner-b")).json() == {"vote_count": 2, "viewer_has_voted": False}
    assert (await call("DELETE", vote, "owner-d")).json()["vote_count"] == 2
    assert await post_counts(db, post_id) == (0, 2)


@pytest.mark.asyncio
async def test_viewer_has_voted_on_posts(community_api):
    _, call, create, _, _ = community_api
    voted_post = await new_post(create)
    other_post = await new_post(create)
    await call("PUT", f"/posts/{voted_post}/vote", "owner-b")

    feed = await call("GET", "/posts", "owner-b")
    flags = {post["id"]: post["viewer_has_voted"] for post in feed.json()["results"]}
    assert flags == {voted_post: True, other_post: False}
    assert "owner-b" not in feed.text
    assert (await call("GET", f"/posts/{voted_post}", "owner-b")).json()["post"]["viewer_has_voted"] is True
    author_view = (await call("GET", f"/posts/{voted_post}", "owner-a")).json()["post"]
    assert author_view["viewer_has_voted"] is False and author_view["vote_count"] == 1


@pytest.mark.asyncio
async def test_post_vote_count_never_negative(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    await call("PUT", f"/posts/{post_id}/vote", "owner-b")
    await db["community_posts"].update_one({"_id": ObjectId(post_id)}, {"$set": {"vote_count": 0}})
    assert (await call("DELETE", f"/posts/{post_id}/vote", "owner-b")).json()["vote_count"] == 0
    assert (await call("DELETE", f"/posts/{post_id}/vote", "owner-c")).json()["vote_count"] == 0


@pytest.mark.asyncio
async def test_comment_upvotes(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    comment_id = (await commenter(call)(post_id)).json()["comment"]["id"]
    other_id = (await commenter(call)(post_id, uid="owner-a")).json()["comment"]["id"]
    vote = f"/comments/{comment_id}/vote"

    assert (await call("PUT", vote, "owner-a")).json() == {"vote_count": 1, "viewer_has_voted": True}
    assert (await call("PUT", vote, "owner-a")).json() == {"vote_count": 1, "viewer_has_voted": True}
    assert (await call("PUT", vote, "owner-c")).json()["vote_count"] == 2
    # Voting on a comment never touches the post's own vote count.
    assert await post_counts(db, post_id) == (2, 0)

    response = await call("GET", f"/posts/{post_id}/comments", "owner-a")
    listed = {item["id"]: (item["vote_count"], item["viewer_has_voted"]) for item in response.json()["results"]}
    assert listed == {comment_id: (2, True), other_id: (0, False)}
    assert "owner-c" not in response.text

    assert (await call("DELETE", vote, "owner-a")).json() == {"vote_count": 1, "viewer_has_voted": False}
    assert (await call("DELETE", vote, "owner-a")).json()["vote_count"] == 1
    assert (await call("GET", f"/posts/{post_id}/comments", "owner-a")).json()["results"][0]["viewer_has_voted"] is False


@pytest.mark.asyncio
async def test_vote_target_validation(community_api):
    db, call, _, _, _ = community_api
    assert (await call("PUT", f"/posts/{ObjectId()}/vote", uid=None)).status_code == 401
    assert (await call("PUT", f"/posts/{ObjectId()}/vote")).status_code == 404
    assert (await call("PUT", "/posts/not-an-object-id/vote")).status_code == 400
    assert (await call("PUT", f"/comments/{ObjectId()}/vote")).status_code == 404
    assert (await call("DELETE", "/comments/not-an-object-id/vote")).status_code == 400
    assert await db["community_votes"].count_documents({}) == 0


# ---------------------------------------------------------------- cleanup

@pytest.mark.asyncio
async def test_deleting_comment_removes_its_votes(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    comment_id = (await commenter(call)(post_id)).json()["comment"]["id"]
    for uid in ("owner-a", "owner-c"):
        await call("PUT", f"/comments/{comment_id}/vote", uid)
    await call("PUT", f"/posts/{post_id}/vote", "owner-b")
    assert (await call("DELETE", f"/comments/{comment_id}", "owner-b")).status_code == 200
    assert await db["community_votes"].count_documents({"target_type": "comment"}) == 0
    assert await db["community_votes"].count_documents({"target_type": "post"}) == 1


@pytest.mark.asyncio
async def test_deleting_post_removes_comments_and_votes(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    kept_post = await new_post(create)
    comment_id = (await commenter(call)(post_id)).json()["comment"]["id"]
    kept_comment = (await commenter(call)(kept_post)).json()["comment"]["id"]
    await call("PUT", f"/posts/{post_id}/vote", "owner-b")
    await call("PUT", f"/comments/{comment_id}/vote", "owner-a")
    await call("PUT", f"/comments/{kept_comment}/vote", "owner-a")

    assert (await call("DELETE", f"/posts/{post_id}")).status_code == 200
    assert await db["community_comments"].count_documents({"post_id": post_id}) == 0
    assert await db["community_votes"].count_documents({"target_id": {"$in": [post_id, comment_id]}}) == 0
    assert await db["community_comments"].count_documents({"post_id": kept_post}) == 1
    assert await db["community_votes"].count_documents({"target_id": kept_comment}) == 1


@pytest.mark.asyncio
async def test_account_deletion_removes_comments_and_votes(community_api, monkeypatch):
    db, call, create, _, _ = community_api
    comment = commenter(call)
    own_post = await new_post(create, uid="owner-a")
    other_post = await new_post(create, uid="owner-b")

    reply_on_own = (await comment(own_post, uid="owner-b")).json()["comment"]["id"]
    await call("PUT", f"/posts/{own_post}/vote", "owner-b")
    await call("PUT", f"/comments/{reply_on_own}/vote", "owner-c")

    mine = (await comment(other_post, uid="owner-a")).json()["comment"]["id"]
    theirs = (await comment(other_post, uid="owner-b")).json()["comment"]["id"]
    await call("PUT", f"/comments/{mine}/vote", "owner-b")
    await call("PUT", f"/posts/{other_post}/vote", "owner-a")
    await call("PUT", f"/posts/{other_post}/vote", "owner-c")
    await call("PUT", f"/comments/{theirs}/vote", "owner-a")
    assert await post_counts(db, other_post) == (2, 2)

    monkeypatch.setattr(account_deletion, "remove_firebase_records", lambda uid: None)
    await account_deletion.process_deletion(db, "owner-a")

    assert await db["community_posts"].count_documents({"author_id": "owner-a"}) == 0
    assert await db["community_comments"].count_documents({"author_id": "owner-a"}) == 0
    assert await db["community_comments"].count_documents({"post_id": own_post}) == 0
    assert await db["community_votes"].count_documents({"user_id": "owner-a"}) == 0
    assert await db["community_votes"].count_documents({"target_id": {"$in": [own_post, reply_on_own, mine]}}) == 0

    assert await post_counts(db, other_post) == (1, 1)
    remaining = (await call("GET", f"/posts/{other_post}/comments", "owner-b")).json()["results"]
    assert [(item["id"], item["vote_count"]) for item in remaining] == [(theirs, 0)]
    assert await db["community_votes"].count_documents({"user_id": "owner-c", "target_id": other_post}) == 1
