import json
import os
import urllib.error
import urllib.request
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.core.database import db_instance

try:
    from firebase_admin import auth as firebase_auth
except ImportError:
    firebase_auth = None

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class DirectPasswordReset(BaseModel):
    email: str
    verification_name: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=6)


@router.post("/reset-password-direct")
async def reset_password_direct(payload: DirectPasswordReset):
    """
    Allows password resets for demo/test accounts where email links cannot be received,
    after verifying the account's email and registered first name or shop name.
    """
    email = payload.email.strip().lower()
    verify_name = payload.verification_name.strip().lower()

    if db_instance.db is None:
        raise HTTPException(status_code=503, detail="Database is not connected.")

    user_doc = await db_instance.db["users"].find_one(
        {"email": {"$regex": f"^{email}$", "$options": "i"}}
    )

    if not user_doc:
        raise HTTPException(status_code=404, detail="No account found with that email address.")

    candidates = [
        str(user_doc.get("firstName") or ""),
        str(user_doc.get("first_name") or ""),
        str(user_doc.get("name") or ""),
        str(user_doc.get("shop_name") or ""),
    ]
    if not any(c.strip().lower() == verify_name for c in candidates if c.strip()):
        raise HTTPException(
            status_code=403,
            detail="Verification name did not match our records for this email.",
        )

    uid = str(user_doc.get("uid") or "").strip()

    if firebase_auth is not None and uid:
        try:
            firebase_auth.update_user(uid, password=payload.new_password)
            return {"message": "Password reset successfully. You can now log in with your new password."}
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Could not update password: {str(exc)}")

    raise HTTPException(
        status_code=501,
        detail="Server-side Firebase Admin is not configured yet. Install firebase-admin or update password while signed in under Account Settings.",
    )


@router.delete("/account/{uid}")
async def delete_user_records(uid: str):
    """Cleans up user records in MongoDB when an account is deleted."""
    if db_instance.db is not None:
        await db_instance.db["users"].delete_many({"uid": uid})
        await db_instance.db["vehicles"].delete_many({"owner_id": uid})
        await db_instance.db["notifications"].delete_many({"user_id": uid})
        await db_instance.db["mechanics"].delete_many({"uid": uid})
    return {"message": "User records deleted."}