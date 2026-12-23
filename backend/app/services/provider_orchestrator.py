"""Multi-API failover orchestrator with retries, circuit breaker, concurrency caps, and safe logging.

Returns an OrchestratorResult containing the provider value plus canonical response metadata:
  {
    "source": "live" | "fallback_api" | "cache" | "demo_seed",
    "provider": "<name>",
    "fallbackUsed": bool,
    "attemptedProviders": [{ "name", "status", "latencyMs"?, "error"? }],
    "cached": bool,
    "latencyMs": int,
    "timestamp": "<ISO-8601 UTC>",
  }
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
import logging
import random
import re
import threading
import time
from typing import Any, Awaitable, Callable, Dict, Generic, List, Literal, Optional, Sequence, TypeVar

import httpx

from ..config import (
    CACHE_TTL_SECONDS,
    CIRCUIT_BREAKER_COOLDOWN_SECONDS,
    CIRCUIT_BREAKER_THRESHOLD,
    OUTBOUND_HTTP_TIMEOUT_SECONDS,
)
from .cache import LayeredCache, cache as default_cache

logger = logging.getLogger("medstash.orchestrator")

T = TypeVar("T")

DataSourceType = Literal["live", "fallback_api", "cache", "demo_seed"]
CircuitState = Literal["closed", "open", "half_open"]

TRANSIENT_HTTP_STATUSES = frozenset({408, 429, 502, 503, 504})
NON_RETRYABLE_CLIENT_STATUSES = frozenset({400, 401, 403, 404, 405, 422})

_BEARER_RE = re.compile(r"(?i)\b(bearer)\s+([^\s\"',&}]+)")
_SENSITIVE_KEY_VALUE_RE = re.compile(
    r"(?i)(api[_-]?key|apikey|token|access[_-]?token|secret|password|authorization)([\"'\s:=]+)([^\s\"',&}]+)"
)
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")


def redact_sensitive(text: str) -> str:
    """Redact API keys, bearer tokens, passwords, and email addresses from log/error messages."""
    if not text:
        return ""
    masked = _BEARER_RE.sub(lambda m: f"{m.group(1)} [REDACTED]", str(text))
    masked = _SENSITIVE_KEY_VALUE_RE.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED]", masked)
    masked = _EMAIL_RE.sub("[EMAIL]", masked)
    return masked[:240]


class ProviderHttpError(Exception):
    """Error carrying an HTTP status code so orchestration distinguishes transient vs client errors."""

    def __init__(self, status_code: int, message: str = "") -> None:
        self.status_code = int(status_code)
        self.message = redact_sensitive(message or f"HTTP {status_code}")
        super().__init__(self.message)


class AllProvidersFailedError(Exception):
    """Raised when every configured provider fails or is skipped/open."""

    def __init__(
        self,
        message: str,
        attempted_providers: List[Dict[str, Any]],
        last_error: Optional[Exception] = None,
    ) -> None:
        super().__init__(message)
        self.attempted_providers = attempted_providers
        self.last_error = last_error


@dataclass
class ProviderSpec(Generic[T]):
    """Definition for a single ordered provider in a failover chain."""

    name: str
    execute: Callable[[float], Awaitable[T]]
    is_configured: Callable[[], bool] = lambda: True
    source: DataSourceType = "live"
    timeout_seconds: Optional[float] = None
    max_retries: int = 1
    fallback_on_not_found: bool = False
    max_concurrency: Optional[int] = None
    min_interval_seconds: float = 0.0


@dataclass
class OrchestratorResult(Generic[T]):
    value: T
    meta: Dict[str, Any]


@dataclass
class _BreakerEntry:
    state: CircuitState = "closed"
    consecutive_failures: int = 0
    opened_at: float = 0.0
    half_open_in_flight: bool = False
    last_failure_at: Optional[str] = None
    last_latency_ms: Optional[int] = None
    last_error: Optional[str] = None


class CircuitBreakerRegistry:
    """Per-provider in-memory circuit breaker (CLOSED -> OPEN -> HALF_OPEN -> CLOSED)."""

    def __init__(
        self,
        threshold: int = CIRCUIT_BREAKER_THRESHOLD,
        cooldown_seconds: float = CIRCUIT_BREAKER_COOLDOWN_SECONDS,
    ) -> None:
        self._threshold = max(1, threshold)
        self._cooldown = max(0.1, cooldown_seconds)
        self._entries: Dict[str, _BreakerEntry] = {}
        self._lock = threading.Lock()

    def allow_request(self, provider_name: str, now: Optional[float] = None) -> tuple[bool, CircuitState]:
        ts = time.monotonic() if now is None else now
        with self._lock:
            entry = self._entries.setdefault(provider_name, _BreakerEntry())
            if entry.state == "closed":
                return True, "closed"
            if entry.state == "open":
                if (ts - entry.opened_at) >= self._cooldown:
                    entry.state = "half_open"
                    entry.half_open_in_flight = True
                    return True, "half_open"
                return False, "open"
            # half_open: allow a single probe at a time
            if not entry.half_open_in_flight:
                entry.half_open_in_flight = True
                return True, "half_open"
            return False, "half_open"

    def record_success(self, provider_name: str, *, latency_ms: Optional[int] = None) -> None:
        with self._lock:
            entry = self._entries.setdefault(provider_name, _BreakerEntry())
            entry.state = "closed"
            entry.consecutive_failures = 0
            entry.opened_at = 0.0
            entry.half_open_in_flight = False
            if latency_ms is not None:
                entry.last_latency_ms = int(latency_ms)

    def record_failure(
        self,
        provider_name: str,
        now: Optional[float] = None,
        *,
        latency_ms: Optional[int] = None,
        error: Optional[str] = None,
    ) -> CircuitState:
        ts = time.monotonic() if now is None else now
        with self._lock:
            entry = self._entries.setdefault(provider_name, _BreakerEntry())
            entry.half_open_in_flight = False
            entry.last_failure_at = _utc_now_iso()
            if latency_ms is not None:
                entry.last_latency_ms = int(latency_ms)
            if error:
                entry.last_error = redact_sensitive(error)
            if entry.state == "half_open":
                entry.state = "open"
                entry.opened_at = ts
                entry.consecutive_failures = self._threshold
                return "open"
            entry.consecutive_failures += 1
            if entry.consecutive_failures >= self._threshold:
                entry.state = "open"
                entry.opened_at = ts
                return "open"
            return entry.state

    def state(self, provider_name: str) -> CircuitState:
        with self._lock:
            entry = self._entries.get(provider_name)
            return entry.state if entry else "closed"

    def snapshot(self) -> Dict[str, Dict[str, Any]]:
        with self._lock:
            return {
                name: {
                    "state": entry.state.upper(),
                    "consecutiveFailures": entry.consecutive_failures,
                    "lastFailureAt": entry.last_failure_at,
                    "lastLatencyMs": entry.last_latency_ms,
                    "lastError": entry.last_error,
                }
                for name, entry in self._entries.items()
            }

    def reset(self, provider_name: Optional[str] = None) -> None:
        with self._lock:
            if provider_name is None:
                self._entries.clear()
            else:
                self._entries.pop(provider_name, None)


class _ProviderRateGuard:
    """Lightweight per-provider concurrency cap and minimum inter-request spacing."""

    def __init__(self) -> None:
        self._semaphores: Dict[tuple[int, str], asyncio.Semaphore] = {}
        self._last_call: Dict[str, float] = {}
        self._lock = threading.Lock()

    def semaphore(self, name: str, max_concurrency: Optional[int]) -> Optional[asyncio.Semaphore]:
        if not max_concurrency or max_concurrency <= 0:
            return None
        loop = asyncio.get_running_loop()
        key = (id(loop), name)
        with self._lock:
            sem = self._semaphores.get(key)
            if sem is None:
                sem = asyncio.Semaphore(max_concurrency)
                self._semaphores[key] = sem
            return sem

    async def wait_spacing(self, name: str, min_interval_seconds: float) -> None:
        if min_interval_seconds <= 0:
            return
        with self._lock:
            now = time.monotonic()
            prev = self._last_call.get(name, 0.0)
            wait_s = max(0.0, (prev + min_interval_seconds) - now)
            self._last_call[name] = now + wait_s
        if wait_s > 0:
            await asyncio.sleep(wait_s)


default_breaker_registry = CircuitBreakerRegistry()
_rate_guard = _ProviderRateGuard()


def _extract_http_status(exc: Exception) -> Optional[int]:
    if isinstance(exc, ProviderHttpError):
        return exc.status_code
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code
    return None


def _is_transient_error(exc: Exception) -> bool:
    if isinstance(exc, (asyncio.TimeoutError, httpx.TimeoutException, httpx.NetworkError, ConnectionError, OSError)):
        return True
    status_code = _extract_http_status(exc)
    if status_code is None:
        return False
    return status_code in TRANSIENT_HTTP_STATUSES or status_code >= 500


def _is_client_error(exc: Exception) -> bool:
    status_code = _extract_http_status(exc)
    return status_code is not None and status_code in NON_RETRYABLE_CLIENT_STATUSES


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def with_fallback(
    providers: Sequence[ProviderSpec[T]],
    *,
    timeout_seconds: float = OUTBOUND_HTTP_TIMEOUT_SECONDS,
    cache_key: Optional[str] = None,
    cache_ttl_seconds: int = CACHE_TTL_SECONDS,
    cache_backend: Optional[LayeredCache] = None,
    breaker_registry: Optional[CircuitBreakerRegistry] = None,
    fallback_on_not_found: bool = False,
    retry_backoff_base_seconds: float = 0.08,
) -> OrchestratorResult[T]:
    """Execute ordered providers with timeout, transient retry, circuit breaker, and optional caching."""
    started = time.perf_counter()
    active_cache = cache_backend if cache_backend is not None else default_cache
    breakers = breaker_registry if breaker_registry is not None else default_breaker_registry
    attempted: List[Dict[str, Any]] = []

    if cache_key:
        cached_val = active_cache.get(cache_key)
        if cached_val is not None:
            latency_ms = int((time.perf_counter() - started) * 1000)
            return OrchestratorResult(
                value=cached_val,
                meta={
                    "source": "cache",
                    "provider": f"cache:{active_cache.backend_name}",
                    "fallbackUsed": False,
                    "attemptedProviders": attempted,
                    "cached": True,
                    "latencyMs": latency_ms,
                    "timestamp": _utc_now_iso(),
                },
            )

    last_error: Optional[Exception] = None
    first_configured_seen = False

    for provider in providers:
        try:
            configured = bool(provider.is_configured())
        except Exception:
            configured = False

        if not configured:
            attempted.append({"name": provider.name, "status": "skipped", "error": "not_configured"})
            continue

        allowed, cb_state = breakers.allow_request(provider.name)
        if not allowed:
            first_configured_seen = True
            attempted.append({"name": provider.name, "status": "skipped", "error": f"circuit_{cb_state}"})
            logger.info("Skipping provider %s (circuit=%s)", provider.name, cb_state)
            continue

        per_timeout = provider.timeout_seconds if provider.timeout_seconds is not None else timeout_seconds
        retries = max(0, provider.max_retries)
        sem = _rate_guard.semaphore(provider.name, provider.max_concurrency)
        provider_started = time.perf_counter()
        provider_error: Optional[Exception] = None

        for attempt_idx in range(retries + 1):
            try:
                await _rate_guard.wait_spacing(provider.name, provider.min_interval_seconds)
                if sem is not None:
                    async with sem:
                        value = await asyncio.wait_for(provider.execute(per_timeout), timeout=per_timeout)
                else:
                    value = await asyncio.wait_for(provider.execute(per_timeout), timeout=per_timeout)

                p_latency = int((time.perf_counter() - provider_started) * 1000)
                breakers.record_success(provider.name, latency_ms=p_latency)
                attempted.append({"name": provider.name, "status": "ok", "latencyMs": p_latency})

                fallback_used = first_configured_seen
                resolved_source: DataSourceType = (
                    provider.source if provider.source == "demo_seed" else ("fallback_api" if fallback_used else provider.source)
                )

                if cache_key and resolved_source != "demo_seed":
                    active_cache.set(cache_key, value, ttl_seconds=cache_ttl_seconds)

                total_latency = int((time.perf_counter() - started) * 1000)
                return OrchestratorResult(
                    value=value,
                    meta={
                        "source": resolved_source,
                        "provider": provider.name,
                        "fallbackUsed": fallback_used,
                        "attemptedProviders": attempted,
                        "cached": False,
                        "latencyMs": total_latency,
                        "timestamp": _utc_now_iso(),
                    },
                )
            except Exception as exc:
                provider_error = exc
                status_code = _extract_http_status(exc)

                # Non-retryable client/validation/auth errors MUST NOT fail over (unless explicit 404 flag)
                if _is_client_error(exc):
                    if status_code == 404 and (fallback_on_not_found or provider.fallback_on_not_found):
                        break
                    p_latency = int((time.perf_counter() - provider_started) * 1000)
                    safe_msg = redact_sensitive(str(exc))
                    attempted.append({"name": provider.name, "status": "error", "latencyMs": p_latency, "error": safe_msg})
                    logger.warning("Non-retryable client error from provider %s (HTTP %s): %s", provider.name, status_code, safe_msg)
                    raise

                # Retry only transient failures with small jittered backoff
                if _is_transient_error(exc) and attempt_idx < retries:
                    delay = retry_backoff_base_seconds * (2 ** attempt_idx) + random.uniform(0.0, 0.04)
                    await asyncio.sleep(delay)
                    continue
                break

        first_configured_seen = True
        last_error = provider_error
        p_latency = int((time.perf_counter() - provider_started) * 1000)
        status_code = _extract_http_status(provider_error) if provider_error else None
        is_timeout = isinstance(provider_error, (asyncio.TimeoutError, httpx.TimeoutException))
        is_rate_limit = status_code == 429

        # Only trip circuit breaker on genuine transient/upstream failures, never on explicit 404 fallback
        if provider_error is not None and status_code != 404:
            new_state = breakers.record_failure(
                provider.name,
                latency_ms=p_latency,
                error=str(provider_error) or type(provider_error).__name__,
            )
            if new_state == "open":
                logger.warning("Circuit breaker OPENED for provider %s after repeated failures.", provider.name)

        entry_status = "timeout" if is_timeout else ("rate_limited" if is_rate_limit else "error")
        safe_err = redact_sensitive(str(provider_error) or type(provider_error).__name__) if provider_error else "unknown"
        attempted.append(
            {
                "name": provider.name,
                "status": entry_status,
                "latencyMs": p_latency,
                "error": safe_err,
            }
        )
        logger.warning("Provider %s failed (%s, %dms): %s", provider.name, entry_status, p_latency, safe_err)

    raise AllProvidersFailedError(
        "All configured providers failed or are currently unavailable.",
        attempted_providers=attempted,
        last_error=last_error,
    )
