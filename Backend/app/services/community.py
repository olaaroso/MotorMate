"""Community posts: validation, public author names, Garage snapshots and serialization."""
import logging
from typing import Annotated, Literal, Optional

from fastapi.concurrency import run_in_threadpool
from firebase_admin import firestore
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator

from app.core.firebase_auth import _firebase_app
from app.services.private_text import contains_private_text

logger = logging.getLogger("vehicle_api")

POSTS_COLLECTION = "community_posts"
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


def serialize_post(document: dict, viewer_uid: str) -> dict:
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
    return post


async def remove_account_community_data(database, uid: str):
    await database[POSTS_COLLECTION].delete_many({"author_id": uid})
