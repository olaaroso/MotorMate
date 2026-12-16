from datetime import datetime, timezone
from typing import Any, Dict, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import is_preconfigured_admin
from app.core.config import settings
from app.core.database import db_instance
from app.core.firebase_auth import firebase_uid, require_firebase_user
from app.models.user import (
    AdminAccessRequestCreate,
    AdminAccessRequestReview,
    SupportTicketCreate,
    SupportTicketUpdate,
)
from app.services.notifications import create_notification

router = APIRouter(prefix="/api/admin", tags=["Admin & Support"])


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _get_db():
    if db_instance.db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable.",
        )
    return db_instance.db


def _serialize_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(doc)
    if "_id" in out:
        out["id"] = str(out.pop("_id"))
    for key, val in list(out.items()):
        if isinstance(val, datetime):
            out[key] = val.isoformat()
    return out


async def _get_effective_role(db, uid: str, email: Optional[str]) -> str:
    if is_preconfigured_admin(email):
        return "admin"
    user_doc = await db["users"].find_one({"uid": uid})
    if not user_doc and email:
        user_doc = await db["users"].find_one({"email": email.strip().lower()})
    if user_doc and user_doc.get("role"):
        return str(user_doc["role"]).strip().lower()
    return "personal"


async def _get_admin_uids(db) -> set[str]:
    admin_uids: set[str] = set()
    query = {
        "$or": [
            {"role": "admin"},
            {"email": {"$in": list(settings.admin_emails)}},
        ]
    }
    async for doc in db["users"].find(query, {"uid": 1}):
        if doc.get("uid"):
            admin_uids.add(str(doc["uid"]))
    return admin_uids


async def require_admin_user(user: Dict[str, Any] = Depends(require_firebase_user)) -> Dict[str, Any]:
    db = _get_db()
    uid = firebase_uid(user)
    email = user.get("email")
    role = await _get_effective_role(db, uid, email)
    if role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required.",
        )
    return {**user, "uid": uid, "role": "admin"}


def _parse_object_id(raw_id: str) -> ObjectId:
    try:
        return ObjectId(raw_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid record ID.") from exc


def _ticket_user_destination(ticket: Dict[str, Any]) -> str:
    if ticket.get("source") == "tool_rental" or ticket.get("rental_id"):
        return "/rentals"
    return "/help"


@router.get("/me")
async def get_admin_session_info(user: Dict[str, Any] = Depends(require_firebase_user)):
    db = _get_db()
    uid = firebase_uid(user)
    email = (user.get("email") or "").strip().lower() or None
    role = await _get_effective_role(db, uid, email)
    if role == "admin" and email and email in settings.admin_emails:
        await db["users"].update_one(
            {"uid": uid},
            {
                "$set": {
                    "uid": uid,
                    "email": email,
                    "role": "admin",
                    "updated_at": _utc_now(),
                },
                "$setOnInsert": {"created_at": _utc_now()},
            },
            upsert=True,
        )
    return {"uid": uid, "email": email, "role": role, "is_admin": role == "admin"}


# --- Admin Access Requests ---


@router.post("/access-requests", status_code=status.HTTP_201_CREATED)
async def submit_access_request(
        payload: AdminAccessRequestCreate,
        user: Dict[str, Any] = Depends(require_firebase_user),
):
    db = _get_db()
    uid = firebase_uid(user)
    email = (user.get("email") or "").strip().lower()
    role = await _get_effective_role(db, uid, email or None)

    if role == "admin":
        return {"status": "already_admin", "role": "admin"}

    existing_pending = await db["admin_access_requests"].find_one(
        {"requester_uid": uid, "status": "pending"}
    )
    if existing_pending:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have a pending admin access request.",
        )

    now = _utc_now()
    doc = {
        "requester_uid": uid,
        "requester_email": email,
        "requester_name": payload.requester_name or user.get("name") or email,
        "current_role": role,
        "reason": payload.reason.strip(),
        "status": "pending",
        "admin_notes": None,
        "reviewed_by_uid": None,
        "reviewed_at": None,
        "created_at": now,
        "updated_at": now,
    }
    result = await db["admin_access_requests"].insert_one(doc)
    doc["_id"] = result.inserted_id

    for admin_uid in await _get_admin_uids(db):
        await create_notification(
            user_id=admin_uid,
            title="New Admin Access Request",
            message=f"{doc['requester_name']} requested admin access: {doc['reason'][:120]}",
            destination="/admin",
        )

    return _serialize_doc(doc)


