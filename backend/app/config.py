import os
import re
import tempfile
import warnings
from typing import Dict, List, Optional
from dotenv import load_dotenv

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BACKEND_DIR, ".env"))


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int, *, min_value: int = 1, max_value: Optional[int] = None) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        val = int(raw.strip())
    except ValueError:
        warnings.warn(f"Invalid integer for {name}; using default {default}.", RuntimeWarning, stacklevel=2)
        return default
    if val < min_value:
        return min_value
    if max_value is not None and val > max_value:
        return max_value
    return val


def _env_float(name: str, default: float, *, min_value: float = 0.1, max_value: Optional[float] = None) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        val = float(raw.strip())
    except ValueError:
        warnings.warn(f"Invalid float for {name}; using default {default}.", RuntimeWarning, stacklevel=2)
        return default
    if val < min_value:
        return min_value
    if max_value is not None and val > max_value:
        return max_value
    return val


def _env_optional(name: str) -> Optional[str]:
    val = (os.getenv(name) or "").strip()
    return val or None


ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
IS_PRODUCTION = ENVIRONMENT == "production"
IS_VERCEL = os.getenv("VERCEL") == "1" or bool(os.getenv("VERCEL_ENV"))

_raw_secret = os.getenv("SECRET_KEY", "").strip()
if IS_PRODUCTION and (not _raw_secret or _raw_secret == "replace-with-a-long-random-secret-in-production"):
    raise RuntimeError("SECRET_KEY environment variable must be set to a secure random value in production.")

if not _raw_secret:
    warnings.warn(
        "SECRET_KEY is not set; using development-only fallback key. Do not use in production.",
        RuntimeWarning,
        stacklevel=2,
    )
    SECRET_KEY = "dev-only-medstash-secret-key-do-not-use-in-prod"
else:
    SECRET_KEY = _raw_secret

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = _env_int("ACCESS_TOKEN_EXPIRE_MINUTES", 60, min_value=5, max_value=10080)

COOKIE_NAME = os.getenv("AUTH_COOKIE_NAME", "medstash_access_token").strip() or "medstash_access_token"
COOKIE_SECURE = _env_bool("COOKIE_SECURE", IS_PRODUCTION or IS_VERCEL)
_default_samesite = "none" if (IS_PRODUCTION and not IS_VERCEL) else "lax"
_raw_samesite = os.getenv("COOKIE_SAMESITE", _default_samesite).strip().lower()
COOKIE_SAMESITE = _raw_samesite if _raw_samesite in ("lax", "strict", "none") else "lax"

_default_origins = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"
CORS_ORIGINS: List[str] = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", _default_origins).split(",")
    if origin.strip()
]
for _vercel_host_var in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
    _host = os.getenv(_vercel_host_var, "").strip()
    if _host:
        _origin = _host if _host.startswith("http") else f"https://{_host}"
        if _origin not in CORS_ORIGINS:
            CORS_ORIGINS.append(_origin)

# Allow Vercel & Render preview/production deployments safely via anchored regex
_default_origin_regex = r"^https://[a-zA-Z0-9-]+(\.(vercel\.app|onrender\.com))$"
_raw_origin_regex = _env_optional("CORS_ORIGIN_REGEX")
if _raw_origin_regex:
    try:
        re.compile(_raw_origin_regex)
        CORS_ORIGIN_REGEX: Optional[str] = _raw_origin_regex
    except re.error:
        warnings.warn("Invalid CORS_ORIGIN_REGEX; falling back to default Vercel preview regex.", RuntimeWarning, stacklevel=2)
        CORS_ORIGIN_REGEX = _default_origin_regex
else:
    CORS_ORIGIN_REGEX = _default_origin_regex

SEED_DEMO_DATA: bool = _env_bool("SEED_DEMO_DATA", not IS_PRODUCTION)

# Demo login is strictly forbidden in production regardless of env flags
ENABLE_DEMO_LOGIN: bool = (
    not IS_PRODUCTION
    and SEED_DEMO_DATA
    and _env_bool("ENABLE_DEMO_LOGIN", True)
)

