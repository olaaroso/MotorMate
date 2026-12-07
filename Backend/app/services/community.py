"""Community posts, comments and upvotes: validation, public author names, Garage snapshots and serialization."""
import logging
import re
from datetime import datetime, timezone
from typing import Annotated, Literal, Optional

from bson import ObjectId
from fastapi.concurrency import run_in_threadpool
from firebase_admin import firestore
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator
from pymongo.errors import DuplicateKeyError

from app.core.firebase_auth import _firebase_app
from app.services.private_text import contains_private_text

logger = logging.getLogger("vehicle_api")

POSTS_COLLECTION = "community_posts"
COMMENTS_COLLECTION = "community_comments"
VOTES_COLLECTION = "community_votes"
VOTE_TARGETS = {"post": POSTS_COLLECTION, "comment": COMMENTS_COLLECTION}
VoteTarget = Literal["post", "comment"]
FeedStatus = Literal["solved", "unsolved"]
FeedSort = Literal["new", "top", "oldest"]
MAX_SEARCH_LENGTH = 100
FEED_SORTS = {
    "new": [("created_at", -1), ("_id", -1)],
    "top": [("vote_count", -1), ("created_at", -1), ("_id", -1)],
    "oldest": [("created_at", 1), ("_id", 1)],
}
FALLBACK_AUTHOR_NAME = "MotorMate Member"
MAX_FIRST_NAME_LENGTH = 40
VEHICLE_SNAPSHOT_FIELDS = ("year", "make", "model", "mileage")
PUBLIC_POST_FIELDS = (
    "author_name", "title", "body", "category", "vote_count", "comment_count",
    "solved", "accepted_comment_id", "created_at", "updated_at",
)

CommunityCategory = Literal[
    "general", "engine", "brakes", "electrical", "maintenance", "tires_wheels", "modifications",
]


class CommunityPostCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=150, strict=True)]
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000, strict=True)]
    category: CommunityCategory
    vehicle_id: Optional[Annotated[str, StringConstraints(strict=True)]] = None

    @field_validator("title", "body")
    @classmethod
    def reject_private_text(cls, value: str) -> str:
        if contains_private_text(value):
            raise ValueError("Do not include email addresses, phone numbers or VINs in community posts.")
        return value


class CommunitySolutionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comment_id: Annotated[str, StringConstraints(strict=True)]


class CommunityCommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000, strict=True)]

    @field_validator("body")
    @classmethod
    def reject_private_text(cls, value: str) -> str:
        if contains_private_text(value):
            raise ValueError("Do not include email addresses, phone numbers or VINs in community comments.")
        return value


def load_user_profile(uid: str) -> dict | None:
    snapshot = firestore.client(app=_firebase_app()).collection("users").document(uid).get()
    return snapshot.to_dict() if snapshot.exists else None


def public_author_name(profile: dict | None) -> str:
    """'First L.' from the Firestore profile; never derived from the email address."""
    profile = profile if isinstance(profile, dict) else {}
    first = profile.get("firstName")
    last = profile.get("lastName")
    first = " ".join(first.split()) if isinstance(first, str) else ""
    last = last.strip() if isinstance(last, str) else ""
    if not first or len(first) > MAX_FIRST_NAME_LENGTH:
        return FALLBACK_AUTHOR_NAME
    name = f"{first} {last[0].upper()}." if last else first
    return FALLBACK_AUTHOR_NAME if contains_private_text(name) else name


async def lookup_author_name(uid: str) -> str:
    try:
        profile = await run_in_threadpool(load_user_profile, uid)
    except Exception:
        logger.warning("Community author lookup failed. Using the fallback name.")
        return FALLBACK_AUTHOR_NAME
    return public_author_name(profile)


def _snapshot_int(value) -> int | None:
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def _snapshot_text(value) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def vehicle_snapshot(vehicle: dict) -> dict:
    """Copy only public fields. Garage records may use legacy NHTSA or misspelled keys."""
    mileage = vehicle.get("current_mileage")
    if mileage is None:
        mileage = vehicle.get("current_milage")
    return {
        "year": _snapshot_int(vehicle.get("year") or vehicle.get("ModelYear")),
        "make": _snapshot_text(vehicle.get("make") or vehicle.get("Make")),
        "model": _snapshot_text(vehicle.get("model") or vehicle.get("Model")),
        "mileage": _snapshot_int(mileage),
    }


def serialize_post(document: dict, viewer_uid: str, viewer_has_voted: bool = False) -> dict:
    """Allowlist public fields so author_id, vehicle_id and _id are never returned."""
    post = {"id": str(document["_id"])}
    post.update({field: document.get(field) for field in PUBLIC_POST_FIELDS})
    vehicle = document.get("vehicle")
    post["vehicle"] = (
        {field: vehicle.get(field) for field in VEHICLE_SNAPSHOT_FIELDS}
        if isinstance(vehicle, dict) else None
    )
    post["vote_count"] = post["vote_count"] or 0
    post["comment_count"] = post["comment_count"] or 0
    post["solved"] = bool(post["solved"])
    post["is_mine"] = document.get("author_id") == viewer_uid
    post["can_mark_solution"] = post["is_mine"]
    post["viewer_has_voted"] = viewer_has_voted
    return post


