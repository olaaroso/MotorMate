from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.database import db_instance
from app.core.firebase_auth import firebase_uid, require_firebase_user
from app.services.community import (
    COMMENTS_COLLECTION,
    FEED_SORTS,
    MAX_SEARCH_LENGTH,
    POSTS_COLLECTION,
    VOTE_TARGETS,
    VOTES_COLLECTION,
    CommunityCategory,
    CommunityCommentCreate,
    CommunityPostCreate,
    CommunitySolutionUpdate,
    FeedSort,
    FeedStatus,
    VoteTarget,
    add_vote,
    clear_accepted_solution,
    delete_comment_votes,
    delete_post_cascade,
    feed_query,
    lookup_author_name,
    remove_vote,
    serialize_comment,
    serialize_post,
    vehicle_snapshot,
    viewer_voted_ids,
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
    await posts.create_index([("vote_count", -1), ("created_at", -1), ("_id", -1)], name="post_top_feed")
    comments = get_collection(COMMENTS_COLLECTION)
    await comments.create_index([("post_id", 1), ("created_at", 1), ("_id", 1)], name="comment_thread")
    await comments.create_index([("author_id", 1)], name="comment_author")
    votes = get_collection(VOTES_COLLECTION)
    await votes.create_index([("user_id", 1), ("target_type", 1), ("target_id", 1)], name="viewer_votes")
    await votes.create_index([("target_type", 1), ("target_id", 1)], name="target_votes")
    _indexes_ready = True


def post_object_id(post_id: str) -> ObjectId:
    if not ObjectId.is_valid(post_id):
        raise HTTPException(status_code=400, detail="Invalid post ID.")
    return ObjectId(post_id)


def comment_object_id(comment_id: str) -> ObjectId:
    if not ObjectId.is_valid(comment_id):
        raise HTTPException(status_code=400, detail="Invalid comment ID.")
    return ObjectId(comment_id)


async def require_post(post_id: str) -> dict:
    post = await get_collection(POSTS_COLLECTION).find_one({"_id": post_object_id(post_id)})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found.")
    return post


@router.get("/posts")
async def list_posts(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=50),
    category: Optional[CommunityCategory] = Query(default=None),
    status: Optional[FeedStatus] = Query(default=None),
    q: Optional[str] = Query(default=None, max_length=MAX_SEARCH_LENGTH),
    sort: FeedSort = Query(default="new"),
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    posts = get_collection(POSTS_COLLECTION)
    await ensure_community_indexes()
    query = feed_query(category, status, q)
    count = await posts.count_documents(query)
    cursor = posts.find(query).sort(FEED_SORTS[sort]).skip(offset).limit(limit)
    page = [post async for post in cursor]
    voted = await viewer_voted_ids(db_instance.db, uid, "post", [str(post["_id"]) for post in page])
    results = [serialize_post(post, uid, str(post["_id"]) in voted) for post in page]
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
    return {"post": await serialize_for_viewer(await require_post(post_id), uid)}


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
    await delete_post_cascade(db_instance.db, ObjectId(post_id))
    return {"message": "Post deleted.", "post_id": post_id}


@router.get("/posts/{post_id}/comments")
async def list_comments(
    post_id: str,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    post = await require_post(post_id)
    accepted_id = post.get("accepted_comment_id")
    await ensure_community_indexes()
    comments = get_collection(COMMENTS_COLLECTION)
    query = {"post_id": post_id}
    count = await comments.count_documents(query)
    cursor = comments.find(query).sort([("created_at", 1), ("_id", 1)]).skip(offset).limit(limit)
    page = [comment async for comment in cursor]
    # The accepted comment is always returned so it can be pinned, whichever page it is on.
    solution = None
    if accepted_id and ObjectId.is_valid(accepted_id):
        solution = next((c for c in page if str(c["_id"]) == accepted_id), None) or await comments.find_one(
            {"_id": ObjectId(accepted_id), "post_id": post_id}
        )
    ids = [str(c["_id"]) for c in page] + ([accepted_id] if solution else [])
    voted = await viewer_voted_ids(db_instance.db, uid, "comment", ids)

    def serialize(comment):
        return serialize_comment(comment, uid, str(comment["_id"]) in voted, accepted_id)

    return {
        "count": count, "offset": offset, "limit": limit,
        "results": [serialize(comment) for comment in page],
        "solution": serialize(solution) if solution else None,
    }


@router.post("/posts/{post_id}/comments", status_code=201)
async def create_comment(
    post_id: str,
    payload: CommunityCommentCreate,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    post = await require_post(post_id)
    await ensure_community_indexes()
    comments = get_collection(COMMENTS_COLLECTION)
    document = {
        "post_id": post_id,
        "author_id": uid,
        "author_name": await lookup_author_name(uid),
        "body": payload.body,
        "vote_count": 0,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    result = await comments.insert_one(document)
    document["_id"] = result.inserted_id
    counted = await get_collection(POSTS_COLLECTION).update_one(
        {"_id": post["_id"]}, {"$inc": {"comment_count": 1}}
    )
    if counted.matched_count == 0:
        # The post was deleted while this comment was being saved.
        await comments.delete_one({"_id": result.inserted_id})
        raise HTTPException(status_code=404, detail="Post not found.")
    return {"comment": serialize_comment(document, uid)}


@router.delete("/comments/{comment_id}")
async def delete_comment(
    comment_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    comments = get_collection(COMMENTS_COLLECTION)
    query = {"_id": comment_object_id(comment_id), "author_id": uid}
    comment = await comments.find_one(query)
    # Another member's comment gets the same 404 as a missing one.
    if not comment or (await comments.delete_one(query)).deleted_count == 0:
        raise HTTPException(status_code=404, detail="Comment not found.")
    await delete_comment_votes(db_instance.db, [comment_id])
    if ObjectId.is_valid(comment.get("post_id")):
        parent_id = ObjectId(comment["post_id"])
        await get_collection(POSTS_COLLECTION).update_one(
            {"_id": parent_id, "comment_count": {"$gt": 0}},
            {"$inc": {"comment_count": -1}},
        )
        await clear_accepted_solution(db_instance.db, parent_id, comment_id)
    return {"message": "Comment deleted.", "comment_id": comment_id}


async def require_own_post(post_id: str, uid: str) -> dict:
    post = await require_post(post_id)
    if post.get("author_id") != uid:
        raise HTTPException(status_code=403, detail="Only the post author can choose a solution.")
    return post


async def serialize_for_viewer(post: dict, uid: str) -> dict:
    post_id = str(post["_id"])
    voted = await viewer_voted_ids(db_instance.db, uid, "post", [post_id])
    return serialize_post(post, uid, post_id in voted)


@router.put("/posts/{post_id}/solution")
async def mark_solution(
    post_id: str,
    payload: CommunitySolutionUpdate,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    post = await require_own_post(post_id, uid)
    comment_id = payload.comment_id
    comments = get_collection(COMMENTS_COLLECTION)
    if not await comments.find_one({"_id": comment_object_id(comment_id), "post_id": post_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Comment not found on this post.")

    posts = get_collection(POSTS_COLLECTION)
    result = await posts.update_one(
        {"_id": post["_id"], "author_id": uid},
        {"$set": {"solved": True, "accepted_comment_id": comment_id}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Post not found.")
    # The comment may have been deleted between the check and the update.
    if not await comments.find_one({"_id": ObjectId(comment_id)}, {"_id": 1}):
        await clear_accepted_solution(db_instance.db, post["_id"], comment_id)
        raise HTTPException(status_code=404, detail="Comment not found on this post.")
    return {"post": await serialize_for_viewer(await require_post(post_id), uid)}


@router.delete("/posts/{post_id}/solution")
async def clear_solution(
    post_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    uid = firebase_uid(current_user)
    post = await require_own_post(post_id, uid)
    await get_collection(POSTS_COLLECTION).update_one(
        {"_id": post["_id"], "author_id": uid},
        {"$set": {"solved": False, "accepted_comment_id": None}},
    )
    return {"post": await serialize_for_viewer(await require_post(post_id), uid)}


async def _set_vote(target_type: VoteTarget, target_id: str, current_user: dict, voted: bool):
    uid = firebase_uid(current_user)
    object_id = post_object_id(target_id) if target_type == "post" else comment_object_id(target_id)
    collection = get_collection(VOTE_TARGETS[target_type])
    not_found = "Post not found." if target_type == "post" else "Comment not found."
    if not await collection.find_one({"_id": object_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail=not_found)
    await ensure_community_indexes()
    if voted:
        await add_vote(db_instance.db, target_type, target_id, uid)
    else:
        await remove_vote(db_instance.db, target_type, target_id, uid)
    target = await collection.find_one({"_id": object_id}, {"vote_count": 1})
    if not target:
        raise HTTPException(status_code=404, detail=not_found)
    return {"vote_count": target.get("vote_count") or 0, "viewer_has_voted": voted}


@router.put("/posts/{post_id}/vote")
async def upvote_post(post_id: str, current_user: dict = Depends(require_firebase_user)):
    return await _set_vote("post", post_id, current_user, True)


@router.delete("/posts/{post_id}/vote")
async def remove_post_vote(post_id: str, current_user: dict = Depends(require_firebase_user)):
    return await _set_vote("post", post_id, current_user, False)


@router.put("/comments/{comment_id}/vote")
async def upvote_comment(comment_id: str, current_user: dict = Depends(require_firebase_user)):
    return await _set_vote("comment", comment_id, current_user, True)


@router.delete("/comments/{comment_id}/vote")
async def remove_comment_vote(comment_id: str, current_user: dict = Depends(require_firebase_user)):
    return await _set_vote("comment", comment_id, current_user, False)
