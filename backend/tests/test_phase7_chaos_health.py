"""Phase 7 SRE & Chaos tests: liveness, protected provider diagnostics (zero secret leakage),
multi-API failover on 500/429/timeout/missing-key, circuit breaker OPEN->HALF_OPEN->CLOSED recovery,
and clean shutdown hygiene."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase7_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["HOLD_SWEEPER_ENABLED"] = "false"
os.environ["HEALTH_CHECK_SECRET"] = "test-health-secret-phase7"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase7.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import main as main_mod  # noqa: E402
from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.cache import LayeredCache  # noqa: E402
from app.services.geospatial import compute_route_with_fallback, geocode_forward  # noqa: E402
from app.services.holds import HoldEventBus  # noqa: E402
from app.services.medicine_enrichment import enrich_medicine_query  # noqa: E402
from app.services.provider_orchestrator import (  # noqa: E402
    CircuitBreakerRegistry,
    ProviderHttpError,
    ProviderSpec,
    with_fallback,
)

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)

client = TestClient(main_mod.app)


def test_liveness_and_protected_providers_health(monkeypatch):
    monkeypatch.setattr(main_mod, "HEALTH_CHECK_SECRET", "test-health-secret-phase7")

    live = client.get("/api/health")
    assert live.status_code == 200
    lb = live.json()
    assert lb["ok"] is True
    assert lb["db"] == "up"
    assert lb["uptimeSeconds"] >= 0
    assert "version" in lb

    # Unauthenticated and wrong secret rejected
    assert client.get("/api/health/providers").status_code == 401
    assert client.get("/api/health/providers", headers={"X-Health-Secret": "wrong"}).status_code == 401

    # Non-admin patient rejected with 403
    patient = TestClient(main_mod.app)
    assert patient.post("/api/auth/demo-login", json={"role": "patient"}).status_code == 200
    assert patient.get("/api/health/providers").status_code == 403

    # Valid secret returns all 9 provider groups with ZERO secret leakage
    deep = client.get("/api/health/providers", headers={"X-Health-Secret": "test-health-secret-phase7"})
    assert deep.status_code == 200
    body = deep.json()
    for section in ("database", "redis", "geocoders", "pharmacyDiscovery", "routing", "drugSaltApis", "email", "sms", "storage"):
        assert section in body
    assert "test-health-secret-phase7" not in str(body)


def test_chaos_failover_500_429_timeout_missing_key_and_breaker_recovery():
    breakers = CircuitBreakerRegistry(threshold=2, cooldown_seconds=0.15)
    attempts = {"primary": 0}

    async def fail_500(_t: float):
        attempts["primary"] += 1
        raise ProviderHttpError(500, "simulated 500")

    async def fail_429(_t: float):
        raise ProviderHttpError(429, "rate limited")

    async def fail_timeout(_t: float):
        await asyncio.sleep(0.2)
        return "never"

    async def ok_fallback(_t: float):
        return {"ok": True, "tier": 3}

    async def run_chaos():
        # 1. Missing key skipped, 500 fails over, 429 fails over -> #3 succeeds
        res = await with_fallback(
            [
                ProviderSpec(name="unconfigured_p0", is_configured=lambda: False, execute=ok_fallback),
                ProviderSpec(name="chaos_500_p1", execute=fail_500, max_retries=0),
                ProviderSpec(name="chaos_429_p2", execute=fail_429, max_retries=0),
                ProviderSpec(name="chaos_timeout_p3", execute=fail_timeout, timeout_seconds=0.03, max_retries=0),
                ProviderSpec(name="healthy_p4", execute=ok_fallback, source="fallback_api", max_retries=0),
            ],
            breaker_registry=breakers,
        )
        assert res.value == {"ok": True, "tier": 3}
        assert res.meta["fallbackUsed"] is True
        assert res.meta["provider"] == "healthy_p4"
        assert res.meta["attemptedProviders"][0]["status"] == "skipped"
        assert res.meta["attemptedProviders"][1]["status"] == "error"
        assert res.meta["attemptedProviders"][2]["status"] == "rate_limited"
        assert res.meta["attemptedProviders"][3]["status"] == "timeout"

        # 2. Second failure trips circuit breaker OPEN for chaos_500_p1
        res2 = await with_fallback(
            [
                ProviderSpec(name="chaos_500_p1", execute=fail_500, max_retries=0),
                ProviderSpec(name="healthy_p4", execute=ok_fallback, source="fallback_api", max_retries=0),
            ],
            breaker_registry=breakers,
        )
        assert res2.meta["provider"] == "healthy_p4"
        snap = breakers.snapshot()
        assert snap["chaos_500_p1"]["state"] == "OPEN"
        assert snap["chaos_500_p1"]["lastFailureAt"] is not None

        # 3. While OPEN, primary is skipped immediately (no extra calls)
        before_calls = attempts["primary"]
        await with_fallback(
            [
                ProviderSpec(name="chaos_500_p1", execute=fail_500, max_retries=0),
                ProviderSpec(name="healthy_p4", execute=ok_fallback, source="fallback_api", max_retries=0),
            ],
            breaker_registry=breakers,
        )
        assert attempts["primary"] == before_calls

        # 4. After cooldown, HALF_OPEN probe succeeds -> recovers to CLOSED
        await asyncio.sleep(0.18)

        async def recovered_p1(_t: float):
            return {"recovered": True}

        res3 = await with_fallback(
            [ProviderSpec(name="chaos_500_p1", execute=recovered_p1, max_retries=0)],
            breaker_registry=breakers,
        )
        assert res3.value == {"recovered": True}
        assert breakers.snapshot()["chaos_500_p1"]["state"] == "CLOSED"

    asyncio.run(run_chaos())


def test_module_level_chaos_and_clean_shutdown():
    async def boom(_t: float):
        raise ProviderHttpError(503, "down")

    # Search enrichment falls back cleanly
    async def local_salt(_t: float):
        return {"normalizedQuery": "Dolo 650", "genericSalt": "Paracetamol", "enrichmentSource": "local_salt_map"}

    enr = asyncio.run(
        enrich_medicine_query(
            "dolo",
            providers_override=[
                ProviderSpec(name="rxnorm", execute=boom, max_retries=0),
                ProviderSpec(name="local_salt_map", execute=local_salt, source="fallback_api", max_retries=0),
            ],
        )
    )
    assert enr["meta"]["fallbackUsed"] is True
    assert enr["meta"]["provider"] == "local_salt_map"

    # Geocoding falls back cleanly
    async def centroid(_t: float):
        return {"lat": 28.7848, "lng": 77.5036, "label": "Muradnagar, Ghaziabad"}

    geo = asyncio.run(
        geocode_forward(
            "Muradnagar",
            providers_override=[
                ProviderSpec(name="mapbox_geocoding", execute=boom, max_retries=0),
                ProviderSpec(name="builtin_indian_centroids", execute=centroid, source="fallback_api", max_retries=0),
            ],
        )
    )
    assert geo["meta"]["fallbackUsed"] is True
    assert geo["meta"]["provider"] == "builtin_indian_centroids"

    # Routing falls back cleanly
    async def hav(_t: float):
        return {"distanceKm": 16.5, "durationMinutes": 45, "estimated": True}

    rt = asyncio.run(
        compute_route_with_fallback(
            28.7848,
            77.5036,
            28.6692,
            77.4538,
            providers_override=[
                ProviderSpec(name="osrm", execute=boom, max_retries=0),
                ProviderSpec(name="haversine_estimate", execute=hav, source="fallback_api", max_retries=0),
            ],
        )
    )
    assert rt["meta"]["fallbackUsed"] is True
    assert rt["route"]["estimated"] is True

    # Shutdown hygiene executes cleanly without error
    tmp_cache = LayeredCache(redis_url=None)
    tmp_cache.set("k", {"v": 1})
    tmp_cache.close()
    bus = HoldEventBus()
    bus.close_all()
