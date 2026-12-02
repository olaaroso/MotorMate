"""Verified shop reviews, stored on the completed service request."""
import re
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator


# These detect common accidental disclosures, not every possible form of PII.
_PRIVATE_TEXT = (
    re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"),
    re.compile(r"(?<!\d)(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?!\d)"),
    re.compile(r"\b(?=[A-HJ-NPR-Z0-9]{17}\b)(?=[A-HJ-NPR-Z0-9]*\d)[A-HJ-NPR-Z0-9]{17}\b", re.I),
)


class MechanicReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int = Field(ge=1, le=5, strict=True)
    comment: str = Field(default="", max_length=2000, strict=True)

    @field_validator("comment")
    @classmethod
    def validate_comment(cls, value: str) -> str:
        value = value.strip()
        if any(pattern.search(value) for pattern in _PRIVATE_TEXT):
            raise ValueError("Do not include email addresses, phone numbers or VINs in public reviews.")
        return value


def review_query():
    return {"status": "completed", "mechanic_review.rating": {"$in": [1, 2, 3, 4, 5]}}


async def submit_mechanic_review(database, request_id: str, customer_id: str, payload: MechanicReviewCreate):
    if not ObjectId.is_valid(request_id):
        raise HTTPException(400, "Invalid service request ID.")
    requests = database["service_requests"]
    owner_query = {"_id": ObjectId(request_id), "customer_id": customer_id}
    request = await requests.find_one(owner_query)
    if not request:
        raise HTTPException(404, "Service request not found.")
    if request.get("status") != "completed":
        raise HTTPException(409, "Only completed appointments can be reviewed.")
    mechanic_id = request.get("mechanic_id")
    if not isinstance(mechanic_id, str) or not mechanic_id:
        raise HTTPException(409, "This appointment has no reviewable shop.")
    if mechanic_id == customer_id:
        raise HTTPException(403, "You cannot review your own shop.")
    if "mechanic_review" in request:
        raise HTTPException(409, "This appointment has already been reviewed or is no longer eligible.")
    if not await database["mechanics"].find_one({"owner_id": mechanic_id}, {"_id": 1}):
        raise HTTPException(404, "Mechanic profile not found.")

    review = {
        "rating": payload.rating,
        "comment": payload.comment,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    # Atomic single-document write. The field must still be absent, not null.
    # Account deletion sets it to null so an in-flight submission cannot revive it.
    result = await requests.update_one(
        {**owner_query, "status": "completed", "mechanic_id": mechanic_id,
         "mechanic_review": {"$exists": False}},
        {"$set": {"mechanic_review": review}},
    )
    if not result.matched_count:
        raise HTTPException(409, "This appointment has already been reviewed or is no longer eligible.")
    return review


async def attach_mechanic_review_stats(database, mechanics: list[dict]):
    """Enrich a whole result page with one aggregation, not one query per shop."""
    owner_ids = list({shop["owner_id"] for shop in mechanics if shop.get("owner_id")})
    stats = {}
    if owner_ids:
        pipeline = [
            {"$match": {**review_query(), "mechanic_id": {"$in": owner_ids}}},
            {"$group": {"_id": "$mechanic_id", "rating": {"$avg": "$mechanic_review.rating"},
                        "reviews": {"$sum": 1}}},
        ]
        async for row in database["service_requests"].aggregate(pipeline):
            stats[row["_id"]] = {"rating": round(row["rating"], 2), "reviews": row["reviews"]}
    for shop in mechanics:
        # Always overwrite legacy, client-provided or absent summary fields.
        shop.update(stats.get(shop.get("owner_id"), {"rating": 0, "reviews": 0}))
    return mechanics


async def public_mechanic_reviews(database, owner_id: str, offset: int, limit: int):
    if not await database["mechanics"].find_one({"owner_id": owner_id}, {"_id": 1}):
        raise HTTPException(404, "Mechanic profile not found.")
    requests = database["service_requests"]
    query = {**review_query(), "mechanic_id": owner_id}
    distribution = {str(star): 0 for star in range(1, 6)}
    async for row in requests.aggregate([
        {"$match": query},
        {"$group": {"_id": "$mechanic_review.rating", "count": {"$sum": 1}}},
    ]):
        distribution[str(row["_id"])] = row["count"]
    count = sum(distribution.values())
    average = round(sum(int(star) * number for star, number in distribution.items()) / count, 2) if count else 0
    results = []
    cursor = requests.find(query, {"mechanic_review": 1, "_id": 1}).sort(
        [("mechanic_review.created_at", -1), ("_id", -1)]
    ).skip(offset).limit(limit)
    async for request in cursor:
        review = request["mechanic_review"]
        # Never return the service request ID or expand the original document.
        results.append({"reviewer": "Verified customer", "rating": review["rating"],
                        "comment": review.get("comment", ""), "created_at": review["created_at"][:10]})
    return {"rating": average, "count": count, "distribution": distribution, "results": results}


async def remove_account_reviews(database, uid: str):
    """Remove the public rating/comment; keep shared appointment history intact."""
    await database["service_requests"].update_many(
        {"$or": [{"customer_id": uid}, {"mechanic_id": uid}]},
        {"$set": {"mechanic_review": None}},
    )