def serialize_comment(
    document: dict, viewer_uid: str, viewer_has_voted: bool = False, accepted_comment_id: str | None = None,
) -> dict:
    comment_id = str(document["_id"])
    return {
        "id": comment_id,
        "author_name": document.get("author_name") or FALLBACK_AUTHOR_NAME,
        "body": document.get("body", ""),
        "vote_count": document.get("vote_count") or 0,
        "created_at": document.get("created_at"),
        "is_mine": document.get("author_id") == viewer_uid,
        "is_solution": accepted_comment_id is not None and comment_id == accepted_comment_id,
        "viewer_has_voted": viewer_has_voted,
    }


async def clear_accepted_solution(database, post_id: ObjectId, comment_id: str):
    """Un-solve a post whose accepted comment no longer exists."""
    await database[POSTS_COLLECTION].update_one(
        {"_id": post_id, "accepted_comment_id": comment_id},
        {"$set": {"solved": False, "accepted_comment_id": None}},
    )


def feed_query(category: str | None, status: str | None, search: str | None) -> dict:
    query: dict = {}
    if category:
        query["category"] = category
    if status == "solved":
        query["solved"] = True
    elif status == "unsolved":
        query["solved"] = {"$ne": True}
    search = (search or "").strip()
    if search:
        # Escaped so user input is matched literally, never as a pattern.
        pattern = {"$regex": re.escape(search), "$options": "i"}
        query["$or"] = [{"title": pattern}, {"body": pattern}]
    return query


def vote_id(target_type: str, target_id: str, uid: str) -> str:
    # A deterministic _id makes MongoDB itself enforce one vote per user per target.
    return f"{target_type}:{target_id}:{uid}"


async def viewer_voted_ids(database, uid: str, target_type: str, target_ids: list[str]) -> set[str]:
    if not target_ids:
        return set()
    cursor = database[VOTES_COLLECTION].find(
        {"user_id": uid, "target_type": target_type, "target_id": {"$in": target_ids}}
    )
    return {vote["target_id"] async for vote in cursor}


async def _decrement(database, collection: str, document_id, field: str):
    await database[collection].update_one(
        {"_id": document_id, field: {"$gt": 0}}, {"$inc": {field: -1}}
    )


async def add_vote(database, target_type: VoteTarget, target_id: str, uid: str):
    """Idempotent: a repeated or concurrent upvote never counts twice."""
    try:
        result = await database[VOTES_COLLECTION].update_one(
            {"_id": vote_id(target_type, target_id, uid)},
            {"$setOnInsert": {
                "user_id": uid, "target_type": target_type, "target_id": target_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }},
            upsert=True,
        )
    except DuplicateKeyError:
        return
    if result.matched_count == 0:
        await database[VOTE_TARGETS[target_type]].update_one(
            {"_id": ObjectId(target_id)}, {"$inc": {"vote_count": 1}}
        )


async def remove_vote(database, target_type: VoteTarget, target_id: str, uid: str):
    result = await database[VOTES_COLLECTION].delete_one({"_id": vote_id(target_type, target_id, uid)})
    if result.deleted_count:
        await _decrement(database, VOTE_TARGETS[target_type], ObjectId(target_id), "vote_count")


async def delete_comment_votes(database, comment_ids: list[str]):
    if comment_ids:
        await database[VOTES_COLLECTION].delete_many(
            {"target_type": "comment", "target_id": {"$in": comment_ids}}
        )


async def delete_post_cascade(database, post_id: ObjectId):
    """Remove a post's comments and every vote on the post or its comments."""
    key = str(post_id)
    comment_ids = [str(comment["_id"]) async for comment in
                   database[COMMENTS_COLLECTION].find({"post_id": key}, {"_id": 1})]
    await delete_comment_votes(database, comment_ids)
    await database[VOTES_COLLECTION].delete_many({"target_type": "post", "target_id": key})
    await database[COMMENTS_COLLECTION].delete_many({"post_id": key})


async def remove_account_community_data(database, uid: str):
    posts = database[POSTS_COLLECTION]
    comments = database[COMMENTS_COLLECTION]
    votes = database[VOTES_COLLECTION]

    async for post in posts.find({"author_id": uid}, {"_id": 1}):
        await delete_post_cascade(database, post["_id"])
    await posts.delete_many({"author_id": uid})

    # Keep other members' posts consistent: their comment and vote counts drop accordingly.
    async for comment in comments.find({"author_id": uid}, {"_id": 1, "post_id": 1}):
        await delete_comment_votes(database, [str(comment["_id"])])
        if ObjectId.is_valid(comment.get("post_id")):
            await _decrement(database, POSTS_COLLECTION, ObjectId(comment["post_id"]), "comment_count")
            await clear_accepted_solution(database, ObjectId(comment["post_id"]), str(comment["_id"]))
    await comments.delete_many({"author_id": uid})

    async for vote in votes.find({"user_id": uid}):
        collection = VOTE_TARGETS.get(vote.get("target_type"))
        if collection and ObjectId.is_valid(vote.get("target_id")):
            await _decrement(database, collection, ObjectId(vote["target_id"]), "vote_count")
    await votes.delete_many({"user_id": uid})
