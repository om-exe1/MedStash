"""Vercel Serverless Function entrypoint wrapping the FastAPI backend."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app, initialize_database  # noqa: E402

# Ensure schema and catalog/demo data are initialized cleanly on serverless cold start
initialize_database()

__all__ = ["app"]