@router.get("/access-requests/mine")
async def get_my_access_requests(user: Dict[str, Any] = Depends(require_firebase_user)):
    db = _get_db()
    uid = firebase_uid(user)
    cursor = db["admin_access_requests"].find({"requester_uid": uid}).sort("created_at", -1)
    items = [_serialize_doc(doc) async for doc in cursor]
    return {"requests": items}


@router.get("/access-requests")
async def list_access_requests(
        status_filter: Optional[str] = Query(default=None, alias="status"),
        _admin: Dict[str, Any] = Depends(require_admin_user),
):
    db = _get_db()
    query: Dict[str, Any] = {}
    if status_filter and status_filter != "all":
        query["status"] = status_filter
    cursor = db["admin_access_requests"].find(query).sort("created_at", -1)
    items = [_serialize_doc(doc) async for doc in cursor]
    return {"requests": items}


@router.patch("/access-requests/{request_id}")
async def review_access_request(
        request_id: str,
        payload: AdminAccessRequestReview,
        admin: Dict[str, Any] = Depends(require_admin_user),
):
    db = _get_db()
    oid = _parse_object_id(request_id)
    req_doc = await db["admin_access_requests"].find_one({"_id": oid})
    if not req_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Access request not found.")

    now = _utc_now()
    update_fields: Dict[str, Any] = {
        "status": payload.decision,
        "admin_notes": payload.admin_notes,
        "reviewed_by_uid": admin["uid"],
        "reviewed_at": now,
        "updated_at": now,
    }
    await db["admin_access_requests"].update_one({"_id": oid}, {"$set": update_fields})

    requester_uid = req_doc.get("requester_uid")
    if payload.decision == "approved" and requester_uid:
        await db["users"].update_one(
            {"uid": requester_uid},
            {
                "$set": {"role": "admin", "updated_at": now},
                "$setOnInsert": {
                    "uid": requester_uid,
                    "email": req_doc.get("requester_email"),
                    "created_at": now,
                },
            },
            upsert=True,
        )

    if requester_uid:
        decision_label = "Approved" if payload.decision == "approved" else "Denied"
        note_suffix = f" Note: {payload.admin_notes.strip()}" if payload.admin_notes and payload.admin_notes.strip() else ""
        await create_notification(
            user_id=str(requester_uid),
            title=f"Admin Access Request {decision_label}",
            message=f"Your admin access request was {payload.decision}.{note_suffix}",
            destination="/admin" if payload.decision == "approved" else "/help",
        )

    updated = await db["admin_access_requests"].find_one({"_id": oid})
    return _serialize_doc(updated)


# --- Dispute & Support Tickets ---


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
async def create_ticket(
        payload: SupportTicketCreate,
        user: Dict[str, Any] = Depends(require_firebase_user),
):
    db = _get_db()
    uid = firebase_uid(user)
    email = (user.get("email") or "").strip().lower()
    now = _utc_now()

    other_party_uid = (payload.other_party_uid or "").strip() or None
    doc = {
        "reporter_uid": uid,
        "reporter_email": email,
        "source": payload.source,
        "category": payload.category.strip(),
        "subject": payload.subject.strip(),
        "description": payload.description.strip(),
        "rental_id": payload.rental_id,
        "tool_id": payload.tool_id,
        "tool_name": payload.tool_name,
        "appointment_id": payload.appointment_id,
        "other_party_uid": other_party_uid,
        "other_party_email": payload.other_party_email,
        "evidence_urls": payload.evidence_urls,
        "context": payload.context,
        "status": "open",
        "admin_notes": None,
        "resolution_summary": None,
        "follow_ups": [],
        "created_at": now,
        "updated_at": now,
    }
    result = await db["support_tickets"].insert_one(doc)
    doc["_id"] = result.inserted_id

    for admin_uid in await _get_admin_uids(db):
        await create_notification(
            user_id=admin_uid,
            title="New Support / Dispute Ticket",
            message=f"[{doc['category']}] {doc['subject']}",
            destination="/admin",
        )

    if other_party_uid and other_party_uid != uid:
        await create_notification(
            user_id=other_party_uid,
            title="Rental Issue Reported",
            message=f"An issue was opened regarding {doc['tool_name'] or 'your rental'}: {doc['subject']}",
            destination=_ticket_user_destination(doc),
        )

    return _serialize_doc(doc)


