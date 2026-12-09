from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import db_instance
from app.core.firebase_auth import require_firebase_user, require_matching_uid, optional_firebase_user
from app.services.ml_service import predict_maintenance
from app.services.maintenance_history import history_adjusted_prediction
from app.services.vin_service import vin_decoder
from app.services.powertrain import decoded_fields, resolve_powertrain

router = APIRouter(prefix="/api/predict", tags=["Repair Predictions"])


class PredictionRequest(BaseModel):
    vin: str
    mileage: int = Field(..., ge=0)
    driving_habits: str = "City Commute"
    climate_condition: str = "Moderate"
    primary_usage: str = "Daily Commuting"
    recent_major_service: str = "Not Sure"
    owner_id: Optional[str] = None


class VehiclePredictionRequest(BaseModel):
    owner_id: str
    mileage: Optional[int] = Field(default=None, ge=0)


def get_vehicles_collection():
    if db_instance.db is None:
        return None
    return db_instance.db["vehicles"]


async def create_vehicle_prediction(
        vehicle: dict,
        mileage: int,
        make: str,
        model_name: str,
        year: int,
        driving_habits: str,
        vehicles_collection,
        climate_condition: str = "Moderate",
        primary_usage: str = "Daily Commuting",
        recent_major_service: str = "Not Sure",
) -> dict:
    powertrain = await resolve_powertrain(vehicle, vehicles_collection)
    prediction_results = await predict_maintenance(
        powertrain=powertrain,
        fuel_type=" ".join(str(vehicle.get(k) or "") for k in ("fuel_type", "secondary_fuel_type")),
        make=make,
        model_name=model_name,
        year=year,
        mileage=mileage,
        driving_habits=driving_habits,
        climate_condition=climate_condition,
        primary_usage=primary_usage,
        recent_major_service=recent_major_service,
    )
    if prediction_results["status"] == "error":
        raise HTTPException(status_code=500, detail="Inference failed")

    generated_at = datetime.now(timezone.utc).isoformat()
    vehicle_id = str(vehicle["_id"])
    prediction_snapshot = {
        "model_version": prediction_results["model_version"],
        "powertrain": powertrain,
        "mileage": mileage,
        "generated_at": generated_at,
        "upcoming_repairs": prediction_results["predictions"],
    }
    model_profile = {
        "version": prediction_results["model_version"],
        "vehicle_id": vehicle_id,
        "make": make,
        "model": model_name,
        "year": year,
        "driving_habits": driving_habits,
        "climate_condition": climate_condition,
        "primary_usage": primary_usage,
        "recent_major_service": recent_major_service,
        "updated_at": generated_at,
    }
    result = await vehicles_collection.update_one(
        {"_id": vehicle["_id"], "owner_id": vehicle["owner_id"]},
        {
            "$set": {
                "maintenance_model_profile": model_profile,
                "maintenance_prediction": prediction_snapshot,
            }
        },
    )
    if not result.matched_count:
        raise HTTPException(404, "Vehicle not found.")
    adjusted = await history_adjusted_prediction(db_instance.db, vehicle, prediction_snapshot)
    return {
        "vehicle_id": vehicle_id,
        "vehicle": {
            "Make": make,
            "Model": model_name,
            "ModelYear": str(year),
        },
        "mileage_analyzed": mileage,
        "upcoming_repairs": adjusted["upcoming_repairs"],
        "model_version": prediction_results["model_version"],
        "generated_at": generated_at,
        "prediction": adjusted,
    }


