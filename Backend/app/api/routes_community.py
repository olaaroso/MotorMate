from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.database import db_instance
from app.core.firebase_auth import firebase_uid, require_firebase_user
from app.services.community import (
    POSTS_COLLECTION,
    CommunityPostCreate,
    lookup_author_name,
    serialize_post,
    vehicle_snapshot,
)

router = APIRouter(prefix="/api/community", tags=["Community"])
_indexes_ready = False


def get_collection(name: str):
    if db_instance.db is None:
        raise HTTPException(status_code=503, detail="Database is not connected.")
    return db_instance.db[name]


async def ensure_community_indexes():
    global _indexes_ready
    if _indexes_ready:
        return
    posts = get_collection(POSTS_COLLECTION)
    await posts.create_index([("created_at", -1), ("_id", -1)], name="post_feed")
    await posts.create_index([("category", 1), ("created_at", -1)], name="post_category_feed")
    await posts.create_index([("author_id", 1)], name="post_author")
    _indexes_ready = True


def post_object_id(post_id: str) -> ObjectId:
    if not ObjectId.is_valid(post_id):
        raise HTTPException(status_code=400, detail="Invalid post ID.")
    return ObjectId(post_id)


@router.get("/posts")
async def list_posts(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    posts = get_collection(POSTS_COLLECTION)
    await ensure_community_indexes()
    count = await posts.count_documents({})
    cursor = posts.find({}).sort([("created_at", -1), ("_id", -1)]).skip(offset).limit(limit)
    results = [serialize_post(post, uid) async for post in cursor]
    return {"count": count, "offset": offset, "limit": limit, "results": results}


@router.post("/posts", status_code=201)
async def create_post(
    payload: CommunityPostCreate,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    posts = get_collection(POSTS_COLLECTION)

    vehicle = None
    if payload.vehicle_id is not None:
        if not ObjectId.is_valid(payload.vehicle_id):
            raise HTTPException(status_code=400, detail="Invalid vehicle ID.")
        garage_vehicle = await get_collection("vehicles").find_one(
            {"_id": ObjectId(payload.vehicle_id), "owner_id": uid}
        )
        if not garage_vehicle:
            raise HTTPException(status_code=404, detail="Vehicle not found in your garage.")
        vehicle = vehicle_snapshot(garage_vehicle)

    await ensure_community_indexes()
    now = datetime.now(timezone.utc).isoformat()
    document = {
        "author_id": uid,
        "author_name": await lookup_author_name(uid),
        "title": payload.title,
        "body": payload.body,
        "category": payload.category,
        "vehicle_id": payload.vehicle_id if vehicle else None,
        "vehicle": vehicle,
        "vote_count": 0,
        "comment_count": 0,
        "solved": False,
        "accepted_comment_id": None,
        "created_at": now,
        "updated_at": now,
    }
    result = await posts.insert_one(document)
    document["_id"] = result.inserted_id
    return {"post": serialize_post(document, uid)}


@router.get("/posts/{post_id}")
async def get_post(
    post_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    post = await get_collection(POSTS_COLLECTION).find_one({"_id": post_object_id(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found.")
    return {"post": serialize_post(post, uid)}


@router.delete("/posts/{post_id}")
async def delete_post(
    post_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    # Another member's post gets the same 404 as a missing one.
    result = await get_collection(POSTS_COLLECTION).delete_one(
        {"_id": post_object_id(post_id), "author_id": uid}
    )
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Post not found.")
    return {"message": "Post deleted.", "post_id": post_id}
