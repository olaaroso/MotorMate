"""Retry a verified self-deletion across Firebase and MongoDB after process restarts."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from fastapi.concurrency import run_in_threadpool
from firebase_admin import auth, firestore

from app.core.database import db_instance
from app.core.firebase_auth import _firebase_app
from app.services.community import remove_account_community_data
from app.services.mechanic_reviews import remove_account_reviews

logger = logging.getLogger("vehicle_api")


async def queue_deletion(database, uid):
    now = datetime.now(timezone.utc)
    await database["account_deletions"].update_one(
        {"_id": uid}, {"$setOnInsert": {"next_attempt": now}}, upsert=True
    )


def remove_firebase_records(uid):
    app = _firebase_app()
    try:
        auth.delete_user(uid, app=app)
    except auth.UserNotFoundError:
        pass
    firestore.client(app=app).collection("users").document(uid).delete()


async def process_deletion(database, uid):
    await run_in_threadpool(remove_firebase_records, uid)
    for collection, key in (
        ("users", "uid"), ("vehicles", "owner_id"), ("service_history", "owner_id"),
        ("notifications", "user_id"), ("owner_handoff_defaults", "owner_id"),
        ("tool_handoff_details", "owner_id"),
    ):
        await database[collection].delete_many({key: uid})
    # Older handoff records can have only a listing ID. Resolve ownership before removing the listings.
    async for listing in database["tool_listings"].find({"owner_id": uid}, {"_id": 1}):
        await database["tool_handoff_details"].delete_many({"listing_id": str(listing["_id"])})
    await database["tool_listings"].delete_many({"owner_id": uid})
    await remove_account_reviews(database, uid)
    await remove_account_community_data(database, uid)
    await database["mechanics"].delete_many({"$or": [
        {"owner_id": uid}, {"owner_id": {"$in": [None, ""]}, "uid": uid},
    ]})
    # Requests, message threads and handoff snapshots are shared with the other participant.
    await database["account_deletions"].delete_one({"_id": uid})


async def retry_deletions(database):
    jobs = database["account_deletions"]
    now = datetime.now(timezone.utc)
    async for job in jobs.find({"next_attempt": {"$lte": now}}).sort("next_attempt", 1).limit(25):
        uid = job["_id"]
        # One worker claims the job. A stopped worker loses its lease automatically.
        claim = await jobs.update_one(
            {"_id": uid, "next_attempt": job["next_attempt"]},
            {"$set": {"next_attempt": now + timedelta(minutes=5)}},
        )
        if claim.matched_count:
            try:
                await process_deletion(database, uid)
            except Exception:
                logger.error("Account cleanup incomplete. The queued deletion will retry.")


async def account_deletion_worker():
    while True:
        try:
            if db_instance.db is not None:
                await retry_deletions(db_instance.db)
        except Exception:
            logger.error("Account deletion queue unavailable. Retrying.")
        await asyncio.sleep(15)