@router.post("/")
async def get_prediction(
    request: PredictionRequest,
    current_user: dict | None = Depends(optional_firebase_user),
):
    owner_id = (require_matching_uid(request.owner_id, current_user)
                if request.owner_id is not None else None)
    vin = request.vin.upper().strip()
    if len(vin) != 17:
        raise HTTPException(status_code=400, detail="Invalid VIN length")

    vehicle_data = await vin_decoder.get_basic_info(vin)
    if "error" in vehicle_data or vehicle_data.get("ErrorCode") not in ["0", "1"]:
        raise HTTPException(status_code=400, detail="Failed to decode VIN")

    try:
        year = int(vehicle_data.get("ModelYear"))
    except (TypeError, ValueError):
        year = 2010

    driving_habits = request.driving_habits
    climate_condition = request.climate_condition
    primary_usage = request.primary_usage
    recent_major_service = request.recent_major_service

    try:
        vehicles_collection = get_vehicles_collection()
        vehicle_query = {"vin": vin}
        if owner_id is not None:
            vehicle_query["owner_id"] = owner_id
        vehicle = (
            await vehicles_collection.find_one(vehicle_query)
            if vehicles_collection is not None and owner_id is not None
            else None
        )
        if vehicle:
            driving_habits = vehicle.get("driving_habits", driving_habits)
            climate_condition = vehicle.get("climate_condition", climate_condition)
            primary_usage = vehicle.get("primary_usage", primary_usage)
            recent_major_service = vehicle.get("recent_major_service", recent_major_service)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Vehicle data is unavailable.") from exc

    if vehicle and vehicles_collection is not None:
        await resolve_powertrain(vehicle, vehicles_collection, vehicle_data)
        try:
            vehicle_year = int(vehicle.get("year") or year)
        except (TypeError, ValueError):
            vehicle_year = year
        return await create_vehicle_prediction(
            vehicle=vehicle,
            mileage=request.mileage,
            make=vehicle.get("make", vehicle_data.get("Make", "Unknown")),
            model_name=vehicle.get("model", vehicle_data.get("Model", "Unknown")),
            year=vehicle_year,
            driving_habits=driving_habits,
            climate_condition=climate_condition,
            primary_usage=primary_usage,
            recent_major_service=recent_major_service,
            vehicles_collection=vehicles_collection,
        )

    fields = decoded_fields(vehicle_data)
    prediction_results = await predict_maintenance(
        powertrain=fields["powertrain"],
        fuel_type=" ".join(str(fields.get(k) or "") for k in ("fuel_type", "secondary_fuel_type")),
        make=vehicle_data.get("Make", "Unknown"),
        model_name=vehicle_data.get("Model", "Unknown"),
        year=year,
        mileage=request.mileage,
        driving_habits=driving_habits,
        climate_condition=climate_condition,
        primary_usage=primary_usage,
        recent_major_service=recent_major_service,
    )
    if prediction_results["status"] == "error":
        raise HTTPException(status_code=500, detail="Inference failed")
    return {
        "vehicle": vehicle_data,
        "mileage_analyzed": request.mileage,
        "upcoming_repairs": prediction_results["predictions"],
        "model_version": prediction_results["model_version"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/vehicle/{vehicle_id}")
async def predict_registered_vehicle(
        vehicle_id: str,
        request: VehiclePredictionRequest,
        current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(request.owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(status_code=400, detail="Invalid vehicle ID.")
    vehicles_collection = get_vehicles_collection()
    if vehicles_collection is None:
        raise HTTPException(status_code=503, detail="Database is not connected.")

    vehicle = await vehicles_collection.find_one(
        {"_id": ObjectId(vehicle_id), "owner_id": owner_id}
    )
    if vehicle is None:
        raise HTTPException(status_code=404, detail="Vehicle not found.")

    try:
        year = int(vehicle.get("year") or 2010)
    except (TypeError, ValueError):
        year = 2010
    mileage = request.mileage
    if mileage is None:
        mileage = int(vehicle.get("current_mileage") or 0)

    return await create_vehicle_prediction(
        vehicle=vehicle,
        mileage=mileage,
        make=vehicle.get("make", "Unknown"),
        model_name=vehicle.get("model", "Unknown"),
        year=year,
        driving_habits=vehicle.get("driving_habits", "City Commute"),
        climate_condition=vehicle.get("climate_condition", "Moderate"),
        primary_usage=vehicle.get("primary_usage", "Daily Commuting"),
        recent_major_service=vehicle.get("recent_major_service", "Not Sure"),
        vehicles_collection=vehicles_collection,
    )


def saved_questionnaire(vehicle: dict):
    defaults = {"climate_condition": "Moderate", "primary_usage": "Daily Commuting",
                "recent_major_service": "Not Sure"}
    if all(vehicle.get(key) for key in defaults):
        return {key: vehicle[key] for key in defaults}
    # Older clients sometimes saved answers only in the model profile. Plain inference
    # also produced that profile with default values, so those values alone prove nothing.
    profile = vehicle.get("maintenance_model_profile") or {}
    if all(profile.get(key) for key in defaults) and any(profile[key] != default for key, default in defaults.items()):
        return {key: profile[key] for key in defaults}
    return None


@router.get("/vehicle/{vehicle_id}")
async def get_vehicle_prediction(
    vehicle_id: str,
    owner_id: str,
    current_user: dict = Depends(require_firebase_user),
):
    owner_id = require_matching_uid(owner_id, current_user)
    if not ObjectId.is_valid(vehicle_id):
        raise HTTPException(status_code=400, detail="Invalid vehicle ID.")
    if db_instance.db is None:
        raise HTTPException(status_code=503, detail="Database is not connected.")

    vehicle = await db_instance.db["vehicles"].find_one(
        {"_id": ObjectId(vehicle_id), "owner_id": owner_id}
    )
    if vehicle is None:
        raise HTTPException(status_code=404, detail="Vehicle not found.")

    powertrain = await resolve_powertrain(vehicle, db_instance.db["vehicles"])
    return {
        "vehicle_id": vehicle_id,
        "powertrain": powertrain,
        "fuel_type": vehicle.get("fuel_type"),
        "secondary_fuel_type": vehicle.get("secondary_fuel_type"),
        "powertrain_source": vehicle.get("powertrain_source"),
        "model_profile": vehicle.get("maintenance_model_profile"),
        "questionnaire": saved_questionnaire(vehicle),
        "prediction": await history_adjusted_prediction(
            db_instance.db, vehicle, vehicle.get("maintenance_prediction")
        ),
    }
