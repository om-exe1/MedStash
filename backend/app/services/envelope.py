"""Unified MedStash API response envelope helpers.

Canonical format:
  {
    "ok": true | false,
    "data": <T | null>,
    "error": { "code": "...", "message": "..." },   # present when ok=false
    "meta": {
      "source": "live" | "fallback_api" | "cache" | "demo_seed",
      "provider": "...",
      "fallbackUsed": false,
      "attemptedProviders": [...],
      "cached": false,
      "latencyMs": 0,
      "timestamp": "<ISO-8601 UTC>",
    }
  }
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import Request, Response
from fastapi.responses import JSONResponse


def build_meta(
    *,
    source: str = "live",
    provider: str = "medstash_db",
    fallback_used: bool = False,
    attempted_providers: Optional[List[Dict[str, Any]]] = None,
    cached: bool = False,
    latency_ms: int = 0,
    timestamp: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "source": source,
        "provider": provider,
        "fallbackUsed": bool(fallback_used),
        "attemptedProviders": list(attempted_providers or []),
        "cached": bool(cached),
        "latencyMs": max(0, int(latency_ms)),
        "timestamp": timestamp or datetime.now(timezone.utc).isoformat(),
    }


def attach_meta_headers(response: Response, meta: Dict[str, Any]) -> None:
    response.headers["X-Data-Source"] = str(meta.get("source", "live"))
    response.headers["X-Provider"] = str(meta.get("provider", "medstash_db"))
    response.headers["X-Cache"] = "HIT" if meta.get("cached") else "MISS"
    if meta.get("fallbackUsed"):
        response.headers["X-Fallback-Used"] = "1"


def wants_envelope(request: Request) -> bool:
    """Allow clients to opt into the canonical envelope on legacy endpoints via query or header."""
    if request.query_params.get("envelope") in ("1", "true", "yes"):
        return True
    header = (request.headers.get("X-Response-Envelope") or "").strip().lower()
    return header in ("1", "true", "yes")


def send_success(
    data: Any,
    meta: Optional[Dict[str, Any]] = None,
    status_code: int = 200,
) -> JSONResponse:
    resolved_meta = meta or build_meta()
    body = {
        "ok": True,
        "data": data,
        "meta": resolved_meta,
    }
    resp = JSONResponse(status_code=status_code, content=body)
    attach_meta_headers(resp, resolved_meta)
    return resp


def send_error(
    code: str,
    message: str,
    status_code: int = 500,
    meta: Optional[Dict[str, Any]] = None,
) -> JSONResponse:
    resolved_meta = meta or build_meta(source="live", provider="medstash_api")
    # Preserve `detail` alongside structured `error` for backwards compatibility with legacy callers.
    body = {
        "ok": False,
        "data": None,
        "error": {
            "code": code,
            "message": message,
        },
        "detail": message,
        "meta": resolved_meta,
    }
    resp = JSONResponse(status_code=status_code, content=body)
    attach_meta_headers(resp, resolved_meta)
    return resp
