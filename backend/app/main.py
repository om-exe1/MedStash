import asyncio
from contextlib import asynccontextmanager
import hmac
import logging
import threading
import time
from typing import Any, Dict, Optional
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy import text

from .config import (
    CORS_ORIGINS,
    CORS_ORIGIN_REGEX,
    DATABASE_URL,
    ENABLE_DEMO_LOGIN,
    HEALTH_CHECK_SECRET,
    HOLD_SWEEPER_ENABLED,
    IS_VERCEL,
    SEED_DEMO_DATA,
    SEED_EXTENDED_CATALOG,
    get_config_summary,
)
from .database import Base, SessionLocal, engine, ensure_schema_updates
from .middleware import SecurityAndTelemetryMiddleware
from .routers import alerts, analytics, auth, geo, holds, medicines, notifications, pharmacies, reservations
from .security import StructuredHTTPException, get_current_user
from .seed import seed_database
from .services.cache import cache
from .services.envelope import send_error
from .services.holds import hold_event_bus, sweeper_loop
from .services.provider_orchestrator import default_breaker_registry

_STARTED_AT_MONO = time.monotonic()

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
        except IntegrityError:
            # Another serverless cold-start worker seeded concurrently; safe to continue.
            db.rollback()
            logger.info("Concurrent cold-start seed detected; skipping duplicate seed.")
        finally:
            db.close()
        logger.info("MedStash backend initialized: %s", get_config_summary())


def _run_extended_catalog_seed_bg() -> None:
    """Populate the 12,000+ Indian reference medicine pack in the background without blocking startup."""
    import sys
    from pathlib import Path

    db = SessionLocal()
    try:
        scripts_dir = str(Path(__file__).resolve().parent.parent / "scripts")
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        from seed_extended_catalog import seed_extended_catalog  # type: ignore[import-not-found]

        result = seed_extended_catalog(db)
        logger.info("Extended catalog check/seed completed: %s", result)
    except Exception as exc:
        db.rollback()
        logger.warning("Extended catalog background seed failed safely: %s", exc)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database()
    if SEED_EXTENDED_CATALOG and not IS_VERCEL:
        threading.Thread(
            target=_run_extended_catalog_seed_bg,
            name="medstash-catalog-12k-seed",
            daemon=True,
        ).start()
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
        hold_event_bus.close_all()
        cache.close()
        try:
            engine.dispose()
        except Exception:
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


def _ping_database() -> tuple[str, int]:
    t0 = time.perf_counter()
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return "up", int((time.perf_counter() - t0) * 1000)
    except Exception:
        return "down", int((time.perf_counter() - t0) * 1000)


@app.get("/", tags=["Health"])
@app.get("/api", tags=["Health"])
@app.get("/api/", tags=["Health"])
@app.get("/api/health", tags=["Health"])
def health_check():
    db_status, db_latency_ms = _ping_database()
    storage_backend = (
        "ephemeral_tmp_sqlite"
        if (IS_VERCEL and DATABASE_URL.startswith("sqlite"))
        else ("sqlite" if DATABASE_URL.startswith("sqlite") else "postgresql")
    )
    return {
        "ok": db_status == "up",
        "status": "online" if db_status == "up" else "degraded",
        "uptimeSeconds": int(max(0.0, time.monotonic() - _STARTED_AT_MONO)),
        "db": db_status,
        "dbLatencyMs": db_latency_ms,
        "service": "MedStash Backend API",
        "version": "1.1.0",
        "demoMode": SEED_DEMO_DATA,
        "demoLoginEnabled": ENABLE_DEMO_LOGIN,
        "storageBackend": storage_backend,
        "cacheBackend": cache.backend_name,
        "docs": "/docs",
    }