_default_db_path = (
    os.path.join(tempfile.gettempdir(), "medstash.db")
    if IS_VERCEL
    else os.path.join(BACKEND_DIR, "medstash.db")
)
DB_PATH = os.getenv("MEDSTASH_DB_PATH", _default_db_path)
_raw_database_url = os.getenv("DATABASE_URL", f"sqlite:///{DB_PATH}").strip()
if _raw_database_url.startswith("postgres://"):
    DATABASE_URL = "postgresql+psycopg://" + _raw_database_url[len("postgres://"):]
elif _raw_database_url.startswith("postgresql://") and "+psycopg" not in _raw_database_url.split("://", 1)[0]:
    DATABASE_URL = "postgresql+psycopg://" + _raw_database_url[len("postgresql://"):]
else:
    DATABASE_URL = _raw_database_url

# Optional External Provider Keys (missing keys gracefully skip that provider)
LOCATIONIQ_API_KEY: Optional[str] = _env_optional("LOCATIONIQ_API_KEY")
OPENCAGE_API_KEY: Optional[str] = _env_optional("OPENCAGE_API_KEY")
GEOAPIFY_API_KEY: Optional[str] = _env_optional("GEOAPIFY_API_KEY")
MAPBOX_ACCESS_TOKEN: Optional[str] = _env_optional("MAPBOX_ACCESS_TOKEN")
MAPBOX_PUBLIC_TOKEN: Optional[str] = _env_optional("MAPBOX_PUBLIC_TOKEN")
MAPBOX_STYLE_URL: str = (
    os.getenv("MAPBOX_STYLE_URL", "mapbox://styles/mapbox/light-v11").strip()
    or "mapbox://styles/mapbox/light-v11"
)
OPENROUTESERVICE_API_KEY: Optional[str] = _env_optional("OPENROUTESERVICE_API_KEY")
OSRM_BASE_URL: str = (
    os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").strip().rstrip("/")
    or "https://router.project-osrm.org"
)
PHOTON_BASE_URL: str = (
    os.getenv("PHOTON_BASE_URL", "https://photon.komoot.io").strip().rstrip("/")
    or "https://photon.komoot.io"
)
ENABLE_EXTERNAL_ROUTING: bool = _env_bool("ENABLE_EXTERNAL_ROUTING", True)
ALLOW_DEMO_SEED_FALLBACK: bool = (not IS_PRODUCTION) and _env_bool("ALLOW_DEMO_SEED_FALLBACK", SEED_DEMO_DATA)
MIN_NEARBY_THRESHOLD: int = _env_int("MIN_NEARBY_THRESHOLD", 3, min_value=1, max_value=25)
FOURSQUARE_API_KEY: Optional[str] = _env_optional("FOURSQUARE_API_KEY")
GOOGLE_PLACES_API_KEY: Optional[str] = _env_optional("GOOGLE_PLACES_API_KEY")
OPENFDA_API_KEY: Optional[str] = _env_optional("OPENFDA_API_KEY")
GEMINI_API_KEY: Optional[str] = _env_optional("GEMINI_API_KEY")
OPENAI_API_KEY: Optional[str] = _env_optional("OPENAI_API_KEY")

# Optional OAuth & Multi-Provider Notification Keys
GOOGLE_CLIENT_ID: Optional[str] = _env_optional("GOOGLE_CLIENT_ID")
RESEND_API_KEY: Optional[str] = _env_optional("RESEND_API_KEY")
BREVO_API_KEY: Optional[str] = _env_optional("BREVO_API_KEY")
SENDGRID_API_KEY: Optional[str] = _env_optional("SENDGRID_API_KEY")
SMTP_HOST: Optional[str] = _env_optional("SMTP_HOST")
SMTP_PORT: int = _env_int("SMTP_PORT", 587, min_value=1, max_value=65535)
SMTP_USER: Optional[str] = _env_optional("SMTP_USER")
SMTP_PASSWORD: Optional[str] = _env_optional("SMTP_PASSWORD")
SMTP_USE_TLS: bool = _env_bool("SMTP_USE_TLS", True)
NOTIFICATION_FROM_EMAIL: str = (
    os.getenv("NOTIFICATION_FROM_EMAIL", "no-reply@medstash.local").strip() or "no-reply@medstash.local"
)
MSG91_AUTH_KEY: Optional[str] = _env_optional("MSG91_AUTH_KEY")
MSG91_TEMPLATE_ID: Optional[str] = _env_optional("MSG91_TEMPLATE_ID")
TWILIO_ACCOUNT_SID: Optional[str] = _env_optional("TWILIO_ACCOUNT_SID")
TWILIO_AUTH_TOKEN: Optional[str] = _env_optional("TWILIO_AUTH_TOKEN")
TWILIO_FROM_NUMBER: Optional[str] = _env_optional("TWILIO_FROM_NUMBER")
FAST2SMS_API_KEY: Optional[str] = _env_optional("FAST2SMS_API_KEY")

