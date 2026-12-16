import base64
import binascii
import hashlib
import re
import secrets
from io import BytesIO

from datetime import date, datetime, timezone, timedelta

from typing import List, Literal, Optional
from app.services.rental_lifecycle import rental_today, reconcile_rentals, late_fee_fields



from bson import ObjectId

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image

from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool



from app.core.config import settings
from app.core.database import db_instance
from app.core.firebase_auth import require_firebase_user, require_matching_uid
from app.services.notifications import create_notification


router = APIRouter(

    prefix="/api/diy",

    tags=["DIY Marketplace"],

)





# =========================================================

# LISTING MODELS

# =========================================================





class PhotoRequirement(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    instructions: str = Field(default="", max_length=500)


class DIYListingCreate(BaseModel):
    photo_requirements: List[PhotoRequirement] = Field(default_factory=list, max_length=8)

    owner_id: str

    seller_name: str



    item_name: str

    category: str

    condition: str = "used"



    price: float = Field(..., gt=0)

    deposit: float = Field(default=0, ge=0)



    location: str

    zip_code: str = "11735"



    availability: str = "available"



    description: Optional[str] = None

    specifications: Optional[str] = None



    photo_urls: List[str] = Field(default_factory=list)



    distance: float = Field(default=5.0, ge=0.0)



    rating: float = 0

    reviews: int = 0

    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())





class DIYListingUpdate(BaseModel):
    photo_requirements: Optional[List[PhotoRequirement]] = Field(default=None, max_length=8)

    item_name: Optional[str] = None

    category: Optional[str] = None

    condition: Optional[str] = None



    price: Optional[float] = Field(default=None, gt=0)

    deposit: Optional[float] = Field(default=None, ge=0)



    location: Optional[str] = None

    zip_code: Optional[str] = None



    availability: Optional[str] = None



    description: Optional[str] = None

    specifications: Optional[str] = None



    photo_urls: Optional[List[str]] = None





# =========================================================

# RENTAL REQUEST MODELS

# =========================================================





class RentalRequestCreate(BaseModel):
    listing_id: str
    renter_id: str
    renter_name: str
    start_date: date
    end_date: date
    card_last4: Optional[str] = Field(default=None, max_length=4)
    card_brand: Optional[str] = Field(default=None, max_length=32)
    cardholder_name: Optional[str] = Field(default=None, max_length=120)
    billing_address: Optional[str] = Field(default=None, max_length=240)





# =========================================================

# DEFAULT TOOL LISTINGS

# =========================================================





DEFAULT_SEED_LISTINGS = [

    {

        "owner_id": "seed-user-1",

        "seller_name": "Mike R.",

        "item_name": "3-Ton Floor Jack",

        "category": "Lifting",

        "condition": "Good",

        "price": 18.0,

        "deposit": 40.0,

        "distance": 1.2,

        "rating": 4.9,

        "reviews": 24,

        "location": "Farmingdale, NY",

        "zip_code": "11735",

        "availability": "available",

        "description": (

            "Heavy-duty floor jack suitable for most "

            "passenger vehicles."

        ),

        "specifications": "3-ton capacity",

        "photo_urls": [
            "https://res.cloudinary.com/omki7dtk/image/upload/v1792680358/wzfgnjzcktsvhhj0x4xa.avif"
        ],
        "created_at": "2020-01-01T00:00:00+00:00",

    },

    {

        "owner_id": "seed-user-2",

        "seller_name": "Alex T.",

        "item_name": "Cordless Impact Wrench",

        "category": "Power Tools",

        "condition": "Excellent",

        "price": 14.0,

        "deposit": 35.0,

        "distance": 2.4,

        "rating": 4.8,

        "reviews": 18,

        "location": "Farmingdale, NY",

        "zip_code": "11735",

        "availability": "available",

        "description": (

            "Cordless impact wrench with battery "

            "and charger."

        ),

        "specifications": "1/2-inch drive",

        "photo_urls": [
            "https://res.cloudinary.com/omki7dtk/image/upload/v1792680264/xv2b67cpdkdoppvvfzlu.jpg"
        ],
        "created_at": "2020-01-02T00:00:00+00:00",

    },

    {

        "owner_id": "seed-user-3",

        "seller_name": "Chris M.",

        "item_name": "OBD-II Diagnostic Scanner",

        "category": "Diagnostics",

        "condition": "Like New",

        "price": 12.0,

        "deposit": 25.0,

        "distance": 3.1,

        "rating": 5.0,

        "reviews": 31,

        "location": "Farmingdale, NY",

        "zip_code": "11735",

        "availability": "available",

        "description": (

            "OBD-II scanner for reading and clearing "

            "diagnostic trouble codes."

        ),

        "specifications": "Works with OBD-II vehicles",

        "photo_urls": [
            "https://res.cloudinary.com/omki7dtk/image/upload/v1792680100/j2edqyuaypssvgfjtmqe.jpg"
        ],
        "created_at": "2020-01-03T00:00:00+00:00",
    },

]





# =========================================================

# DATABASE HELPERS

# =========================================================





def get_tools_collection():

    if db_instance.db is None:

        raise HTTPException(

            status_code=503,

            detail="Database is not connected.",

        )



    return db_instance.db["tool_listings"]





def get_rental_requests_collection():

    if db_instance.db is None:

        raise HTTPException(

            status_code=503,

            detail="Database is not connected.",

        )



    return db_instance.db["tool_rental_requests"]





def serialize_mongo_document(document: dict):

    document["id"] = str(document["_id"])

    document.pop("_id", None)
    document.pop("qr_uploads", None)



    return document



class ToolReviewCreate(BaseModel):
    rating: int = Field(ge=1, le=5, strict=True)
    comment: str = Field(default="", max_length=2000)


async def tool_review_stats(listing_ids):
    if not listing_ids:
        return {}
    pipeline = [
        {"$match": {"listing_id": {"$in": listing_ids}, "status": {"$in": ["return_pending", "completed"]}, "tool_review.rating": {"$in": [1, 2, 3, 4, 5]}}},
        {"$group": {"_id": "$listing_id", "rating": {"$avg": "$tool_review.rating"}, "reviews": {"$sum": 1}}},
    ]
    return {row["_id"]: {"rating": round(row["rating"], 2), "reviews": row["reviews"]}
            async for row in get_rental_requests_collection().aggregate(pipeline)}


@router.get("/listings/{listing_id}/reviews")
async def get_tool_reviews(listing_id: str, offset: int = 0, limit: int = 10):
    if not ObjectId.is_valid(listing_id) or offset < 0 or not 1 <= limit <= 50:
        raise HTTPException(400, "Invalid review request.")
    if not await get_tools_collection().find_one({"_id": ObjectId(listing_id)}):
        raise HTTPException(404, "Tool not found.")
    query = {"listing_id": listing_id, "status": {"$in": ["return_pending", "completed"]}, "tool_review.rating": {"$in": [1, 2, 3, 4, 5]}}
    rentals = get_rental_requests_collection()
    distribution = {str(i): 0 for i in range(1, 6)}
    async for row in rentals.aggregate([{"$match": query}, {"$group": {"_id": "$tool_review.rating", "count": {"$sum": 1}}}]):
        distribution[str(row["_id"])] = row["count"]
    count = sum(distribution.values())
    average = round(sum(int(k)*v for k,v in distribution.items()) / count, 2) if count else 0
    results = []
    async for rental in rentals.find(query, {"tool_review": 1, "renter_name": 1}).sort([("tool_review.created_at", -1), ("_id", -1)]).skip(offset).limit(limit):
        parts = (rental.get("renter_name") or "Borrower").split()
        name = parts[0] + (" " + parts[-1][0] + "." if len(parts) > 1 else "") if parts else "Borrower"
        results.append({"id": str(rental["_id"]), "reviewer": name, **rental["tool_review"]})
    return {"rating": average, "count": count, "distribution": distribution, "results": results}

