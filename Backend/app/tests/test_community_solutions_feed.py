"""Community solutions plus feed filtering, search and sorting."""
import pytest
from bson import ObjectId

from app.services import account_deletion
from app.tests.test_community_posts import community_api  # noqa: F401  (pytest fixture)


async def new_post(create, uid="owner-a", **fields):
    response = await create(uid=uid, **fields)
    assert response.status_code == 201, response.text
    return response.json()["post"]["id"]


async def new_comment(call, post_id, uid="owner-b", body="Replace the brake pads."):
    response = await call("POST", f"/posts/{post_id}/comments", uid, json={"body": body})
    assert response.status_code == 201, response.text
    return response.json()["comment"]["id"]


def solution(call):
    async def mark(post_id, comment_id, uid="owner-a"):
        return await call("PUT", f"/posts/{post_id}/solution", uid, json={"comment_id": comment_id})
    return mark


async def stored_solution(db, post_id):
    post = await db["community_posts"].find_one({"_id": ObjectId(post_id)})
    return post["solved"], post["accepted_comment_id"]


# ---------------------------------------------------------------- solutions

@pytest.mark.asyncio
async def test_author_marks_and_clears_solution(community_api):
    db, call, create, _, _ = community_api
    mark = solution(call)
    post_id = await new_post(create)
    first = await new_comment(call, post_id)
    second = await new_comment(call, post_id, uid="owner-c", body="Check the rotors too.")

    response = await mark(post_id, first)
    assert response.status_code == 200, response.text
    post = response.json()["post"]
    assert (post["solved"], post["accepted_comment_id"]) == (True, first)
    assert post["can_mark_solution"] is True and post["is_mine"] is True
    assert "owner-a" not in response.text and "author_id" not in post
    assert await stored_solution(db, post_id) == (True, first)

    viewer = (await call("GET", f"/posts/{post_id}", "owner-b")).json()["post"]
    assert (viewer["solved"], viewer["accepted_comment_id"], viewer["can_mark_solution"]) == (True, first, False)

    # Marking another comment replaces the previous solution.
    assert (await mark(post_id, second)).json()["post"]["accepted_comment_id"] == second
    assert await stored_solution(db, post_id) == (True, second)

    cleared = await call("DELETE", f"/posts/{post_id}/solution", "owner-a")
    assert cleared.status_code == 200, cleared.text
    assert (cleared.json()["post"]["solved"], cleared.json()["post"]["accepted_comment_id"]) == (False, None)
    assert await stored_solution(db, post_id) == (False, None)
    assert (await call("DELETE", f"/posts/{post_id}/solution", "owner-a")).status_code == 200


@pytest.mark.asyncio
async def test_only_post_author_manages_solution(community_api):
    db, call, create, _, _ = community_api
    mark = solution(call)
    post_id = await new_post(create)
    comment_id = await new_comment(call, post_id)

    # Not even the comment's own author can accept it.
    assert (await mark(post_id, comment_id, uid="owner-b")).status_code == 403
    assert (await mark(post_id, comment_id, uid=None)).status_code == 401
    assert await stored_solution(db, post_id) == (False, None)

    assert (await mark(post_id, comment_id)).status_code == 200
    assert (await call("DELETE", f"/posts/{post_id}/solution", "owner-b")).status_code == 403
    assert await stored_solution(db, post_id) == (True, comment_id)


@pytest.mark.asyncio
async def test_solution_comment_must_belong_to_post(community_api):
    db, call, create, _, _ = community_api
    mark = solution(call)
    post_id = await new_post(create)
    other_post = await new_post(create)
    other_comment = await new_comment(call, other_post)

    assert (await mark(post_id, other_comment)).status_code == 404
    assert (await mark(post_id, str(ObjectId()))).status_code == 404
    assert (await mark(post_id, "not-an-object-id")).status_code == 400
    assert (await mark(str(ObjectId()), other_comment)).status_code == 404
    assert (await mark("bad-id", other_comment)).status_code == 400
    response = await call("PUT", f"/posts/{post_id}/solution", "owner-a", json={"comment_id": other_comment, "solved": False})
    assert response.status_code == 422
    assert (await call("PUT", f"/posts/{post_id}/solution", "owner-a", json={})).status_code == 422
    assert await stored_solution(db, post_id) == (False, None)