# Optional Media Upload Storage Keys (Cloudinary -> S3/R2 fallback; never write to ephemeral disk)
CLOUDINARY_CLOUD_NAME: Optional[str] = _env_optional("CLOUDINARY_CLOUD_NAME")
CLOUDINARY_API_KEY: Optional[str] = _env_optional("CLOUDINARY_API_KEY")
CLOUDINARY_API_SECRET: Optional[str] = _env_optional("CLOUDINARY_API_SECRET")
S3_ENDPOINT_URL: Optional[str] = _env_optional("S3_ENDPOINT_URL")
S3_BUCKET: Optional[str] = _env_optional("S3_BUCKET")
S3_ACCESS_KEY_ID: Optional[str] = _env_optional("S3_ACCESS_KEY_ID")
S3_SECRET_ACCESS_KEY: Optional[str] = _env_optional("S3_SECRET_ACCESS_KEY")
S3_PUBLIC_BASE_URL: Optional[str] = _env_optional("S3_PUBLIC_BASE_URL")

# Phase 6: Counter Hold Pass, Signed QR, Expiry Sweeper & Internal Cron
HOLD_DURATION_MINUTES: int = _env_int("HOLD_DURATION_MINUTES", 30, min_value=1, max_value=1440)
HOLD_MAX_ACTIVE_PER_PATIENT: int = _env_int("HOLD_MAX_ACTIVE_PER_PATIENT", 5, min_value=1, max_value=50)
_raw_hold_secret = _env_optional("HOLD_SIGNING_SECRET")
HOLD_SIGNING_SECRET: str = _raw_hold_secret or f"{SECRET_KEY}:medstash-hold-qr-signing"
CRON_SECRET: Optional[str] = _env_optional("CRON_SECRET")
HEALTH_CHECK_SECRET: Optional[str] = _env_optional("HEALTH_CHECK_SECRET")
HOLD_SWEEPER_ENABLED: bool = (not IS_VERCEL) and _env_bool("HOLD_SWEEPER_ENABLED", True)
HOLD_SWEEPER_INTERVAL_SECONDS: int = _env_int("HOLD_SWEEPER_INTERVAL_SECONDS", 60, min_value=10, max_value=3600)

# Master Medicine Catalog enrichment & caching toggles
CATALOG_CACHE_TTL_SECONDS: int = _env_int("CATALOG_CACHE_TTL_SECONDS", 600, min_value=30, max_value=86400)
CATALOG_EXTERNAL_ENRICH: bool = _env_bool("CATALOG_EXTERNAL_ENRICH", True)
CATALOG_EXTERNAL_WRITE_THROUGH: bool = _env_bool("CATALOG_EXTERNAL_WRITE_THROUGH", True)
SEED_EXTENDED_CATALOG: bool = _env_bool("SEED_EXTENDED_CATALOG", not IS_VERCEL)

# Optional Cache & Observability Config
REDIS_URL: Optional[str] = _env_optional("REDIS_URL")
LOG_LEVEL: str = (os.getenv("LOG_LEVEL", "INFO").strip().upper()) or "INFO"
SENTRY_DSN: Optional[str] = _env_optional("SENTRY_DSN")

