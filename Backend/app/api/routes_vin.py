from datetime import datetime, timezone
from typing import Optional, Literal
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import db_instance
from app.core.firebase_auth import require_firebase_user, require_matching_uid, firebase_uid
from app.services.vin_service import vin_decoder
from app.services.powertrain import decoded_fields, resolve_powertrain, manual_fields
from app.services.mileage_history import reading, mileage_update, summarize_mileage


router = APIRouter(
    prefix="/api/vin",
    tags=["VIN Lookup"],
)


class VinRegistrationRequest(BaseModel):
    vin: str
    owner_id: str
    current_mileage: Optional[int] = Field(default=0, ge=0)
    driving_habits: Optional[str] = "City Commute"


class ManualVehicleRequest(BaseModel):
    powertrain_selection: Literal["unknown", "electric", "gasoline", "diesel", "hybrid", "hybrid_gasoline", "hybrid_diesel"] = "unknown"
    owner_id: str
    make: str
    model: str
    year: int
    current_mileage: Optional[int] = Field(default=0, ge=0)
    driving_habits: Optional[str] = "City Commute"
    vin: Optional[str] = None


class VehicleUpdateRequest(BaseModel):
    powertrain_selection: Optional[Literal["unknown", "electric", "gasoline", "diesel", "hybrid", "hybrid_gasoline", "hybrid_diesel"]] = None
    mileage_source: Optional[Literal["owner_edit", "service_confirmation"]] = None
    owner_id: Optional[str] = None
    current_mileage: Optional[int] = Field(None, ge=0)
    driving_habits: Optional[str] = None
    make: Optional[str] = None
    model: Optional[str] = None
    year: Optional[int] = None
    climate_condition: Optional[str] = Field(None, max_length=80)
    primary_usage: Optional[str] = Field(None, max_length=80)
    recent_major_service: Optional[str] = Field(None, max_length=80)


class VehicleDocumentCreate(BaseModel):
    owner_id: str
    name: str = Field(..., min_length=1, max_length=200)
    category: str = Field(default="Other", max_length=60)
    url: str = Field(..., max_length=2048, pattern=r"^https://[^/\s]+/[^\s]+$")
    file_type: Optional[str] = None


def get_vehicles_collection():
    if db_instance.db is None:
        raise HTTPException(
            status_code=503,
            detail="Database is not connected.",
        )

    return db_instance.db["vehicles"]


# =========================================================
# REGISTER VEHICLE BY VIN
# =========================================================

@router.post("/register")
async def register_and_lookup_vin(
        request: VinRegistrationRequest,
        current_user: dict = Depends(require_firebase_user),
):
    vin = request.vin.upper().strip()
    owner_id = require_matching_uid(request.owner_id, current_user)

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    if len(vin) != 17:
        raise HTTPException(
            status_code=400,
            detail="VIN must be exactly 17 characters long.",
        )

    vehicle_data = await vin_decoder.get_basic_info(vin)

    if (
            "error" in vehicle_data
            or vehicle_data.get("ErrorCode") not in ["0", "1"]
    ):
        raise HTTPException(
            status_code=400,
            detail=vehicle_data.get(
                "ErrorText",
                "Failed to decode VIN from NHTSA.",
            ),
        )

    try:
        year = int(vehicle_data.get("ModelYear"))
    except (TypeError, ValueError):
        year = None

    new_vehicle = {
        "owner_id": owner_id,
        "vin": vin,
        **decoded_fields(vehicle_data),
        "mileage_history": [reading(request.current_mileage or 0, "registration")],
        "make": vehicle_data.get("Make"),
        "model": vehicle_data.get("Model"),
        "year": year,
        "current_mileage": request.current_mileage or 0,
        "driving_habits": request.driving_habits or "City Commute",
    }

    try:
        vehicles_collection = get_vehicles_collection()

        existing_vehicle = await vehicles_collection.find_one(
            {
                "vin": vin,
                "owner_id": owner_id,
            }
        )

        if existing_vehicle:
            await resolve_powertrain(existing_vehicle, vehicles_collection, vehicle_data)
            existing_vehicle["_id"] = str(
                existing_vehicle["_id"]
            )

            return {
                "message": "Vehicle already registered",
                "vehicle_id": existing_vehicle["_id"],
                "vehicle_details": existing_vehicle,
            }

        result = await vehicles_collection.insert_one(
            new_vehicle
        )

        new_vehicle["_id"] = str(result.inserted_id)

        return {
            "message": "Vehicle successfully decoded and saved",
            "vehicle_id": str(result.inserted_id),
            "vehicle_details": new_vehicle,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Database insertion failed: {str(exc)}",
        )