@router.get("/tickets/mine")
async def list_my_tickets(user: Dict[str, Any] = Depends(require_firebase_user)):
    db = _get_db()
    uid = firebase_uid(user)
    cursor = (
        db["support_tickets"]
        .find({"$or": [{"reporter_uid": uid}, {"other_party_uid": uid}]})
        .sort("created_at", -1)
    )
    items = [_serialize_doc(doc) async for doc in cursor]
    return {"tickets": items}


@router.get("/tickets")
async def list_all_tickets(
        status_filter: Optional[str] = Query(default=None, alias="status"),
        source: Optional[str] = Query(default=None),
        _admin: Dict[str, Any] = Depends(require_admin_user),
):
    db = _get_db()
    query: Dict[str, Any] = {}
    if status_filter and status_filter != "all":
        query["status"] = status_filter
    if source and source != "all":
        query["source"] = source
    cursor = db["support_tickets"].find(query).sort("created_at", -1)
    items = [_serialize_doc(doc) async for doc in cursor]
    return {"tickets": items}


@router.patch("/tickets/{ticket_id}")
async def update_ticket(
        ticket_id: str,
        payload: SupportTicketUpdate,
        admin: Dict[str, Any] = Depends(require_admin_user),
):
    db = _get_db()
    oid = _parse_object_id(ticket_id)
    ticket_doc = await db["support_tickets"].find_one({"_id": oid})
    if not ticket_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")

    now = _utc_now()
    set_fields: Dict[str, Any] = {"updated_at": now}
    if payload.status is not None:
        set_fields["status"] = payload.status
    if payload.admin_notes is not None:
        set_fields["admin_notes"] = payload.admin_notes
    if payload.resolution_summary is not None:
        set_fields["resolution_summary"] = payload.resolution_summary

    clean_follow_up = (
        payload.follow_up_message.strip()
        if payload.follow_up_message and payload.follow_up_message.strip()
        else None
    )

    update_ops: Dict[str, Any] = {"$set": set_fields}
    if clean_follow_up:
        update_ops["$push"] = {
            "follow_ups": {
                "author_uid": admin["uid"],
                "author_email": admin.get("email"),
                "message": clean_follow_up,
                "created_at": now.isoformat(),
            }
        }

    await db["support_tickets"].update_one({"_id": oid}, update_ops)
    updated = await db["support_tickets"].find_one({"_id": oid})

    recipient_uids = {
        str(uid)
        for uid in (ticket_doc.get("reporter_uid"), ticket_doc.get("other_party_uid"))
        if uid and str(uid) != admin["uid"]
    }

    status_changed = payload.status is not None and payload.status != ticket_doc.get("status")
    resolution_added = (
            payload.resolution_summary is not None
            and payload.resolution_summary.strip()
            and payload.resolution_summary.strip() != (ticket_doc.get("resolution_summary") or "").strip()
    )

    if recipient_uids and (status_changed or resolution_added or clean_follow_up):
        subject_label = ticket_doc.get("subject") or "your ticket"
        if payload.status in ("resolved", "closed") and status_changed:
            title = f"Ticket {payload.status.capitalize()}"
            message = f"\"{subject_label}\" was marked {payload.status}."
        elif status_changed:
            title = "Ticket Status Updated"
            message = f"\"{subject_label}\" is now {payload.status.replace('_', ' ')}."
        elif clean_follow_up:
            title = "New Admin Follow-Up"
            message = f"Admin replied on \"{subject_label}\": {clean_follow_up[:120]}"
        else:
            title = "Ticket Resolution Updated"
            message = f"A resolution summary was posted for \"{subject_label}\"."

        dest = _ticket_user_destination(ticket_doc)
        for recipient_uid in recipient_uids:
            await create_notification(
                user_id=recipient_uid,
                title=title,
                message=message,
                destination=dest,
            )

    return _serialize_doc(updated)