# Outbound HTTP, Failover & Protection Defaults
OUTBOUND_HTTP_TIMEOUT_SECONDS: float = _env_float("OUTBOUND_HTTP_TIMEOUT_SECONDS", 4.5, min_value=0.5, max_value=30.0)
GEOCODE_USER_AGENT: str = (
    os.getenv("GEOCODE_USER_AGENT", "MedStash-Health-App/1.1 (contact: support@medstash.local)").strip()
    or "MedStash-Health-App/1.1"
)
CACHE_TTL_SECONDS: int = _env_int("CACHE_TTL_SECONDS", 300, min_value=5, max_value=86400)
CACHE_MAX_ITEMS: int = _env_int("CACHE_MAX_ITEMS", 512, min_value=32, max_value=10000)
CIRCUIT_BREAKER_THRESHOLD: int = _env_int("CIRCUIT_BREAKER_THRESHOLD", 3, min_value=1, max_value=20)
CIRCUIT_BREAKER_COOLDOWN_SECONDS: float = _env_float("CIRCUIT_BREAKER_COOLDOWN_SECONDS", 60.0, min_value=1.0, max_value=600.0)
MAX_REQUEST_BODY_BYTES: int = _env_int("MAX_REQUEST_BODY_BYTES", 1024 * 1024, min_value=16384, max_value=20 * 1024 * 1024)
RATE_LIMIT_ENABLED: bool = _env_bool("RATE_LIMIT_ENABLED", True)
RATE_LIMIT_AUTH_PER_MIN: int = _env_int("RATE_LIMIT_AUTH_PER_MIN", 30, min_value=5, max_value=1000)
RATE_LIMIT_GEO_PER_MIN: int = _env_int("RATE_LIMIT_GEO_PER_MIN", 60, min_value=5, max_value=1000)
RATE_LIMIT_DEFAULT_PER_MIN: int = _env_int("RATE_LIMIT_DEFAULT_PER_MIN", 240, min_value=20, max_value=5000)


def get_config_summary() -> Dict[str, object]:
    """Return non-sensitive boot diagnostics showing which optional integrations are configured."""
    return {
        "environment": ENVIRONMENT,
        "isProduction": IS_PRODUCTION,
        "isVercel": IS_VERCEL,
        "dbBackend": "sqlite" if DATABASE_URL.startswith("sqlite") else "postgresql",
        "demoMode": SEED_DEMO_DATA,
        "demoLoginEnabled": ENABLE_DEMO_LOGIN,
        "redisConfigured": bool(REDIS_URL),
        "rateLimitEnabled": RATE_LIMIT_ENABLED,
        "corsOriginsCount": len(CORS_ORIGINS),
        "optionalProviders": {
            "locationiq": bool(LOCATIONIQ_API_KEY),
            "opencage": bool(OPENCAGE_API_KEY),
            "geoapify": bool(GEOAPIFY_API_KEY),
            "mapbox": bool(MAPBOX_ACCESS_TOKEN),
            "mapboxPublic": bool(MAPBOX_PUBLIC_TOKEN),
            "openRouteService": bool(OPENROUTESERVICE_API_KEY),
            "externalRoutingEnabled": ENABLE_EXTERNAL_ROUTING,
            "allowDemoSeedFallback": ALLOW_DEMO_SEED_FALLBACK,
            "foursquare": bool(FOURSQUARE_API_KEY),
            "googlePlaces": bool(GOOGLE_PLACES_API_KEY),
            "openfda": bool(OPENFDA_API_KEY),
            "gemini": bool(GEMINI_API_KEY),
            "openai": bool(OPENAI_API_KEY),
            "googleOAuth": bool(GOOGLE_CLIENT_ID),
            "resend": bool(RESEND_API_KEY),
            "brevo": bool(BREVO_API_KEY),
            "sendgrid": bool(SENDGRID_API_KEY),
            "smtp": bool(SMTP_HOST and SMTP_USER and SMTP_PASSWORD),
            "msg91": bool(MSG91_AUTH_KEY),
            "twilio": bool(TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER),
            "fast2sms": bool(FAST2SMS_API_KEY),
            "cloudinary": bool(CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET),
            "s3Storage": bool(S3_ENDPOINT_URL and S3_BUCKET and S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY),
            "holdCronSecret": bool(CRON_SECRET),
            "holdSweeperEnabled": HOLD_SWEEPER_ENABLED,
            "catalogExternalEnrich": CATALOG_EXTERNAL_ENRICH,
        },
    }