# =========================================================
# MANUAL VEHICLE
# =========================================================

@router.post("/manual")
async def register_manual_vehicle(
        request: ManualVehicleRequest,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(request.owner_id, current_user)
    make = request.make.strip().title()
    model = request.model.strip().title()

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    if not make or not model:
        raise HTTPException(
            status_code=400,
            detail="Make and Model are required.",
        )

    if request.year < 1900 or request.year > 2100:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid model year.",
        )

    # The manual endpoint must not let clients override a VIN-decoded identity.
    if request.vin:
        raise HTTPException(status_code=400, detail="Use VIN registration when supplying a VIN.")

    new_vehicle = {
        "owner_id": owner_id,
        "vin": (
            request.vin.upper().strip()
            if request.vin
            else None
        ),
        **manual_fields(request.powertrain_selection),
        "mileage_history": [reading(request.current_mileage or 0, "registration")],
        "make": make,
        "model": model,
        "year": request.year,
        "current_mileage": request.current_mileage or 0,
        "driving_habits": request.driving_habits or "City Commute",
    }

    try:
        vehicles_collection = get_vehicles_collection()

        result = await vehicles_collection.insert_one(
            new_vehicle
        )

        new_vehicle["_id"] = str(result.inserted_id)

        return {
            "message": "Vehicle successfully added manually",
            "vehicle_id": str(result.inserted_id),
            "vehicle_details": new_vehicle,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Database insertion failed: {str(exc)}",
        )


# =========================================================
# GET USER VEHICLES
# =========================================================

@router.get("/vehicles/{owner_id}")
async def get_user_vehicles(
    owner_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)

    if not owner_id:
        raise HTTPException(
            status_code=400,
            detail="owner_id is required.",
        )

    try:
        vehicles_collection = get_vehicles_collection()

        vehicles = []

        cursor = vehicles_collection.find(
            {
                "owner_id": owner_id,
            }
        )

        async for vehicle in cursor:
            # No external VIN requests here: legacy records resolve in prediction/service endpoints.
            vehicle["_id"] = str(vehicle["_id"])
            vehicles.append(vehicle)

        return {
            "count": len(vehicles),
            "vehicles": vehicles,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to retrieve vehicles: {str(exc)}",
        )


# =========================================================
# UPDATE VEHICLE (MILEAGE, DRIVING HABITS, SPECS)
# =========================================================

@router.patch("/vehicles/{vehicle_id}")
async def update_vehicle(
        vehicle_id: str,
        request: VehicleUpdateRequest,
        current_user: dict = Depends(require_firebase_user),
):
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid vehicle ID format.",
        )

    update_data = {
        key: value
        for key, value in request.model_dump().items()
        if value is not None and key not in {"owner_id", "powertrain_selection", "mileage_source"}
    }

    if "make" in update_data and update_data["make"]:
        update_data["make"] = update_data["make"].strip().title()
    if "model" in update_data and update_data["model"]:
        update_data["model"] = update_data["model"].strip().title()

    if not update_data and request.powertrain_selection is None:
        raise HTTPException(
            status_code=400,
            detail="No valid fields provided for update.",
        )

    owner_id = (require_matching_uid(request.owner_id, current_user)
                if request.owner_id is not None else firebase_uid(current_user))
    query = {"_id": ObjectId(vehicle_id), "owner_id": owner_id}

    try:
        vehicles_collection = get_vehicles_collection()

        vehicle = await vehicles_collection.find_one(query)
        if vehicle is None:
            raise HTTPException(status_code=404, detail="Vehicle not found or owner mismatch.")
        if request.powertrain_selection is not None:
            if vehicle.get("vin"):
                # A manually declared VIN fallback is editable only while decoding is unresolved.
                if vehicle.get("powertrain_source") == "manual":
                    vehicle = {**vehicle, "powertrain": "unknown"}
                kind = await resolve_powertrain(vehicle, vehicles_collection)
                if kind != "unknown":
                    raise HTTPException(status_code=400, detail="Powertrain is locked to VIN-decoded information.")
            update_data.update(manual_fields(request.powertrain_selection))
        if vehicle.get("vin") and any(k in update_data for k in ("make", "model", "year")):
            raise HTTPException(status_code=400, detail="VIN-decoded identity cannot be edited.")
        if "powertrain" in update_data and update_data["powertrain"] != vehicle.get("powertrain"):
            # Do not present stale predictions after a powertrain correction.
            update_data["maintenance_prediction"] = None
        if request.mileage_source == "service_confirmation" and request.current_mileage is not None and request.current_mileage < int(vehicle.get("current_mileage") or 0):
            raise HTTPException(status_code=409, detail="The garage odometer is already higher. Refresh and try again.")
        mongo_update, guard = mileage_update(vehicle, update_data, request.mileage_source or "owner_edit")
        result = await vehicles_collection.update_one({**query, **guard}, mongo_update)

        if result.matched_count == 0:
            raise HTTPException(
                status_code=409,
                detail="Vehicle changed while saving. Refresh and try again.",
            )

        updated_vehicle = await vehicles_collection.find_one(query)
        if updated_vehicle:
            updated_vehicle["_id"] = str(updated_vehicle["_id"])

        return {
            "message": "Vehicle updated successfully.",
            "vehicle_details": updated_vehicle,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to update vehicle: {str(exc)}",
        )