@app.get("/api/health/providers", tags=["Health"])
def providers_health_check(
    request: Request,
    x_health_secret: Optional[str] = Header(default=None, alias="X-Health-Secret"),
):
    """Protected deep provider diagnostics (requires HEALTH_CHECK_SECRET header OR admin role)."""
    authorized = False
    if HEALTH_CHECK_SECRET and x_health_secret and hmac.compare_digest(x_health_secret.strip(), HEALTH_CHECK_SECRET):
        authorized = True

    if not authorized:
        # Check optional Bearer/cookie session for admin role
        db = SessionLocal()
        try:
            user = get_current_user(request, db=db)
            if getattr(user, "role", None) == "admin":
                authorized = True
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Admin role or valid X-Health-Secret header required.",
                )
        except HTTPException as exc:
            if exc.status_code == status.HTTP_403_FORBIDDEN:
                raise
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Admin role or valid X-Health-Secret header required.",
            )
        finally:
            db.close()

    summary = get_config_summary()
    opt: Dict[str, Any] = summary.get("optionalProviders", {})  # type: ignore[assignment]
    breakers = default_breaker_registry.snapshot()
    db_status, db_latency_ms = _ping_database()

    def _entry(name: str, configured: bool, *, breaker_key: Optional[str] = None) -> Dict[str, Any]:
        b = breakers.get(breaker_key or name)
        return {
            "name": name,
            "configured": bool(configured),
            "status": "degraded" if (b and b["state"] == "OPEN") else ("ready" if configured else "unconfigured"),
            "circuitState": b["state"] if b else "CLOSED",
            "consecutiveFailures": b["consecutiveFailures"] if b else 0,
            "lastFailureAt": b["lastFailureAt"] if b else None,
            "lastLatencyMs": b["lastLatencyMs"] if b else None,
        }

    return {
        "ok": db_status == "up",
        "uptimeSeconds": int(max(0.0, time.monotonic() - _STARTED_AT_MONO)),
        "database": {"status": db_status, "latencyMs": db_latency_ms, "backend": summary.get("dbBackend")},
        "redis": {"configured": bool(summary.get("redisConfigured")), "activeBackend": cache.backend_name},
        "geocoders": [
            _entry("mapbox_geocoding", bool(opt.get("mapbox"))),
            _entry("nominatim", True),
            _entry("geoapify_geocoding", bool(opt.get("geoapify"))),
            _entry("locationiq", bool(opt.get("locationiq"))),
            _entry("photon", True),
            _entry("builtin_indian_centroids", True),
        ],
        "pharmacyDiscovery": [
            _entry("medstash_db", True),
            _entry("overpass_osm", True),
            _entry("geoapify_places", bool(opt.get("geoapify"))),
            _entry("mapbox_search", bool(opt.get("mapbox"))),
        ],
        "routing": [
            _entry("mapbox_directions", bool(opt.get("mapbox") and opt.get("externalRoutingEnabled"))),
            _entry("openrouteservice", bool(opt.get("openRouteService") and opt.get("externalRoutingEnabled"))),
            _entry("osrm", bool(opt.get("externalRoutingEnabled"))),
            _entry("haversine_estimate", True),
        ],
        "drugSaltApis": [
            _entry("medstash_db", True),
            _entry("local_salt_map", True),
            _entry("rxnorm", True),
            _entry("openfda", True),
            _entry("gemini", bool(opt.get("gemini"))),
            _entry("openai", bool(opt.get("openai"))),
        ],
        "email": [
            _entry("resend", bool(opt.get("resend"))),
            _entry("brevo", bool(opt.get("brevo"))),
            _entry("sendgrid", bool(opt.get("sendgrid"))),
            _entry("smtp", bool(opt.get("smtp"))),
        ],
        "sms": [
            _entry("msg91", bool(opt.get("msg91"))),
            _entry("twilio", bool(opt.get("twilio"))),
            _entry("fast2sms", bool(opt.get("fast2sms"))),
        ],
        "storage": [
            _entry("cloudinary", bool(opt.get("cloudinary"))),
            _entry("s3_r2", bool(opt.get("s3Storage"))),
        ],
    }
