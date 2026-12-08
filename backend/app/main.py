from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import CORS_ORIGINS, ENABLE_DEMO_LOGIN, SEED_DEMO_DATA
from .database import Base, SessionLocal, engine, ensure_schema_updates
from .routers import alerts, analytics, auth, medicines, notifications, pharmacies, reservations
from .seed import seed_database

logger = logging.getLogger("medstash.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()
    db = SessionLocal()
    try:
        seed_database(db, include_demo=SEED_DEMO_DATA)
    finally:
        db.close()
    yield


app = FastAPI(
    title="MedStash API",
    description="Backend API for MedStash — Neighborhood Medicine & Pharmacy Finder",
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )

app.include_router(medicines.router)
app.include_router(pharmacies.router)
app.include_router(reservations.router)
app.include_router(auth.router)
app.include_router(notifications.router)
app.include_router(analytics.router)
app.include_router(alerts.router)


@app.get("/", tags=["Health"])
@app.get("/api", tags=["Health"])
@app.get("/api/", tags=["Health"])
@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "online",
        "service": "MedStash Backend API",
        "version": "1.1.0",
        "demoMode": SEED_DEMO_DATA,
        "demoLoginEnabled": ENABLE_DEMO_LOGIN,
        "docs": "/docs",
    }