@pytest.mark.asyncio
async def test_comments_report_solution(community_api):
    _, call, create, _, _ = community_api
    post_id = await new_post(create)
    comment_ids = [await new_comment(call, post_id, body=f"Idea number {i}") for i in range(3)]
    await solution(call)(post_id, comment_ids[2])

    data = (await call("GET", f"/posts/{post_id}/comments?limit=1", "owner-b")).json()
    # The accepted comment is returned for pinning even when it is not on this page.
    assert [item["id"] for item in data["results"]] == [comment_ids[0]]
    assert data["results"][0]["is_solution"] is False
    assert data["solution"]["id"] == comment_ids[2] and data["solution"]["is_solution"] is True
    assert data["solution"]["is_mine"] is True

    full = (await call("GET", f"/posts/{post_id}/comments")).json()
    assert [item["is_solution"] for item in full["results"]] == [False, False, True]
    assert "owner-b" not in str(full)

    await call("DELETE", f"/posts/{post_id}/solution", "owner-a")
    assert (await call("GET", f"/posts/{post_id}/comments")).json()["solution"] is None


@pytest.mark.asyncio
async def test_deleting_accepted_comment_clears_solution(community_api):
    db, call, create, _, _ = community_api
    post_id = await new_post(create)
    accepted = await new_comment(call, post_id)
    other = await new_comment(call, post_id, uid="owner-c")
    await solution(call)(post_id, accepted)

    assert (await call("DELETE", f"/comments/{other}", "owner-c")).status_code == 200
    assert await stored_solution(db, post_id) == (True, accepted)

    assert (await call("DELETE", f"/comments/{accepted}", "owner-b")).status_code == 200
    assert await stored_solution(db, post_id) == (False, None)
    assert (await call("GET", f"/posts/{post_id}/comments")).json()["solution"] is None


@pytest.mark.asyncio
async def test_account_deletion_clears_accepted_comment(community_api, monkeypatch):
    db, call, create, _, _ = community_api
    post_id = await new_post(create, uid="owner-b")
    accepted = await new_comment(call, post_id, uid="owner-a")
    await solution(call)(post_id, accepted, uid="owner-b")
    monkeypatch.setattr(account_deletion, "remove_firebase_records", lambda uid: None)
    await account_deletion.process_deletion(db, "owner-a")
    assert await stored_solution(db, post_id) == (False, None)


# ---------------------------------------------------------------- feed filters

async def feed(call, query="", uid="owner-a"):
    response = await call("GET", f"/posts{query}", uid)
    assert response.status_code == 200, response.text
    return response.json()


def titles(data):
    return [post["title"] for post in data["results"]]


@pytest.mark.asyncio
async def test_category_and_status_filters(community_api):
    _, call, create, _, _ = community_api
    brakes = await new_post(create, title="Brake squeal", category="brakes")
    await new_post(create, title="Battery drain", category="electrical")
    await new_post(create, title="Rotor warp", category="brakes")
    await solution(call)(brakes, await new_comment(call, brakes))

    assert titles(await feed(call, "?category=brakes")) == ["Rotor warp", "Brake squeal"]
    assert titles(await feed(call, "?category=engine")) == []

    solved = await feed(call, "?status=solved")
    assert titles(solved) == ["Brake squeal"] and solved["count"] == 1
    assert titles(await feed(call, "?status=unsolved")) == ["Rotor warp", "Battery drain"]
    assert titles(await feed(call, "?status=unsolved&category=brakes")) == ["Rotor warp"]
    assert (await feed(call))["count"] == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("query", [
    "?category=Brakes", "?category=other", "?status=answered", "?status=", "?sort=random",
    "?sort=", "?q=" + "x" * 101,
])
async def test_invalid_feed_parameters(community_api, query):
    _, call, _, _, _ = community_api
    assert (await call("GET", f"/posts{query}")).status_code == 422