# =========================================================
# VEHICLE DOCUMENTS (UPLOAD & DELETE)
# =========================================================

@router.get("/vehicles/{vehicle_id}/mileage-history")
async def get_mileage_history(vehicle_id: str, owner_id: str, current_user: dict = Depends(require_firebase_user)):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(status_code=400, detail="Invalid vehicle ID.")
    vehicle = await get_vehicles_collection().find_one({"_id": ObjectId(vehicle_id), "owner_id": owner_id})
    if vehicle is None:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    records = [r async for r in db_instance.db["service_history"].find({"vehicle_id": vehicle_id, "owner_id": owner_id})]
    return summarize_mileage(vehicle, records)


@router.post("/vehicles/{vehicle_id}/documents")
async def add_vehicle_document(
        vehicle_id: str,
        payload: VehicleDocumentCreate,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(payload.owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(status_code=400, detail="Invalid vehicle ID.")

    vehicles_collection = get_vehicles_collection()
    doc_entry = {
        "id": uuid4().hex[:12],
        "name": payload.name.strip(),
        "category": payload.category.strip() or "Other",
        "url": payload.url.strip(),
        "file_type": payload.file_type or "document",
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }

    result = await vehicles_collection.update_one(
        {"_id": ObjectId(vehicle_id), "owner_id": owner_id},
        {"$push": {"documents": doc_entry}},
    )

    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Vehicle not found or owner mismatch.")

    return {"message": "Document added.", "document": doc_entry}


@router.delete("/vehicles/{vehicle_id}/documents/{doc_id}")
async def delete_vehicle_document(
        vehicle_id: str,
        doc_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(status_code=400, detail="Invalid vehicle ID.")

    vehicles_collection = get_vehicles_collection()
    result = await vehicles_collection.update_one(
        {"_id": ObjectId(vehicle_id), "owner_id": owner_id.strip()},
        {"$pull": {"documents": {"id": doc_id}}},
    )

    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Vehicle not found or owner mismatch.")

    return {"message": "Document removed.", "document_id": doc_id}


# =========================================================
# DELETE VEHICLE
# =========================================================

@router.delete("/vehicles/{vehicle_id}")
async def delete_vehicle(
        vehicle_id: str,
        owner_id: str,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid vehicle ID.",
        )

    try:
        vehicles_collection = get_vehicles_collection()

        result = await vehicles_collection.delete_one(
            {
                "_id": ObjectId(vehicle_id),
                "owner_id": owner_id,
            }
        )

        if result.deleted_count == 0:
            raise HTTPException(
                status_code=404,
                detail="Vehicle not found.",
            )

        return {
            "message": "Vehicle removed successfully.",
            "vehicle_id": vehicle_id,
        }

    except HTTPException:
        raise

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to remove vehicle: {str(exc)}",
        )
