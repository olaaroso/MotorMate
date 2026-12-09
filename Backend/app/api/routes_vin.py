from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import db_instance
from app.core.firebase_auth import require_firebase_user, require_matching_uid, firebase_uid
from app.services.vin_service import vin_decoder
from app.services.powertrain import decoded_fields, resolve_powertrain


router = APIRouter(
    prefix="/api/vin",
    tags=["VIN Lookup"],
)


class VinRegistrationRequest(BaseModel):
    vin: str
    owner_id: str
    current_mileage: Optional[int] = 0
    driving_habits: Optional[str] = "City Commute"


class ManualVehicleRequest(BaseModel):
    owner_id: str
    make: str
    model: str
    year: int
    current_mileage: Optional[int] = 0
    driving_habits: Optional[str] = "City Commute"
    vin: Optional[str] = None


class VehicleUpdateRequest(BaseModel):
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

    new_vehicle = {
        "owner_id": owner_id,
        "vin": (
            request.vin.upper().strip()
            if request.vin
            else None
        ),
        "powertrain": "unknown",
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
        if value is not None and key != "owner_id"
    }

    if "make" in update_data and update_data["make"]:
        update_data["make"] = update_data["make"].strip().title()
    if "model" in update_data and update_data["model"]:
        update_data["model"] = update_data["model"].strip().title()

    if not update_data:
        raise HTTPException(
            status_code=400,
            detail="No valid fields provided for update.",
        )

    owner_id = (require_matching_uid(request.owner_id, current_user)
                if request.owner_id is not None else firebase_uid(current_user))
    query = {"_id": ObjectId(vehicle_id), "owner_id": owner_id}

    try:
        vehicles_collection = get_vehicles_collection()

        result = await vehicles_collection.update_one(
            query,
            {"$set": update_data},
        )

        if result.matched_count == 0:
            raise HTTPException(
                status_code=404,
                detail="Vehicle not found or owner mismatch.",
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