@pytest.mark.asyncio
async def test_search_title_and_body_case_insensitive(community_api):
    _, call, create, _, _ = community_api
    await new_post(create, title="Grinding brakes", body="Noise at low speed.")
    await new_post(create, title="Dead battery", body="Car will not start after the BRAKE light came on.")
    await new_post(create, title="Oil leak", body="Drips under the engine.")

    assert titles(await feed(call, "?q=grinding")) == ["Grinding brakes"]
    assert titles(await feed(call, "?q=drips")) == ["Oil leak"]
    assert titles(await feed(call, "?q=brake")) == ["Dead battery", "Grinding brakes"]
    assert titles(await feed(call, "?q=BrAkE")) == ["Dead battery", "Grinding brakes"]
    assert titles(await feed(call, "?q=transmission")) == []
    assert (await feed(call, "?q=%20%20"))["count"] == 3
    assert titles(await feed(call, "?q=brake&category=brakes")) == ["Dead battery", "Grinding brakes"]
    assert titles(await feed(call, "?q=brake&category=electrical")) == []


@pytest.mark.asyncio
async def test_search_escapes_regex_characters(community_api):
    _, call, create, _, _ = community_api
    await new_post(create, title="Fuse (15A) keeps blowing", body="Which fuse? [help]")
    await new_post(create, title="Fuse 15A ok", body="Works fine.")
    await new_post(create, title="Anything at all", body="Plain text.")

    assert titles(await feed(call, "?q=(15A)")) == ["Fuse (15A) keeps blowing"]
    assert titles(await feed(call, "?q=%5Bhelp%5D")) == ["Fuse (15A) keeps blowing"]
    assert titles(await feed(call, "?q=.*")) == []
    assert titles(await feed(call, "?q=Fuse%20.%2A")) == []
    assert titles(await feed(call, "?q=%5E")) == []


@pytest.mark.asyncio
async def test_sorting(community_api):
    db, call, create, _, _ = community_api
    ids = {}
    for name in ("first", "second", "third", "fourth"):
        ids[name] = await new_post(create, title=f"Post {name}")
    stamps = {"first": "2026-12-01", "second": "2026-12-02", "third": "2026-12-03", "fourth": "2026-12-04"}
    votes = {"first": 2, "second": 5, "third": 2, "fourth": 0}
    for name, post_id in ids.items():
        await db["community_posts"].update_one({"_id": ObjectId(post_id)}, {"$set": {
            "created_at": f"{stamps[name]}T00:00:00+00:00", "vote_count": votes[name],
        }})

    newest = ["Post fourth", "Post third", "Post second", "Post first"]
    assert titles(await feed(call)) == newest
    assert titles(await feed(call, "?sort=new")) == newest
    assert titles(await feed(call, "?sort=oldest")) == newest[::-1]
    # Ties on votes fall back to newest first.
    assert titles(await feed(call, "?sort=top")) == ["Post second", "Post third", "Post first", "Post fourth"]


@pytest.mark.asyncio
async def test_pagination_with_filters(community_api):
    db, call, create, _, _ = community_api
    for index in range(5):
        await new_post(create, title=f"Brake issue {index}", category="brakes")
    await new_post(create, title="Engine issue", category="engine")

    first = await feed(call, "?category=brakes&q=issue&limit=2")
    second = await feed(call, "?category=brakes&q=issue&limit=2&offset=2")
    third = await feed(call, "?category=brakes&q=issue&limit=2&offset=4")
    assert first["count"] == second["count"] == third["count"] == 5
    seen = titles(first) + titles(second) + titles(third)
    assert seen == [f"Brake issue {index}" for index in range(4, -1, -1)]

    top = await feed(call, "?sort=top&status=unsolved&limit=3&offset=3")
    assert top["count"] == 6 and len(top["results"]) == 3
