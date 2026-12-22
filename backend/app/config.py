import os
import tempfile
import warnings
from typing import List
from dotenv import load_dotenv

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BACKEND_DIR, ".env"))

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
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))

COOKIE_NAME = os.getenv("AUTH_COOKIE_NAME", "medstash_access_token").strip() or "medstash_access_token"
_default_cookie_secure = "true" if (IS_PRODUCTION or IS_VERCEL) else "false"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", _default_cookie_secure).strip().lower() in ("1", "true", "yes")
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

_default_seed = "false" if IS_PRODUCTION else "true"
SEED_DEMO_DATA: bool = os.getenv("SEED_DEMO_DATA", _default_seed).strip().lower() in ("1", "true", "yes")

# Demo login is strictly forbidden in production regardless of env flags
ENABLE_DEMO_LOGIN: bool = (
    not IS_PRODUCTION
    and SEED_DEMO_DATA
    and os.getenv("ENABLE_DEMO_LOGIN", "true").strip().lower() in ("1", "true", "yes")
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
