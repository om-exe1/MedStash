"""Ensure EVERY pytest run uses an isolated temporary SQLite DB and never writes to backend/medstash.db."""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile

_ISOLATED_TEST_DIR = tempfile.mkdtemp(prefix="medstash_pytest_isolated_")
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_ISOLATED_TEST_DIR, "isolated.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-medstash-pytest-suite-only-0123456789")
os.environ.setdefault("SEED_DEMO_DATA", "true")
os.environ.setdefault("ENABLE_DEMO_LOGIN", "true")
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
os.environ.setdefault("HOLD_SWEEPER_ENABLED", "false")
os.environ.setdefault("SEED_EXTENDED_CATALOG", "false")

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
