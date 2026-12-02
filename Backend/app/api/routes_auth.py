from time import time

from fastapi import APIRouter, Depends, HTTPException

from app.core.database import db_instance
from app.core.firebase_auth import firebase_uid, require_firebase_user
from app.services.account_deletion import queue_deletion

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.delete("/account", status_code=202)
async def delete_account(user: dict = Depends(require_firebase_user)):
    uid = firebase_uid(user)
    auth_time = user.get("auth_time")
    if type(auth_time) not in (int, float) or not 0 <= time() - auth_time <= 300:
        raise HTTPException(401, "Sign in again before deleting your account.")
    if db_instance.db is None:
        raise HTTPException(503, "Account deletion is temporarily unavailable.")
    await queue_deletion(db_instance.db, uid)
    return {"status": "accepted"}