def serialize_public_listing(document: dict) -> dict:
    fields = (
        "owner_id", "seller_name", "item_name", "category", "condition",
        "price", "deposit", "distance", "rating", "reviews", "location",
        "zip_code", "availability", "description", "specifications",
        "photo_urls", "photo_requirements", "created_at",
    )
    return {"id": str(document["_id"]), **{key: document[key] for key in fields if key in document}}


async def normalize_legacy_listing_availability(
        tools_collection,
):
    """
    Older versions of ToolDrop stored "rented" directly
    on the listing. Rental state is now derived from
    approved rental date ranges instead.
    """
    await tools_collection.update_many(
        {
            "availability": "rented",
        },
        {
            "$set": {
                "availability": "available",
            },
            "$unset": {
                "current_rental_request_id": "",
            },
        },
    )





# =========================================================

# PUBLIC TOOL LISTINGS

# =========================================================





@router.get("/listings")
async def list_listings(
        sort_by: str = "distance",
        order: str = "asc",
        category: Optional[str] = None,
        search: Optional[str] = None,
        location: Optional[str] = None,
        exclude_owner_id: Optional[str] = None,
):
    tools_collection = get_tools_collection()

    try:
        await normalize_legacy_listing_availability(tools_collection)

        if await tools_collection.count_documents({}) == 0:
            await tools_collection.insert_many(
                [dict(tool) for tool in DEFAULT_SEED_LISTINGS]
            )

        filter_query: dict = {
            "availability": "available",
        }

        if exclude_owner_id:
            filter_query["owner_id"] = {
                "$ne": exclude_owner_id
            }

        if category and category.lower() != "all":
            filter_query["category"] = {
                "$regex": f"^{re.escape(category.strip())}$",
                "$options": "i",
            }

        and_clauses = []

        if search and search.strip():
            escaped_search = re.escape(search.strip())
            and_clauses.append({
                "$or": [
                    {"item_name": {"$regex": escaped_search, "$options": "i"}},
                    {"description": {"$regex": escaped_search, "$options": "i"}},
                    {"specifications": {"$regex": escaped_search, "$options": "i"}},
                    {"category": {"$regex": escaped_search, "$options": "i"}},
                ]
            })

        if location and location.strip():
            loc_parts = [p.strip() for p in location.split(",") if p.strip()]
            loc_conditions = []
            for part in loc_parts:
                escaped_part = re.escape(part)
                loc_conditions.append({"location": {"$regex": escaped_part, "$options": "i"}})
                loc_conditions.append({"zip_code": {"$regex": escaped_part, "$options": "i"}})
            if loc_conditions:
                and_clauses.append({"$or": loc_conditions})

        if and_clauses:
            filter_query["$and"] = and_clauses

        sort_key = sort_by.lower()

        if sort_key == "featured":
            field = "created_at"
            sort_direction = -1
        else:
            allowed_sort_fields = {
                "price": "price",
                "distance": "distance",
                "rating": "rating",
            }
            field = allowed_sort_fields.get(sort_key, "distance")
            sort_direction = 1 if order.lower() == "asc" else -1

        cursor = tools_collection.find(filter_query).sort(field, sort_direction)

        results = []
        async for tool in cursor:
            results.append(serialize_public_listing(tool))

        stats = await tool_review_stats([tool["id"] for tool in results])
        for tool in results:
            tool.update(stats.get(tool["id"], {"rating": 0, "reviews": 0}))
        if sort_key == "rating":
            results.sort(key=lambda tool: tool["rating"], reverse=sort_direction == -1)

        return {
            "results": results,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to retrieve listings: {str(exc)}",
        )





# =========================================================

# OWNER'S TOOL LISTINGS

# =========================================================





@router.get("/listings/owner/{owner_id}")

async def get_owner_listings(

        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):

    owner_id = require_matching_uid(owner_id, current_user)
    owner_id = owner_id.strip()



    if not owner_id:

        raise HTTPException(

            status_code=400,

            detail="owner_id is required.",

        )



    tools_collection = get_tools_collection()



    try:

        await normalize_legacy_listing_availability(
            tools_collection
        )

        cursor = tools_collection.find(

            {

                "owner_id": owner_id,

            }

        )



        results = []



        async for tool in cursor:

            results.append(

                serialize_mongo_document(tool)

            )



        return {

            "count": len(results),

            "results": results,

        }



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to retrieve owner listings: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# SINGLE PUBLIC TOOL LISTING

# =========================================================





@router.get("/listings/{listing_id}")

async def get_listing(

        listing_id: str,

):
    await reconcile_rentals()

    if not ObjectId.is_valid(listing_id):

        raise HTTPException(

            status_code=400,

            detail="Invalid listing ID.",

        )



    tools_collection = get_tools_collection()



    try:

        await normalize_legacy_listing_availability(
            tools_collection
        )

        tool = await tools_collection.find_one(

            {

                "_id": ObjectId(listing_id),

                "availability": "available",

            }

        )



        if not tool:

            raise HTTPException(

                status_code=404,

                detail=(

                    "Listing not found or is no "

                    "longer available."

                ),

            )



        rental_requests_collection = (
            get_rental_requests_collection()
        )

        reserved_ranges = []
        today = rental_today().isoformat()
        reservations_cursor = rental_requests_collection.find({
            "listing_id": listing_id,
            "status": {"$in": ["approved", "pickup_pending", "active", "return_pending"]},
            "end_date": {"$gte": today},
        }).sort("start_date", 1)

        async for reservation in reservations_cursor:
            # Block only the agreed reservation dates, not all future dates
            # while the current rental is awaiting physical return.
            reserved_ranges.append({
                "request_id": str(reservation["_id"]),
                "start_date": reservation.get("start_date", ""),
                "end_date": reservation.get("end_date", ""),
            })

        if await rental_requests_collection.find_one({"listing_id": listing_id, "status": {"$in": ["active", "pickup_pending"]}, "end_date": {"$lt": today}}):
            reserved_ranges.append({"request_id": "overdue-hold", "start_date": today, "end_date": today})
        tool.update((await tool_review_stats([listing_id])).get(listing_id, {"rating": 0, "reviews": 0}))
        return {

            "listing":
                serialize_public_listing(tool),

            "reserved_ranges":
                reserved_ranges,

        }



    except HTTPException:

        raise



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to retrieve listing: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# CREATE TOOL LISTING

# =========================================================





@router.post("/listings")

async def create_listing(

        payload: DIYListingCreate,
        current_user: dict = Depends(require_firebase_user),
):

    owner_id = require_matching_uid(payload.owner_id, current_user)
    tools_collection = get_tools_collection()



    if not payload.owner_id.strip():

        raise HTTPException(

            status_code=400,

            detail="owner_id is required.",

        )



    try:

        doc = payload.model_dump()
        doc["owner_id"] = owner_id
        doc.update({"rating": 0, "reviews": 0})



        result = await tools_collection.insert_one(

            doc

        )



        doc["id"] = str(

            result.inserted_id

        )



        doc.pop(

            "_id",

            None,

        )



        return {

            "message":

                "Listing created successfully.",

            "listing": doc,

        }



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to create listing: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# UPDATE TOOL LISTING

# =========================================================





@router.put("/listings/{listing_id}")

