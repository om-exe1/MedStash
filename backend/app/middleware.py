"""Security headers, request IDs, body size guard, sanitization, and tiered rate limiting."""

from __future__ import annotations

from collections import deque
import re
import threading
import time
import uuid
from typing import Any, Deque, Dict, Optional

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from .config import (
    IS_PRODUCTION,
    MAX_REQUEST_BODY_BYTES,
    RATE_LIMIT_AUTH_PER_MIN,
    RATE_LIMIT_DEFAULT_PER_MIN,
    RATE_LIMIT_ENABLED,
    RATE_LIMIT_GEO_PER_MIN,
)
from .services.cache import cache
from .services.envelope import send_error

_SAFE_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{4,80}$")
_CTRL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def sanitize_text(value: str, *, max_length: Optional[int] = None) -> str:
    """Strip NUL/control characters and optionally trim string length."""
    cleaned = _CTRL_CHARS_RE.sub("", value).strip()
    if max_length is not None and len(cleaned) > max_length:
        cleaned = cleaned[:max_length]
    return cleaned


def sanitize_mapping(payload: Any) -> Any:
    """Recursively remove NoSQL-style operator keys ($...) and control chars from dicts/lists."""
    if isinstance(payload, dict):
        return {
            k: sanitize_mapping(v)
            for k, v in payload.items()
            if isinstance(k, str) and not k.startswith("$") and "." not in k
        }
    if isinstance(payload, list):
        return [sanitize_mapping(item) for item in payload]
    if isinstance(payload, str):
        return sanitize_text(payload)
    return payload


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter with optional Redis atomic counter."""

    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int]:
        # Opportunistically use Redis when configured and healthy
        redis_client = getattr(cache, "_redis", None)
        if redis_client is not None and cache.backend_name == "redis":
            try:
                redis_key = f"rl:{key}:{int(time.time() // window_seconds)}"
                count = redis_client.incr(redis_key)
                if count == 1:
                    redis_client.expire(redis_key, window_seconds + 2)
                remaining = max(0, limit - int(count))
                return int(count) <= limit, remaining
            except Exception:
                # Fall through cleanly to in-memory limiter if Redis hiccups
                pass

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return False, 0
            bucket.append(now)
            # Prevent unbounded memory growth from unique IPs
            if len(self._buckets) > 4096:
                stale_keys = [k for k, dq in self._buckets.items() if not dq or dq[-1] <= cutoff]
                for sk in stale_keys[:1024]:
                    self._buckets.pop(sk, None)
            return True, max(0, limit - len(bucket))

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def _tier_for_path(path: str) -> tuple[str, int]:
    if path in ("/api/auth/login", "/api/auth/register", "/api/auth/demo-login"):
        return "auth", RATE_LIMIT_AUTH_PER_MIN
    if (
        path.startswith("/api/geo/")
        or path.startswith("/api/pharmacies/nearby")
        or path.startswith("/api/pharmacies/search-area")
    ):
        return "geo", RATE_LIMIT_GEO_PER_MIN
    return "default", RATE_LIMIT_DEFAULT_PER_MIN


class SecurityAndTelemetryMiddleware(BaseHTTPMiddleware):
    """Adds X-Request-Id, body-size guard, tiered rate limiting, and helmet-equivalent headers."""

    async def dispatch(self, request: Request, call_next) -> Response:
        incoming_id = (request.headers.get("x-request-id") or "").strip()
        request_id = incoming_id if _SAFE_REQ_ID_RE.match(incoming_id) else uuid.uuid4().hex
        request.state.request_id = request_id

        # Reject oversized JSON bodies early (skip multipart uploads)
        content_length = request.headers.get("content-length")
        content_type = (request.headers.get("content-type") or "").lower()
        if content_length and "multipart/form-data" not in content_type:
            try:
                if int(content_length) > MAX_REQUEST_BODY_BYTES:
                    resp = send_error(
                        "PAYLOAD_TOO_LARGE",
                        f"Request body exceeds maximum allowed size ({MAX_REQUEST_BODY_BYTES} bytes).",
                        status_code=413,
                    )
                    resp.headers["X-Request-Id"] = request_id
                    return resp
            except ValueError:
                pass

        # Tiered rate limiting (exempt health checks & CORS preflight)
        path = request.url.path
        if (
            RATE_LIMIT_ENABLED
            and request.method != "OPTIONS"
            and path.startswith("/api/")
            and path not in ("/api/health", "/api/health/")
        ):
            tier_name, limit = _tier_for_path(path)
            ip = _client_ip(request)
            allowed, remaining = rate_limiter.allow(f"{tier_name}:{ip}", limit=limit, window_seconds=60)
            if not allowed:
                resp = send_error(
                    "RATE_LIMITED",
                    "Too many requests. Please wait a moment and try again.",
                    status_code=429,
                )
                resp.headers["X-Request-Id"] = request_id
                resp.headers["Retry-After"] = "60"
                resp.headers["X-RateLimit-Limit"] = str(limit)
                resp.headers["X-RateLimit-Remaining"] = "0"
                return resp
        else:
            remaining = None
            limit = None

        response = await call_next(request)
        response.headers["X-Request-Id"] = request_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(self), geolocation=(self)")
        if IS_PRODUCTION:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if remaining is not None and limit is not None:
            response.headers["X-RateLimit-Limit"] = str(limit)
            response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
