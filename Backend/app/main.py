import logging
import asyncio
from contextlib import suppress
from app.services.rental_lifecycle import rental_lifecycle_worker
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    routes_auth,
    routes_diy,
    routes_location,
    routes_mechanic,
    routes_notifications,
    routes_predict,
    routes_rental_extensions,
    routes_tool_handoff,
    routes_service_history,
    routes_service_request_messages,
    routes_service_requests,
    routes_vin,
    routes_rental_messages,
)
from app.core.database import close_mongo_connection, connect_to_mongo

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)

logger = logging.getLogger("vehicle_api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_to_mongo()
    logger.info("Application startup complete")

    task = asyncio.create_task(rental_lifecycle_worker())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        await close_mongo_connection()
    logger.info("Application shutdown complete")


app = FastAPI(
    title="Vehicle Maintenance Predictor",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_requests(
    request: Request,
    call_next,
):
    logger.info("Request %s %s", request.method, request.url.path)
    response = await call_next(request)
    logger.info("Response %s for %s", response.status_code, request.url.path)
    return response


app.include_router(routes_auth.router)
app.include_router(routes_vin.router)
app.include_router(routes_predict.router)
app.include_router(routes_mechanic.router)
app.include_router(routes_location.router)
app.include_router(routes_diy.router)
app.include_router(routes_rental_extensions.router)
app.include_router(routes_tool_handoff.router)
app.include_router(routes_service_history.router)
app.include_router(routes_notifications.router,
    prefix="/api/notifications",
    tags=["Notifications"],
)
app.include_router(routes_service_requests.router)
app.include_router(routes_service_request_messages.router)
app.include_router(routes_rental_messages.router)


@app.get("/")
async def root():
    return {
        "status": "success",
        "message": "Backend is running and connected.",
    }


@app.get("/health")
async def health_check():
    from app.core.database import db_instance

    database_status = "connected" if db_instance.db is not None else "disconnected"

    return {
        "status": "ok",
        "service": "Vehicle Maintenance Predictor API",
        "database": database_status,
    }