async def update_listing(

        listing_id: str,

        owner_id: str,

        payload: DIYListingUpdate,
        current_user: dict = Depends(require_firebase_user),
):

    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(listing_id):

        raise HTTPException(

            status_code=400,

            detail="Invalid listing ID.",

        )



    if not owner_id.strip():

        raise HTTPException(

            status_code=400,

            detail="owner_id is required.",

        )



    tools_collection = get_tools_collection()



    updates = payload.model_dump(

        exclude_none=True

    )

    # Keep the owner's manual preference separate from rental possession.
    # A deliberately disabled listing must stay disabled after a return.
    if "availability" in updates:
        updates["owner_disabled"] = updates["availability"] == "unavailable"




    if not updates:

        raise HTTPException(

            status_code=400,

            detail=(

                "No listing changes were provided."

            ),

        )



    try:

        result = (

            await tools_collection.update_one(

                {

                    "_id":

                        ObjectId(listing_id),

                    "owner_id":

                        owner_id,

                },

                {

                    "$set": updates,

                },

            )

        )



        if result.matched_count == 0:

            raise HTTPException(

                status_code=404,

                detail=(

                    "Listing not found or you do "

                    "not own this listing."

                ),

            )



        updated_listing = (

            await tools_collection.find_one(

                {

                    "_id":

                        ObjectId(listing_id),

                    "owner_id":

                        owner_id,

                }

            )

        )



        return {

            "message":

                "Listing updated successfully.",

            "listing":

                serialize_mongo_document(

                    updated_listing

                ),

        }



    except HTTPException:

        raise



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to update listing: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# DELETE TOOL LISTING

# =========================================================





@router.delete("/listings/{listing_id}")

async def delete_listing(

        listing_id: str,

        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):

    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(listing_id):

        raise HTTPException(

            status_code=400,

            detail="Invalid listing ID.",

        )



    if not owner_id.strip():

        raise HTTPException(

            status_code=400,

            detail="owner_id is required.",

        )



    tools_collection = get_tools_collection()



    try:

        result = (

            await tools_collection.delete_one(

                {

                    "_id":

                        ObjectId(listing_id),

                    "owner_id":

                        owner_id,

                }

            )

        )



        if result.deleted_count == 0:

            raise HTTPException(

                status_code=404,

                detail=(

                    "Listing not found or you do "

                    "not own this listing."

                ),

            )



        return {

            "message":

                "Listing deleted successfully.",

            "listing_id":

                listing_id,

        }



    except HTTPException:

        raise



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to delete listing: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# CREATE RENTAL REQUEST

# =========================================================





@router.post("/rental-requests")

async def create_rental_request(

        payload: RentalRequestCreate,
        current_user: dict = Depends(require_firebase_user),
):
    await reconcile_rentals()

    """

    Creates a pending request to rent a tool.



    The backend looks up the listing itself so

    owner_id cannot simply be supplied or changed

    by the renter.

    """
    require_matching_uid(payload.renter_id, current_user)



    tools_collection = get_tools_collection()



    rental_requests_collection = (

        get_rental_requests_collection()

    )



    if not ObjectId.is_valid(

            payload.listing_id

    ):

        raise HTTPException(

            status_code=400,

            detail="Invalid listing ID.",

        )



    renter_id = (

        payload.renter_id.strip()

    )



    renter_name = (

        payload.renter_name.strip()

    )



    if not renter_id:

        raise HTTPException(

            status_code=400,

            detail="renter_id is required.",

        )



    if not renter_name:

        raise HTTPException(

            status_code=400,

            detail="renter_name is required.",

        )



    if payload.start_date < rental_today():

        raise HTTPException(

            status_code=400,

            detail=(

                "Rental start date cannot "

                "be in the past."

            ),

        )



    if payload.end_date < payload.start_date:

        raise HTTPException(

            status_code=400,

            detail=(

                "Rental end date cannot be "

                "before the start date."

            ),

        )



    try:

        listing = (

            await tools_collection.find_one(

                {

                    "_id": ObjectId(

                        payload.listing_id

                    ),

                }

            )

        )



        if not listing:

            raise HTTPException(

                status_code=404,

                detail="Tool listing not found.",

            )



        if listing.get("availability") == "unavailable":

            raise HTTPException(

                status_code=409,

                detail=(

                    "This tool is currently disabled "

                    "by its owner."

                ),

            )



        owner_id = str(

            listing.get(

                "owner_id",

                "",

            )

        ).strip()



        if not owner_id:

            raise HTTPException(

                status_code=400,

                detail=(

                    "This listing does not have "

                    "a valid owner."

                ),

            )



        # IMPORTANT:

        # A user can never rent their own tool.

        if owner_id == renter_id:

            raise HTTPException(

                status_code=403,

                detail=(

                    "You cannot request to rent "

                    "your own tool."

                ),

            )



        requested_start = payload.start_date.isoformat()
        requested_end = payload.end_date.isoformat()

        if requested_start <= rental_today().isoformat() and await rental_requests_collection.find_one({"listing_id": payload.listing_id, "status": {"$in": ["active", "pickup_pending"]}, "end_date": {"$lt": rental_today().isoformat()}}):
            raise HTTPException(409, "This tool is currently overdue and unavailable today.")

        # Keep confirmed reservation dates exclusive while allowing
        # future non-overlapping requests even before a tool is returned.

        approved_conflict = (
            await rental_requests_collection.find_one(
                {
                    "listing_id": payload.listing_id,
                    "status": {
                        "$in": [
                            "approved",
                            "pickup_pending",
                            "active",
                            "return_pending",
                        ]
                    },
                    "start_date": {
                        "$lte": requested_end,
                    },
                    "end_date": {
                        "$gte": requested_start,
                    },
                }
            )
        )

        if approved_conflict:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Those rental dates are already "
                    "reserved for this tool."
                ),
            )

        # Prevent this renter from sending another
        # request that overlaps one of their own
        # pending/approved requests for this tool.
        existing_request = (
            await rental_requests_collection.find_one(
                {
                    "listing_id": payload.listing_id,
                    "renter_id": renter_id,
                    "status": {
                        "$in": [
                            "pending",
                            "approved",
                            "pickup_pending",
                            "active",
                            "return_pending",
                        ]
                    },
                    "start_date": {
                        "$lte": requested_end,
                    },
                    "end_date": {
                        "$gte": requested_start,
                    },
                }
            )
        )

        if existing_request:
            raise HTTPException(
                status_code=409,
                detail=(
                    "You already have a request for "
                    "this tool that overlaps those dates."
                ),
            )


        total_days = (

                             payload.end_date

                             - payload.start_date

                     ).days + 1



        daily_rate = float(

            listing.get(

                "price",

                0,

            )

        )



        deposit = float(

            listing.get(

                "deposit",

                0,

            )

        )



        rental_price = round(

            daily_rate * total_days,

            2,

            )



        total_with_deposit = round(

            rental_price + deposit,

            2,

            )



        cleaned_last4 = re.sub(r"\D", "", payload.card_last4 or "")[-4:] or "4242"
        card_brand = (payload.card_brand or "Card").strip() or "Card"
        cardholder_name = (payload.cardholder_name or renter_name).strip()
        billing_address = (payload.billing_address or "").strip()
        authorization_ref = f"AUTH-{secrets.token_hex(4).upper()}"

        request_document = {
            "photo_requirements": listing.get("photo_requirements", []),
            "listing_id": payload.listing_id,
            "owner_id": owner_id,
            "renter_id": renter_id,
            "renter_name": renter_name,
            "seller_name": listing.get("seller_name", "MotorMate User"),
            "tool_name": listing.get("item_name", "Tool"),
            "photo_urls": listing.get("photo_urls", []),
            "location": listing.get("location", ""),
            "start_date": payload.start_date.isoformat(),
            "end_date": payload.end_date.isoformat(),
            "daily_rate": daily_rate,
            "deposit": deposit,
            "rental_days": total_days,
            "base_rental_price": rental_price,
            "extension_charges": 0.0,
            "rental_price": rental_price,
            "total_with_deposit": total_with_deposit,
            "authorized_total": total_with_deposit,
            "payment_authorized": True,
            "payment_status": "hold_placed",
            "deposit_status": "held" if deposit > 0 else "none",
            "authorization_ref": authorization_ref,
            "card_last4": cleaned_last4,
            "card_brand": card_brand,
            "cardholder_name": cardholder_name,
            "billing_address": billing_address,
            "status": "pending",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }



        result = (

            await rental_requests_collection.insert_one(

                request_document

            )

        )



        request_document["id"] = str(

            result.inserted_id

        )



        request_document.pop(

            "_id",

            None,

        )


        tool_name = listing.get("item_name", "Tool")

        notification_doc = {
            "user_id": owner_id,
            "title": "New Rental Request!",
            "message": f"{renter_name} wants to rent your {tool_name}.",
            "is_read": False,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db_instance.db["notifications"].insert_one(notification_doc)
        # ---------------------------------------------------------

        return {
            "message":
                "Rental request submitted successfully.",
            "request":
                request_document,
        }



    except HTTPException:

        raise



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to create rental request: "

                f"{str(exc)}"

            ),

        )





