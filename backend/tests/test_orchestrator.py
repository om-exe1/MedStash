"""Unit tests for Phase 1 backend infrastructure: orchestrator, circuit breaker, cache, envelope, redaction."""

from __future__ import annotations

import asyncio
from pathlib import Path
import sys
import time

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.middleware import rate_limiter, sanitize_mapping, sanitize_text  # noqa: E402
from app.services.cache import LayeredCache  # noqa: E402
from app.services.envelope import send_error, send_success  # noqa: E402
from app.services.provider_orchestrator import (  # noqa: E402
    AllProvidersFailedError,
    CircuitBreakerRegistry,
    ProviderHttpError,
    ProviderSpec,
    redact_sensitive,
    with_fallback,
)


def test_with_fallback_succeeds_on_primary():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)

    async def primary(_timeout: float):
        return {"ok_from": "primary"}

    async def backup(_timeout: float):
        raise AssertionError("backup should not be called")

    res = asyncio.run(
        with_fallback(
            [
                ProviderSpec(name="primary", execute=primary),
                ProviderSpec(name="backup", execute=backup),
            ],
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    assert res.value == {"ok_from": "primary"}
    assert res.meta["source"] == "live"
    assert res.meta["provider"] == "primary"
    assert res.meta["fallbackUsed"] is False
    assert res.meta["cached"] is False
    assert res.meta["attemptedProviders"][0]["status"] == "ok"


def test_with_fallback_fails_over_on_timeout_and_500():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)

    async def slow_primary(_timeout: float):
        await asyncio.sleep(0.5)
        return "too-slow"

    async def failing_500(_timeout: float):
        raise ProviderHttpError(500, "upstream crash")

    async def healthy_fallback(_timeout: float):
        return {"items": [1, 2, 3]}

    res = asyncio.run(
        with_fallback(
            [
                ProviderSpec(name="slow_primary", execute=slow_primary, timeout_seconds=0.05, max_retries=0),
                ProviderSpec(name="failing_500", execute=failing_500, max_retries=0),
                ProviderSpec(name="healthy_fallback", execute=healthy_fallback),
            ],
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    assert res.value == {"items": [1, 2, 3]}
    assert res.meta["source"] == "fallback_api"
    assert res.meta["provider"] == "healthy_fallback"
    assert res.meta["fallbackUsed"] is True
    statuses = [(a["name"], a["status"]) for a in res.meta["attemptedProviders"]]
    assert statuses == [
        ("slow_primary", "timeout"),
        ("failing_500", "error"),
        ("healthy_fallback", "ok"),
    ]


def test_with_fallback_skips_unconfigured_providers():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)

    async def unused(_timeout: float):
        raise AssertionError("unconfigured provider should be skipped")

    async def primary(_timeout: float):
        return "ready"

    res = asyncio.run(
        with_fallback(
            [
                ProviderSpec(name="keyed_missing", execute=unused, is_configured=lambda: False),
                ProviderSpec(name="osm_free", execute=primary),
            ],
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    assert res.value == "ready"
    assert res.meta["fallbackUsed"] is False
    assert res.meta["attemptedProviders"][0] == {
        "name": "keyed_missing",
        "status": "skipped",
        "error": "not_configured",
    }


def test_circuit_breaker_trips_and_recovers():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=2, cooldown_seconds=0.15)
    calls = {"dead": 0}

    async def flaky(_timeout: float):
        calls["dead"] += 1
        if breakers.state("flaky") != "half_open":
            raise ProviderHttpError(503, "down")
        return "recovered"

    async def backup(_timeout: float):
        return "from_backup"

    chain = [
        ProviderSpec(name="flaky", execute=flaky, max_retries=0),
        ProviderSpec(name="backup", execute=backup, max_retries=0),
    ]

    # Trip breaker after 2 consecutive failures
    r1 = asyncio.run(with_fallback(chain, cache_backend=cache, breaker_registry=breakers))
    r2 = asyncio.run(with_fallback(chain, cache_backend=cache, breaker_registry=breakers))
    assert r1.value == "from_backup" and r2.value == "from_backup"
    assert breakers.state("flaky") == "open"
    assert calls["dead"] == 2

    # While OPEN, flaky must be skipped immediately without executing
    r3 = asyncio.run(with_fallback(chain, cache_backend=cache, breaker_registry=breakers))
    assert r3.value == "from_backup"
    assert calls["dead"] == 2
    assert r3.meta["attemptedProviders"][0]["error"] == "circuit_open"

    # Wait for cooldown -> HALF_OPEN probe succeeds -> CLOSED
    time.sleep(0.18)
    r4 = asyncio.run(with_fallback(chain, cache_backend=cache, breaker_registry=breakers))
    assert r4.value == "recovered"
    assert r4.meta["provider"] == "flaky"
    assert breakers.state("flaky") == "closed"


def test_does_not_failover_on_400_validation_error():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)
    backup_called = False

    async def bad_req(_timeout: float):
        raise ProviderHttpError(400, "invalid query parameter")

    async def backup(_timeout: float):
        nonlocal backup_called
        backup_called = True
        return "nope"

    with pytest.raises(ProviderHttpError) as exc_info:
        asyncio.run(
            with_fallback(
                [
                    ProviderSpec(name="bad_req", execute=bad_req, max_retries=2),
                    ProviderSpec(name="backup", execute=backup),
                ],
                cache_backend=cache,
                breaker_registry=breakers,
            )
        )
    assert exc_info.value.status_code == 400
    assert backup_called is False
    assert breakers.state("bad_req") == "closed"


def test_fallback_on_not_found_when_explicitly_enabled():
    cache = LayeredCache(redis_url=None)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)

    async def missing(_timeout: float):
        raise ProviderHttpError(404, "not found")

    async def backup(_timeout: float):
        return "found-in-backup"

    res = asyncio.run(
        with_fallback(
            [
                ProviderSpec(name="primary", execute=missing, fallback_on_not_found=True),
                ProviderSpec(name="backup", execute=backup),
            ],
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    assert res.value == "found-in-backup"
    assert res.meta["fallbackUsed"] is True
    assert breakers.state("primary") == "closed"


def test_cache_hit_and_all_providers_failed():
    cache = LayeredCache(redis_url=None, max_items=2)
    breakers = CircuitBreakerRegistry(threshold=3, cooldown_seconds=1.0)
    calls = 0

    async def primary(_timeout: float):
        nonlocal calls
        calls += 1
        return {"value": 42}

    first = asyncio.run(
        with_fallback(
            [ProviderSpec(name="p", execute=primary)],
            cache_key="geo:test",
            cache_ttl_seconds=60,
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    second = asyncio.run(
        with_fallback(
            [ProviderSpec(name="p", execute=primary)],
            cache_key="geo:test",
            cache_ttl_seconds=60,
            cache_backend=cache,
            breaker_registry=breakers,
        )
    )
    assert first.value == {"value": 42} and first.meta["cached"] is False
    assert second.value == {"value": 42} and second.meta["cached"] is True
    assert second.meta["source"] == "cache"
    assert calls == 1

    async def fail(_timeout: float):
        raise ProviderHttpError(502, "bad gateway")

    with pytest.raises(AllProvidersFailedError):
        asyncio.run(
            with_fallback(
                [ProviderSpec(name="dead", execute=fail, max_retries=0)],
                cache_backend=cache,
                breaker_registry=breakers,
            )
        )


def test_redaction_sanitization_envelope_and_headers():
    masked = redact_sensitive("GET /x?api_key=sk_live_12345 authorization=Bearer abc.def user=alice@example.com")
    assert "sk_live_12345" not in masked
    assert "abc.def" not in masked
    assert "alice@example.com" not in masked

    assert sanitize_text("  hello\x00world  ") == "helloworld"
    cleaned = sanitize_mapping({"$ne": "bad", "ok": "val\x07", "nested": {"a.b": 1, "name": "test"}})
    assert cleaned == {"ok": "val", "nested": {"name": "test"}}

    ok_resp = send_success({"hello": "world"})
    assert ok_resp.status_code == 200
    assert ok_resp.headers["X-Data-Source"] == "live"
    assert ok_resp.headers["X-Cache"] == "MISS"

    err_resp = send_error("BAD_INPUT", "Invalid field", status_code=422)
    assert err_resp.status_code == 422

    rate_limiter.reset()
    client = TestClient(app)
    r = client.get("/api/health", headers={"X-Request-Id": "test-req-1234"})
    assert r.status_code == 200
    assert r.headers["X-Request-Id"] == "test-req-1234"
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.json()["cacheBackend"] in ("memory", "redis")


def test_rate_limiter_enforces_429_and_body_size_cap():
    from app.middleware import SlidingWindowRateLimiter, _tier_for_path

    rl = SlidingWindowRateLimiter()
    assert rl.allow("auth:1.2.3.4", limit=2, window_seconds=60)[0] is True
    assert rl.allow("auth:1.2.3.4", limit=2, window_seconds=60)[0] is True
    assert rl.allow("auth:1.2.3.4", limit=2, window_seconds=60) == (False, 0)

    assert _tier_for_path("/api/auth/login")[0] == "auth"
    assert _tier_for_path("/api/auth/me")[0] == "default"
    assert _tier_for_path("/api/geo/reverse")[0] == "geo"

    client = TestClient(app)
    oversized = client.post(
        "/api/auth/login",
        content=b"x" * (1024 * 1024 + 32),
        headers={"Content-Type": "application/json"},
    )
    assert oversized.status_code == 413
