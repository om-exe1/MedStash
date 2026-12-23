import asyncio
from contextlib import asynccontextmanager
import logging
import threading
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import (
    CORS_ORIGINS,
    CORS_ORIGIN_REGEX,
    DATABASE_URL,
    ENABLE_DEMO_LOGIN,
    HOLD_SWEEPER_ENABLED,
    IS_VERCEL,
    SEED_DEMO_DATA,
    get_config_summary,
)
from .database import Base, SessionLocal, engine, ensure_schema_updates
from .middleware import SecurityAndTelemetryMiddleware
from .routers import alerts, analytics, auth, geo, holds, medicines, notifications, pharmacies, reservations
from .security import StructuredHTTPException
from .seed import seed_database
from .services.cache import cache
from .services.envelope import send_error
from .services.holds import sweeper_loop

logger = logging.getLogger("medstash.api")
_init_lock = threading.Lock()


def initialize_database() -> None:
    """Create tables, apply idempotent schema updates, and seed baseline/demo data safely."""
    with _init_lock:
        Base.metadata.create_all(bind=engine)
        ensure_schema_updates()
        db = SessionLocal()
        try:
            seed_database(db, include_demo=SEED_DEMO_DATA)
        finally:
            db.close()
        logger.info("MedStash backend initialized: %s", get_config_summary())


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database()
    stop_event = asyncio.Event()
    sweeper_task = None
    if HOLD_SWEEPER_ENABLED:
        sweeper_task = asyncio.create_task(sweeper_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        if sweeper_task is not None:
            sweeper_task.cancel()
            try:
                await sweeper_task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="MedStash API",
    description="Backend API for MedStash — Neighborhood Medicine & Pharmacy Finder",
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(SecurityAndTelemetryMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Data-Source", "X-Provider", "X-Cache", "X-Fallback-Used"],
)


@app.exception_handler(StructuredHTTPException)
async def structured_http_exception_handler(request: Request, exc: StructuredHTTPException) -> JSONResponse:
    resp = send_error(
        exc.error_code,
        str(exc.detail),
        status_code=exc.status_code,
    )
    for k, v in (exc.headers or {}).items():
        resp.headers[k] = v
    req_id = getattr(request.state, "request_id", None)
    if req_id:
        resp.headers["X-Request-Id"] = req_id
    return resp


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    resp = send_error(
        "INTERNAL_ERROR",
        "An internal server error occurred. Please try again later.",
        status_code=500,
    )
    req_id = getattr(request.state, "request_id", None)
    if req_id:
        resp.headers["X-Request-Id"] = req_id
    return resp

app.include_router(medicines.router)
app.include_router(pharmacies.router)
app.include_router(reservations.router)
app.include_router(auth.router)
app.include_router(notifications.router)
app.include_router(analytics.router)
app.include_router(alerts.router)
app.include_router(geo.geo_router)
app.include_router(geo.map_router)
app.include_router(holds.holds_router)
app.include_router(holds.pharmacy_holds_router)
app.include_router(holds.internal_router)


@app.get("/", tags=["Health"])
@app.get("/api", tags=["Health"])
@app.get("/api/", tags=["Health"])
@app.get("/api/health", tags=["Health"])
def health_check():
    storage_backend = (
        "ephemeral_tmp_sqlite"
        if (IS_VERCEL and DATABASE_URL.startswith("sqlite"))
        else ("sqlite" if DATABASE_URL.startswith("sqlite") else "postgresql")
    )
    return {
        "status": "online",
        "service": "MedStash Backend API",
        "version": "1.1.0",
        "demoMode": SEED_DEMO_DATA,
        "demoLoginEnabled": ENABLE_DEMO_LOGIN,
        "storageBackend": storage_backend,
        "cacheBackend": cache.backend_name,
        "docs": "/docs",
    }
