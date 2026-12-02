from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from app.core.database import db_instance
from app.services.location_service import LocationProviderError, location_service
from app.services.mechanic_reviews import attach_mechanic_review_stats

router = APIRouter(prefix="/api/location", tags=["Location"])


def format_mechanic_address(document: dict) -> str:
    """Build a display address from structured fields, with legacy fallback."""
    street = str(document.get("street_address") or "").strip()
    city = str(document.get("city") or "").strip()
    state = str(document.get("state") or "").strip().upper()
    zip_code = str(document.get("zip_code") or "").strip()

    if street or city or state or zip_code:
        locality = " ".join(part for part in (state, zip_code) if part)
        city_line = ", ".join(part for part in (city, locality) if part)
        return ", ".join(part for part in (street, city_line) if part)

    return str(document.get("address") or "").strip()


@router.get("/nearest-mechanics")
async def nearest_mechanics(
    address: str = Query(..., min_length=3, max_length=200, description="Customer's address or postal code"),
    radius_km: float = Query(50, gt=0, le=250, description="Maximum search distance in kilometers"),
    limit: int = Query(10, ge=1, le=50),
    service_needed: Optional[str] = Query(None, min_length=1, max_length=100),
):
    if db_instance.db is None:
        raise HTTPException(status_code=503, detail="Database is not connected.")

    try:
        customer_location = await location_service.geocode_address(address)
    except LocationProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if customer_location is None:
        raise HTTPException(status_code=404, detail="Address could not be found.")

    mechanics_collection = db_instance.db["mechanics"]
    try:
        await mechanics_collection.create_index([("location", "2dsphere")])
        mechanic_filter = {}
        if service_needed:
            mechanic_filter["services_offered"] = service_needed

        cursor = mechanics_collection.aggregate(
            [
                {
                    "$geoNear": {
                        "near": {
                            "type": "Point",
                            "coordinates": [
                                customer_location["longitude"],
                                customer_location["latitude"],
                            ],
                        },
                        "key": "location",
                        "distanceField": "distance_meters",
                        "maxDistance": radius_km * 1000,
                        "spherical": True,
                        "query": mechanic_filter,
                    }
                },
                {"$limit": limit},
                {
                    "$project": {
                        "owner_id": 1,
                        "shop_name": 1,
                        "address": 1,
                        "street_address": 1,
                        "city": 1,
                        "state": 1,
                        "zip_code": 1,
                        "phone": 1,
                        "services_offered": 1,
                        "service_estimates": 1,
                        "price_per_hour": 1,
                        "operating_hours": 1,
                        "distance_meters": 1,
                    }
                },
            ]
        )
        mechanics = await cursor.to_list(length=limit)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Failed to search nearby mechanics.") from exc

    results = [
        {
            "id": str(mechanic["_id"]),
            "mechanic_id": str(mechanic["_id"]),
            "owner_id": mechanic.get("owner_id"),
            "shop_name": mechanic.get("shop_name"),
            "address": format_mechanic_address(mechanic),
            "street_address": mechanic.get("street_address"),
            "city": mechanic.get("city"),
            "state": mechanic.get("state"),
            "zip_code": mechanic.get("zip_code"),
            "phone": mechanic.get("phone"),
            "services_offered": mechanic.get("services_offered", []),
            "services": mechanic.get("services_offered", []),
            "service_estimates": mechanic.get("service_estimates", []),
            "price_per_hour": mechanic.get("price_per_hour"),
            "operating_hours": mechanic.get("operating_hours"),
            "distance_km": round(mechanic["distance_meters"] / 1000, 2),
        }
        for mechanic in mechanics
    ]

    await attach_mechanic_review_stats(db_instance.db, results)

    return {
        "origin": {
            "address": customer_location["label"],
            "latitude": customer_location["latitude"],
            "longitude": customer_location["longitude"],
        },
        "radius_km": radius_km,
        "results": results,
        "attribution": "OpenStreetMap contributors",
    }