# =========================================================

# GET RENTAL REQUESTS FOR A BORROWER

# =========================================================





@router.get(

    "/rental-requests/renter/{renter_id}"

)

async def get_renter_rental_requests(

        renter_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    await reconcile_rentals()

    renter_id = require_matching_uid(renter_id, current_user)
    renter_id = renter_id.strip()



    if not renter_id:

        raise HTTPException(

            status_code=400,

            detail="renter_id is required.",

        )



    rental_requests_collection = (

        get_rental_requests_collection()

    )



    try:

        cursor = (

            rental_requests_collection

            .find(

                {

                    "renter_id":

                        renter_id,

                }

            )

            .sort(

                "created_at",

                -1,

            )

        )



        results = []



        async for request in cursor:

            results.append(

                serialize_mongo_document(

                    request

                )

            )



        return {

            "count": len(results),

            "results": results,

        }



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to retrieve rental "

                f"requests: {str(exc)}"

            ),

        )





# =========================================================

# GET RENTAL REQUESTS FOR A TOOL OWNER

# =========================================================





@router.get(

    "/rental-requests/owner/{owner_id}"

)

async def get_owner_rental_requests(

        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    await reconcile_rentals()

    owner_id = require_matching_uid(owner_id, current_user)
    owner_id = owner_id.strip()



    if not owner_id:

        raise HTTPException(

            status_code=400,

            detail="owner_id is required.",

        )



    rental_requests_collection = (

        get_rental_requests_collection()

    )



    try:

        cursor = (

            rental_requests_collection

            .find(

                {

                    "owner_id":

                        owner_id,

                }

            )

            .sort(

                "created_at",

                -1,

            )

        )



        results = []



        async for request in cursor:

            results.append(

                serialize_mongo_document(

                    request

                )

            )



        return {

            "count": len(results),

            "results": results,

        }



    except Exception as exc:

        raise HTTPException(

            status_code=500,

            detail=(

                "Failed to retrieve owner rental "

                f"requests: {str(exc)}"

            ),

        )

# =========================================================
# APPROVE RENTAL REQUEST
# =========================================================


@router.patch("/rental-requests/{request_id}/approve")
async def approve_rental_request(
        request_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    await reconcile_rentals()
    if not ObjectId.is_valid(request_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid rental request ID.",
        )

    owner_id = owner_id.strip()

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    tools_collection = get_tools_collection()
    rental_requests_collection = (
        get_rental_requests_collection()
    )

    try:
        rental_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                    "owner_id": owner_id,
                }
            )
        )

        if not rental_request:
            raise HTTPException(
                status_code=404,
                detail=(
                    "Rental request not found or "
                    "you do not own this listing."
                ),
            )

        if rental_request.get("status") != "pending":
            raise HTTPException(
                status_code=409,
                detail=(
                    "Only pending rental requests "
                    "can be approved."
                ),
            )

        listing_id = str(
            rental_request.get(
                "listing_id",
                "",
            )
        ).strip()

        if not ObjectId.is_valid(listing_id):
            raise HTTPException(
                status_code=400,
                detail=(
                    "The rental request has an "
                    "invalid listing ID."
                ),
            )

        listing = await tools_collection.find_one(
            {
                "_id": ObjectId(listing_id),
                "owner_id": owner_id,
            }
        )

        if not listing:
            raise HTTPException(
                status_code=404,
                detail=(
                    "The tool listing was not found "
                    "or you do not own it."
                ),
            )

        if listing.get("availability") == "unavailable":
            raise HTTPException(
                status_code=409,
                detail=(
                    "Make the tool available before "
                    "approving a rental request."
                ),
            )

        approved_start_date = str(
            rental_request.get(
                "start_date",
                "",
            )
        )

        approved_end_date = str(
            rental_request.get(
                "end_date",
                "",
            )
        )

        if approved_start_date <= rental_today().isoformat() and await rental_requests_collection.find_one({"listing_id": listing_id, "status": {"$in": ["active", "pickup_pending"]}, "end_date": {"$lt": rental_today().isoformat()}}):
            raise HTTPException(409, "This tool is currently overdue and unavailable today.")

        # Keep confirmed reservation dates exclusive while allowing
        # future non-overlapping requests even before a tool is returned.

        approved_conflict = (
            await rental_requests_collection.find_one(
                {
                    "listing_id": listing_id,
                    "_id": {
                        "$ne": ObjectId(request_id),
                    },
                    "status": {
                        "$in": [
                            "approved",
                            "pickup_pending",
                            "active",
                            "return_pending",
                        ]
                    },
                    "start_date": {
                        "$lte": approved_end_date,
                    },
                    "end_date": {
                        "$gte": approved_start_date,
                    },
                }
            )
        )

        if approved_conflict:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Those dates overlap an already "
                    "approved rental for this tool."
                ),
            )

        approved_at = datetime.now(
            timezone.utc
        ).isoformat()

        deposit_amount = float(rental_request.get("deposit") or 0)
        approval_result = await rental_requests_collection.update_one(
            {
                "_id": ObjectId(request_id),
                "owner_id": owner_id,
                "status": "pending",
            },
            {
                "$set": {
                    "status": "approved",
                    "approved_at": approved_at,
                    "payment_status": (
                        "rental_paid_deposit_held"
                        if deposit_amount > 0
                        else "rental_paid"
                    ),
                    "deposit_status": "held" if deposit_amount > 0 else "none",
                    "rental_captured_at": approved_at,
                }
            },
        )
        if approval_result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail="Rental status changed. Please refresh and try again.",
            )


        # Reject only pending requests that overlap the
        # newly approved reservation. Non-overlapping
        # requests remain pending and can still be approved.
        await rental_requests_collection.update_many(
            {
                "listing_id": listing_id,
                "_id": {
                    "$ne": ObjectId(request_id),
                },
                "status": "pending",
                "start_date": {
                    "$lte": approved_end_date,
                },
                "end_date": {
                    "$gte": approved_start_date,
                },
            },
            {
                "$set": {
                    "status": "rejected",
                    "rejected_at": approved_at,
                    "rejection_reason": (
                        "This request overlaps dates "
                        "that were approved for "
                        "another renter."
                    ),
                    "payment_status": "hold_voided",
                    "deposit_status": "voided",
                }
            },
        )

        # "rented" is no longer stored as a permanent
        # listing state. Current/upcoming rental state is
        # derived from approved reservation dates.
        if listing.get("availability") == "rented":
            await tools_collection.update_one(
                {
                    "_id": ObjectId(listing_id),
                    "owner_id": owner_id,
                },
                {
                    "$set": {
                        "availability": "available",
                    },
                    "$unset": {
                        "current_rental_request_id": "",
                    },
                },
            )

        updated_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                }
            )
        )

        renter_id = updated_request.get("renter_id")
        tool_name = updated_request.get("tool_name", "Tool")

        notification_doc = {
            "user_id": renter_id,
            "title": "Rental Approved! 🎉",
            "message": f"Your rental reservation for the {tool_name} has been approved by the owner.",
            "is_read": False,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db_instance.db["notifications"].insert_one(notification_doc)

        return {
            "message": "Rental request approved successfully.",
            "request": serialize_mongo_document(updated_request),
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=(
                "Failed to approve rental request: "
                f"{str(exc)}"
            ),
        )


# =========================================================
# BORROWER CANCEL RENTAL REQUEST / RESERVATION
# =========================================================

@router.patch("/rental-requests/{request_id}/borrower-cancel")
async def borrower_cancel_rental(
        request_id: str,
        renter_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    renter_id = require_matching_uid(renter_id, current_user)
    if not ObjectId.is_valid(request_id):
        raise HTTPException(status_code=400, detail="Invalid rental request ID.")

    renter_id = renter_id.strip()
    if not renter_id:
        raise HTTPException(status_code=400, detail="renter_id is required.")

    rentals = get_rental_requests_collection()
    rental = await rentals.find_one({
        "_id": ObjectId(request_id),
        "renter_id": renter_id,
    })

    if not rental:
        raise HTTPException(status_code=404, detail="Rental not found for this borrower.")

    status = rental.get("status")
    today = rental_today().isoformat()
    if status not in ("pending", "approved"):
        raise HTTPException(status_code=409, detail="This rental can no longer be cancelled.")

    # Both pending and approved may be withdrawn until physical pickup starts.
    # The conditional update below guards against a concurrent pickup.

    cancelled_at = datetime.now(timezone.utc).isoformat()
    result = await rentals.update_one(
        {
            "_id": ObjectId(request_id),
            "renter_id": renter_id,
            "$or": [
                {"status": "pending"},
                {"status": "approved"},
            ],
        },
        {
            "$set": {
                "status": "cancelled",
                "cancelled_at": cancelled_at,
                "cancellation_reason": "Cancelled by borrower.",
                "payment_status": "hold_voided", "deposit_status": "voided"
            }
        },
    )

    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail="Rental status changed. Please refresh and try again.",
        )

    updated_rental = await rentals.find_one({"_id": ObjectId(request_id)})
    owner_id = updated_rental.get("owner_id")
    if owner_id:
        try:
            await db_instance.db["notifications"].insert_one({
                "user_id": owner_id,
                "title": "Rental Cancelled",
                "message": (
                    f"The borrower cancelled their reservation for "
                    f"{updated_rental.get('tool_name', 'your tool')}."
                ),
                "is_read": False,
                "created_at": cancelled_at,
            })
        except Exception:
            # The cancellation has already succeeded; a notification
            # failure must not turn it into a failed cancellation.
            pass

    return {
        "message": "Reservation cancelled successfully.",
        "request": serialize_mongo_document(updated_rental),
    }


# =========================================================
# CANCEL APPROVED RENTAL (TOOL OWNER)
# =========================================================

@router.patch("/rental-requests/{request_id}/cancel")
async def cancel_rental(
        request_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(request_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid rental request ID.",
        )

    owner_id = owner_id.strip()

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    rental_requests_collection = (
        get_rental_requests_collection()
    )

    try:
        rental_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                    "owner_id": owner_id,
                }
            )
        )

        if not rental_request:
            raise HTTPException(
                status_code=404,
                detail=(
                    "Rental not found or you do "
                    "not own this listing."
                ),
            )

        if rental_request.get("status") != "approved":
            raise HTTPException(
                status_code=409,
                detail=(
                    "Only an uncollected reservation "
                    "can be cancelled."
                ),
            )

        end_date = str(
            rental_request.get(
                "end_date",
                "",
            )
        )

        if not end_date:
            raise HTTPException(
                status_code=400,
                detail=(
                    "This rental does not have "
                    "a valid end date."
                ),
            )

        cancelled_at = datetime.now(
            timezone.utc
        ).isoformat()

        await rental_requests_collection.update_one(
            {
                "_id": ObjectId(request_id),
                "owner_id": owner_id,
                "status": {
                    "$in": [
                        "approved",
                    ]
                },
            },
            {
                "$set": {
                    "status": "cancelled",
                    "cancelled_at": cancelled_at,
                    "cancellation_reason":
                        "Cancelled by tool owner.",
                    "payment_status": "hold_voided", "deposit_status": "voided"
                }
            },
        )

        updated_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                }
            )
        )

        # ---------------------------------------------------------
        # 2. ADD THIS NEW NOTIFICATION LOGIC
        # ---------------------------------------------------------
        renter_id = updated_request.get("renter_id")
        tool_name = updated_request.get("tool_name", "Tool")

        notification_doc = {
            "user_id": renter_id,
            "title": "Rental Cancelled",
            "message": f"Unfortunately, your upcoming rental for the {tool_name} was cancelled by the owner.",
            "is_read": False,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db_instance.db["notifications"].insert_one(notification_doc)
        # ---------------------------------------------------------

        return {
            "message": "Rental cancelled successfully.",
            "request": serialize_mongo_document(updated_request),
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=(
                "Failed to cancel rental: "
                f"{str(exc)}"
            ),
        )


# =========================================================
# HANDOFF AND RETURN: OWNER -> BORROWER -> OWNER
# =========================================================

class ConditionEvidence(BaseModel):
    photo_urls: Optional[List[str]] = Field(default=None, max_length=8)
    photo_url: Optional[str] = None
    condition_notes: Optional[str] = None


class ReturnEvidence(ConditionEvidence):
    tool_review: Optional[ToolReviewCreate] = None


def _safe_evidence(payload: ConditionEvidence) -> dict:
    import re
    urls = payload.photo_urls or ([payload.photo_url] if payload.photo_url else [])
    notes = (payload.condition_notes or "").strip()
    if any(len(url) > 2000 or not re.fullmatch(r"https://[a-zA-Z0-9.-]+/[^\s]+", url) for url in urls) or len(notes) > 1000:
        raise HTTPException(400, "Invalid photo URL or notes.")
    return {"photo_url": urls[0] if urls else "", "photo_urls": urls, "notes": notes}


async def borrower_evidence(rentals, request_id, renter_id, field, payload):
    rental = await rentals.find_one({"_id": ObjectId(request_id), "renter_id": renter_id.strip()})
    if not rental:
        raise HTTPException(404, "Rental not found.")
    evidence = _safe_evidence(payload)
    previous = rental.get(field) or {}
    if previous.get("photo_url") or previous.get("photo_urls"):
        evidence = {**previous, "notes": evidence["notes"] or previous.get("notes", "")}
    requirements = rental.get("photo_requirements") or []
    urls = evidence.get("photo_urls") or ([evidence["photo_url"]] if evidence.get("photo_url") else [])
    if requirements and (len(urls) != len(requirements) or len(set(urls)) != len(urls)):
        raise HTTPException(400, "Submit a distinct photo for every required angle.")
    return evidence, rental.get(field)


async def _notify_handoff(user_id: str, title: str, message: str) -> None:
    if not user_id:
        return
    try:
        await db_instance.db["notifications"].insert_one({
            "user_id": user_id,
            "title": title,
            "message": message,
            "is_read": False,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        # Handoff data must not be rolled back by notification failure.
        pass


@router.patch("/rental-requests/{request_id}/pickup/owner")
async def owner_confirm_pickup(
        request_id: str, owner_id: str, payload: ConditionEvidence,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    await reconcile_rentals()
    if not ObjectId.is_valid(request_id) or not owner_id.strip():
        raise HTTPException(400, "Valid rental ID and owner_id required.")
    if payload.photo_url or payload.photo_urls:
        raise HTTPException(400, "Only borrowers may submit condition photos.")
    rentals = get_rental_requests_collection()
    current = await rentals.find_one({"_id": ObjectId(request_id), "owner_id": owner_id.strip()})
    if current and await rentals.find_one({"listing_id": current["listing_id"], "_id": {"$ne": current["_id"]}, "status": {"$in": ["active", "pickup_pending"]}}):
        raise HTTPException(409, "The previous borrower has not returned this tool.")
    now = datetime.now(timezone.utc).isoformat()
    result = await rentals.find_one_and_update(
        {
            "_id": ObjectId(request_id), "owner_id": owner_id.strip(),
            "status": "approved", "handoff_issue_open": {"$ne": True},
            "start_date": rental_today().isoformat(),
            "end_date": {"$gte": rental_today().isoformat()},
        },
        {"$set": {
            "status": "pickup_pending", "pickup_owner_confirmed_at": now,
        }},
        return_document=True,
    )
    if not result:
        raise HTTPException(409, "Only an approved reservation within its rental dates can be handed over.")
    await _notify_handoff(result.get("renter_id", ""), "Confirm Tool Pickup",
                          f"The owner marked {result.get('tool_name', 'your tool')} as handed over. Please confirm receipt in My Rentals.")
    return {"request": serialize_mongo_document(result)}


@router.patch("/rental-requests/{request_id}/pickup/borrower")
async def borrower_confirm_pickup(
        request_id: str, renter_id: str, payload: ConditionEvidence,
        current_user: dict = Depends(require_firebase_user),
):
    renter_id = require_matching_uid(renter_id, current_user)
    if not ObjectId.is_valid(request_id) or not renter_id.strip():
        raise HTTPException(400, "Valid rental ID and renter_id required.")
    rentals = get_rental_requests_collection()
    evidence, previous = await borrower_evidence(rentals, request_id, renter_id, "pickup_borrower_evidence", payload)
    now = datetime.now(timezone.utc).isoformat()
    result = await rentals.find_one_and_update(
        {"_id": ObjectId(request_id), "renter_id": renter_id.strip(), "status": "pickup_pending", "pickup_borrower_evidence": previous,
         "handoff_issue_open": {"$ne": True}},
        {"$set": {"status": "active", "pickup_borrower_confirmed_at": now,
                  "pickup_borrower_evidence": evidence}},
        return_document=True,
    )
    if not result:
        raise HTTPException(409, "Owner pickup confirmation must happen before borrower receipt confirmation.")
    await _notify_handoff(result.get("owner_id", ""), "Tool Pickup Confirmed",
                          f"The borrower confirmed receipt of {result.get('tool_name', 'your tool')}.")
    return {"request": serialize_mongo_document(result)}


@router.patch("/rental-requests/{request_id}/return/borrower")
async def borrower_request_return(
        request_id: str, renter_id: str, payload: ReturnEvidence,
        current_user: dict = Depends(require_firebase_user),
):
    renter_id = require_matching_uid(renter_id, current_user)
    await reconcile_rentals()
    if not ObjectId.is_valid(request_id) or not renter_id.strip():
        raise HTTPException(400, "Valid rental ID and renter_id required.")
    rentals = get_rental_requests_collection()
    evidence, previous = await borrower_evidence(rentals, request_id, renter_id, "return_borrower_evidence", payload)
    current = await rentals.find_one({"_id": ObjectId(request_id), "renter_id": renter_id.strip()})
    fees = late_fee_fields(current or {}, rental_today())
    now = datetime.now(timezone.utc).isoformat()
    updates = {"status": "return_pending", "return_borrower_submitted_at": now,
               "return_borrower_evidence": evidence, **fees}
    query = {"_id": ObjectId(request_id), "renter_id": renter_id.strip(), "status": "active",
             "return_borrower_evidence": previous}
    if payload.tool_review is not None:
        if not current or current.get("owner_id") == renter_id.strip():
            raise HTTPException(403, "You cannot review your own tool.")
        query["tool_review"] = {"$exists": False}
        updates["tool_review"] = {"rating": payload.tool_review.rating,
                                  "comment": payload.tool_review.comment.strip(), "created_at": now}
    result = await rentals.find_one_and_update(query, {"$set": updates}, return_document=True)
    if not result:
        raise HTTPException(409, "Only picked-up tools can be submitted for return.")
    await _notify_handoff(result.get("owner_id", ""), "Tool Return Awaiting Confirmation",
                          f"The borrower says {result.get('tool_name', 'your tool')} has been returned. Please inspect and confirm; any open dispute remains recorded.")
    return {"request": serialize_mongo_document(result)}


@router.patch("/rental-requests/{request_id}/return/owner")
async def owner_confirm_return(
        request_id: str, owner_id: str, payload: ConditionEvidence,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(request_id) or not owner_id.strip():
        raise HTTPException(400, "Valid rental ID and owner_id required.")
    if payload.photo_url or payload.photo_urls:
        raise HTTPException(400, "Only borrowers may submit condition photos.")
    rentals = get_rental_requests_collection()
    now = datetime.now(timezone.utc).isoformat()
    now = datetime.now(timezone.utc).isoformat()
    existing_return = await rentals.find_one(
        {"_id": ObjectId(request_id), "owner_id": owner_id.strip(), "status": "return_pending"}
    )
    if not existing_return:
        raise HTTPException(409, "The borrower must submit the return before the owner confirms it.")

    has_issue_or_late_fee = bool(existing_return.get("handoff_issue_open")) or float(existing_return.get("late_fee") or 0) > 0
    deposit_amount = float(existing_return.get("deposit") or 0)

    if deposit_amount <= 0:
        final_payment_status = "completed"
        final_deposit_status = "none"
    elif has_issue_or_late_fee:
        final_payment_status = "deposit_review"
        final_deposit_status = "held_for_review"
    else:
        final_payment_status = "completed_deposit_released"
        final_deposit_status = "released"

    completion_fields = {
        "status": "completed",
        "return_owner_confirmed_at": now,
        "payment_status": final_payment_status,
        "deposit_status": final_deposit_status,
    }
    if final_deposit_status == "released":
        completion_fields["deposit_released_at"] = now

    result = await rentals.find_one_and_update(
        {"_id": ObjectId(request_id), "owner_id": owner_id.strip(), "status": "return_pending"},
        {"$set": completion_fields},
        return_document=True,
    )
    if not result:
        raise HTTPException(409, "The borrower must submit the return before the owner confirms it.")
    if not result:
        raise HTTPException(409, "The borrower must submit the return before the owner confirms it.")

    # A completed handoff releases the rental hold. Older code sometimes
    # left listing.availability set to unavailable/rented; repair that only
    # when the owner has not explicitly disabled the listing.
    listing_id = result.get("listing_id", "")
    if ObjectId.is_valid(str(listing_id)):
        await get_tools_collection().update_one(
            {
                "_id": ObjectId(str(listing_id)),
                "owner_id": owner_id.strip(),
                "owner_disabled": {"$ne": True},
                "availability": {"$in": ["unavailable", "rented"]},
            },
            {"$set": {"availability": "available"}},
        )

    await _notify_handoff(result.get("renter_id", ""), "Tool Return Completed",
                          f"The owner confirmed the physical return of {result.get('tool_name', 'your tool')}. Any reported issue remains open for follow-up.")
    return {"request": serialize_mongo_document(result)}


# =========================================================
# RECOVERY: UNDO UNACKNOWLEDGED PICKUP & FLAG HANDOFF ISSUES
# =========================================================

class HandoffIssue(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1000)


@router.patch("/rental-requests/{request_id}/pickup/undo-owner")
async def undo_owner_pickup(
        request_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(request_id) or not owner_id.strip():
        raise HTTPException(400, "Valid rental ID and owner_id required.")
    rentals = get_rental_requests_collection()
    now = datetime.now(timezone.utc).isoformat()
    updated = await rentals.find_one_and_update(
        {"_id": ObjectId(request_id), "owner_id": owner_id.strip(),
         "status": "pickup_pending"},
        {"$set": {"status": "approved", "pickup_undone_at": now,
                  "handoff_issue_open": False},
         "$unset": {"pickup_owner_confirmed_at": "", "pickup_owner_evidence": "",
                    "pickup_borrower_evidence": "", "pickup_borrower_evidence_at": "",
                    "qr_uploads.pickup_owner": "", "qr_uploads.pickup_borrower": ""}},
        return_document=True,
    )
    if not updated:
        raise HTTPException(409, "Pickup cannot be undone after borrower confirmation.")
    await _notify_handoff(updated.get("renter_id", ""), "Pickup Confirmation Withdrawn",
                          f"The owner withdrew the handoff confirmation for {updated.get('tool_name','your tool')}. Your reservation is approved again.")
    return {"request": serialize_mongo_document(updated)}


@router.patch("/rental-requests/{request_id}/handoff/report")
async def report_handoff_issue(
        request_id: str,
        role: str,
        user_id: str,
        payload: HandoffIssue,
        current_user: dict = Depends(require_firebase_user),
):
    user_id = require_matching_uid(user_id, current_user)
    if not ObjectId.is_valid(request_id) or role not in ("owner", "borrower") or not user_id.strip():
        raise HTTPException(400, "Invalid rental ID, role, or user ID.")
    rentals = get_rental_requests_collection()
    identity_field = "owner_id" if role == "owner" else "renter_id"
    now_dt = datetime.now(timezone.utc)
    now = now_dt.isoformat()
    reason_text = payload.reason.strip()
    updated = await rentals.find_one_and_update(
        {"_id": ObjectId(request_id), identity_field: user_id.strip(),
         "status": {"$in": ["pickup_pending", "active", "return_pending"]},
         "handoff_issue_open": {"$ne": True}},
        {"$set": {"handoff_issue_open": True,
                  "handoff_issue": {"reported_by": role, "reason": reason_text,
                                    "reported_at": now}}},
        return_document=True,
    )
    if not updated:
        raise HTTPException(409, "No eligible handoff to report or an issue is already open.")

    other = updated.get("renter_id" if role == "owner" else "owner_id", "")
    tool_name = updated.get("tool_name", "your tool")
    await create_notification(
        user_id=other,
        title="Rental Handoff Problem Reported",
        message=f"A handoff problem was reported for {tool_name}. Review the rental details before proceeding.",
        destination="/rentals",
    )

    if db_instance.db is not None:
        evidence_urls = [
            url
            for ev in (
                updated.get("pickup_owner_evidence"),
                updated.get("pickup_borrower_evidence"),
                updated.get("return_borrower_evidence"),
                updated.get("return_owner_evidence"),
            )
            if isinstance(ev, dict)
            for url in (ev.get("photo_urls") or ([ev.get("photo_url")] if ev.get("photo_url") else []))
            if url
        ]
        try:
            await db_instance.db["support_tickets"].insert_one({
                "reporter_uid": user_id.strip(),
                "reporter_email": (current_user.get("email") or "").strip().lower(),
                "source": "tool_rental",
                "category": "Pickup / Drop-off Handoff Dispute",
                "subject": f"Handoff issue ({role}): {tool_name}",
                "description": reason_text,
                "rental_id": str(updated["_id"]),
                "tool_id": updated.get("listing_id"),
                "tool_name": tool_name,
                "appointment_id": None,
                "other_party_uid": other or None,
                "other_party_email": None,
                "evidence_urls": evidence_urls,
                "context": {
                    "reported_by": role,
                    "rental_status": updated.get("status"),
                    "start_date": updated.get("start_date"),
                    "end_date": updated.get("end_date"),
                },
                "status": "open",
                "admin_notes": None,
                "resolution_summary": None,
                "follow_ups": [],
                "created_at": now_dt,
                "updated_at": now_dt,
            })

            admin_uids = set()
            async for doc in db_instance.db["users"].find(
                    {
                        "$or": [
                            {"role": "admin"},
                            {"email": {"$in": list(settings.admin_emails)}},
                        ]
                    },
                    {"uid": 1},
            ):
                if doc.get("uid"):
                    admin_uids.add(str(doc["uid"]))
            for admin_uid in admin_uids:
                await create_notification(
                    user_id=admin_uid,
                    title="New Rental Dispute Submitted",
                    message=f"Handoff issue reported for {tool_name}: {reason_text[:120]}",
                    destination="/admin",
                )
        except Exception:
            pass

    return {"request": serialize_mongo_document(updated)}


# =========================================================
# REJECT RENTAL REQUEST
# =========================================================


@router.patch("/rental-requests/{request_id}/reject")
async def reject_rental_request(
        request_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(request_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid rental request ID.",
        )

    owner_id = owner_id.strip()

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    rental_requests_collection = (
        get_rental_requests_collection()
    )

    try:
        rental_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                    "owner_id": owner_id,
                }
            )
        )

        if not rental_request:
            raise HTTPException(
                status_code=404,
                detail=(
                    "Rental request not found or "
                    "you do not own this listing."
                ),
            )

        if rental_request.get("status") != "pending":
            raise HTTPException(
                status_code=409,
                detail=(
                    "Only pending rental requests "
                    "can be rejected."
                ),
            )

        rejected_at = datetime.now(
            timezone.utc
        ).isoformat()

        await rental_requests_collection.update_one(
            {
                "_id": ObjectId(request_id),
                "owner_id": owner_id,
                "status": "pending",
            },
            {
                "$set": {
                    "status": "rejected",
                    "rejected_at": rejected_at,
                    "payment_status": "hold_voided", "deposit_status": "voided"
                }
            },
        )

        updated_request = (
            await rental_requests_collection.find_one(
                {
                    "_id": ObjectId(request_id),
                }
            )
        )

        renter_id = updated_request.get("renter_id")
        tool_name = updated_request.get("tool_name", "Tool")

        notification_doc = {
            "user_id": renter_id,
            "title": "Rental Declined",
            "message": f"Unfortunately, your rental request for the {tool_name} was declined by the owner.",
            "is_read": False,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db_instance.db["notifications"].insert_one(notification_doc)

        return {
            "message": "Rental request rejected successfully.",
            "request": serialize_mongo_document(updated_request),
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=(
                "Failed to reject rental request: "
                f"{str(exc)}"
            ),
        )


# =========================================================
# QR HANDOFF PHOTO SESSIONS
# =========================================================

HandoffStage = Literal["pickup_owner", "pickup_borrower", "return_borrower", "return_owner"]

# Each QR photo belongs to the same actor and state as its confirmation.
QR_STAGES = {
    "pickup_borrower": ("renter_id", "pickup_pending", "pickup_borrower_evidence"),
    "return_borrower": ("renter_id", "active", "return_borrower_evidence"),
}
QR_TOKEN = re.compile(r"([0-9a-f]{24})\.([a-z_]+)\.[A-Za-z0-9_-]{43}")
JPEG_PREFIX = "data:image/jpeg;base64,"
MAX_JPEG_BYTES = 768 * 1024
MAX_JPEG_URL_CHARS = len(JPEG_PREFIX) + 4 * ((MAX_JPEG_BYTES + 2) // 3)
MAX_QR_REQUEST_BYTES = 3 * 1024 * 1024 + 16 * 1024


class CreateQRSessionPayload(BaseModel):
    actor_id: str
    stage: HandoffStage


class QRCompletePayload(BaseModel):
    photo_urls: list[str] = Field(default_factory=list, max_length=8)
    photo_url: Optional[str] = Field(default=None, max_length=MAX_JPEG_URL_CHARS)
    condition_notes: Optional[str] = Field(default=None, max_length=1000)


def _qr_stage_filter(stage: str, uid: str) -> dict:
    actor, status, evidence = QR_STAGES[stage]
    match = {
        actor: uid,
        "status": status,
        f"{evidence}.photo_url": {"$in": [None, ""]},
        f"{evidence}.photo_urls.0": {"$exists": False},
    }
    if stage.startswith("pickup_"):
        match["handoff_issue_open"] = {"$ne": True}
    return match


def _qr_digest(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


@router.post("/rental-requests/{request_id}/qr-session")
async def create_qr_upload_session(
        request_id: str,
        payload: CreateQRSessionPayload,
        response: Response,
        current_user: dict = Depends(require_firebase_user),
):
    uid = require_matching_uid(payload.actor_id, current_user)
    if not ObjectId.is_valid(request_id):
        raise HTTPException(400, "Invalid rental ID.")

    rentals = get_rental_requests_collection()
    if payload.stage not in QR_STAGES:
        raise HTTPException(403, "Only borrowers may submit condition photos.")
    rental_id = ObjectId(request_id)
    actor_field, _, _ = QR_STAGES[payload.stage]
    if not await rentals.find_one({"_id": rental_id, actor_field: uid}, {"_id": 1}):
        raise HTTPException(403, "Not authorized for this handoff photo slot.")

    token = f"{rental_id}.{payload.stage}.{secrets.token_urlsafe(32)}"
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    session = {"digest": _qr_digest(token), "uid": uid, "expires_at": expires_at, "completed": False}
    result = await rentals.update_one(
        {"_id": rental_id, **_qr_stage_filter(payload.stage, uid)},
        {"$set": {f"qr_uploads.{payload.stage}": session}},
    )
    if result.matched_count == 0:
        raise HTTPException(409, "This handoff photo slot is no longer open.")
    response.headers["Cache-Control"] = "no-store"
    return {"token": token, "expires_at": expires_at}


async def _qr_session(token: str, *, include_evidence: bool = False):
    match = QR_TOKEN.fullmatch(token)
    if not match or match[2] not in QR_STAGES:
        raise HTTPException(404, "Upload session not found.")
    stage = match[2]
    field = f"qr_uploads.{stage}"
    query = {"_id": ObjectId(match[1]), f"{field}.digest": _qr_digest(token)}
    projection = {"tool_name": 1, "photo_requirements": 1, field: 1}
    if include_evidence:
        projection[QR_STAGES[stage][2]] = 1
    rental = await get_rental_requests_collection().find_one(query, projection)
    if rental is None:
        raise HTTPException(404, "Upload session not found.")
    session = rental["qr_uploads"][stage]
    if session["expires_at"] <= datetime.now(timezone.utc).isoformat():
        raise HTTPException(410, "This QR code has expired. Generate a new one on your computer.")
    return stage, field, query, rental, session


@router.get("/qr-session/{token}")
async def get_qr_upload_session(token: str, response: Response):
    stage, _, query, rental, session = await _qr_session(token)
    if not session["completed"] and not await get_rental_requests_collection().find_one(
            {**query, **_qr_stage_filter(stage, session["uid"])}, {"_id": 1}
    ):
        raise HTTPException(409, "This handoff photo slot is no longer open.")
    response.headers["Cache-Control"] = "no-store"
    return {
        "stage": stage,
        "tool_name": rental.get("tool_name", "Tool"),
        "photo_requirements": rental.get("photo_requirements") or [],
        "status": "completed" if session["completed"] else "pending",
    }


def _validate_qr_jpeg(data_url: str) -> None:
    if not data_url.startswith(JPEG_PREFIX):
        raise HTTPException(400, "A JPEG condition photo is required.")
    try:
        photo = base64.b64decode(data_url[len(JPEG_PREFIX):], validate=True)
        if len(photo) > MAX_JPEG_BYTES:
            raise HTTPException(413, "This condition photo is too large.")
        with Image.open(BytesIO(photo), formats=("JPEG",)) as image:
            if max(image.size) > 1200:
                raise HTTPException(413, "Condition photos may be at most 1200 pixels on either side.")
            image.load()
    except (binascii.Error, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(400, "The condition photo must contain a valid JPEG image.") from None


@router.post("/qr-session/{token}/complete")
async def complete_qr_upload_session(token: str, request: Request, response: Response):
    stage, field, query, rental, session = await _qr_session(token, include_evidence=True)
    if session["completed"]:
        raise HTTPException(409, "A photo has already been submitted for this QR session.")

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_QR_REQUEST_BYTES:
            raise HTTPException(413, "This condition photo is too large.")
        body.extend(chunk)
    try:
        payload = QRCompletePayload.model_validate_json(body)
    except ValueError:
        raise HTTPException(422, "A JPEG image and optional condition notes are required.") from None
    photos = payload.photo_urls or ([payload.photo_url] if payload.photo_url else [])
    count = len(rental.get("photo_requirements") or []) or 1
    if len(photos) != count or len(set(photos)) != count:
        raise HTTPException(400, "Submit a distinct photo for every required angle.")
    for photo in photos:
        if len(photo) > MAX_JPEG_URL_CHARS:
            raise HTTPException(413, "This condition photo is too large.")
        await run_in_threadpool(_validate_qr_jpeg, photo)

    now = datetime.now(timezone.utc).isoformat()
    if session["expires_at"] <= now:
        raise HTTPException(410, "This QR code has expired.")
    _, _, evidence_field = QR_STAGES[stage]
    existing = rental.get(evidence_field)
    evidence = dict(existing) if isinstance(existing, dict) else {}
    evidence["photo_url"] = photos[0]
    evidence["photo_urls"] = photos
    if payload.condition_notes:
        evidence["notes"] = payload.condition_notes.strip()

    # One conditional Mongo write both consumes the token and records the photo.
    result = await get_rental_requests_collection().update_one(
        {**query, **_qr_stage_filter(stage, session["uid"]),
         f"{field}.completed": False, f"{field}.expires_at": {"$gt": now}},
        {"$set": {evidence_field: evidence, f"{evidence_field}_at": now, f"{field}.completed": True}},
    )
    if result.matched_count == 0:
        raise HTTPException(409, "The upload session or rental changed. Generate a new QR code if needed.")
    response.headers["Cache-Control"] = "no-store"
    return {"message": "Condition photo uploaded successfully!"}