"""Phase 4 tests: coordinate hygiene, multi-API geocoding, nearby discovery (Muradnagar/Indiranagar),
Overpass timeout fallback, Haversine routing fallback, public store slug listing, and map config safety."""

from __future__ import annotations

import asyncio
import math
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase4_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ALLOW_DEMO_SEED_FALLBACK"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["ENABLE_EXTERNAL_ROUTING"] = "false"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["MAPBOX_ACCESS_TOKEN"] = "sk.secret-server-token-must-never-leak"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase4.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import pharmacies as pharmacies_router  # noqa: E402
from app.schemas import Coordinates, PharmacySchema  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.geospatial import (  # noqa: E402
    _match_centroid_forward,
    _match_centroid_reverse,
    compute_route_with_fallback,
    fetch_external_nearby_pharmacies,
    geocode_forward,
    is_valid_coord,
    to_geojson_point,
)
from app.services.provider_orchestrator import ProviderHttpError, ProviderSpec  # noqa: E402

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)

client = TestClient(app)


def test_coordinate_hygiene_and_geojson_order():
    assert is_valid_coord(28.7848, 77.5036) is True  # Muradnagar
    assert is_valid_coord(12.9784, 77.6408) is True  # Indiranagar
    assert is_valid_coord(0.0, 0.0) is False
    assert is_valid_coord(None, 77.5) is False
    assert is_valid_coord(float("nan"), 77.5) is False
    assert is_valid_coord(float("inf"), 77.5) is False
    assert is_valid_coord(95.0, 77.5) is False
    assert is_valid_coord(28.7, 190.0) is False
    assert is_valid_coord(True, 77.5) is False

    pt = to_geojson_point(28.7848, 77.5036)
    # GeoJSON MUST be [lng, lat]
    assert pt == {"type": "Point", "coordinates": [77.5036, 28.7848]}
    assert to_geojson_point(0, 0) is None

    # Invalid coord API guards
    assert client.get("/api/geo/reverse", params={"lat": 0.0, "lng": 0.0}).status_code == 422
    assert client.get("/api/geo/reverse", params={"lat": 95.0, "lng": 77.5}).status_code == 422
    assert client.get("/api/geo/route", params={"fromLat": 0, "fromLng": 0, "toLat": 28.78, "toLng": 77.50}).status_code == 422
    assert client.get("/api/pharmacies/nearby", params={"lat": 0.0, "lng": 0.0, "radiusKm": 5}).json() == []


def test_indiranagar_and_muradnagar_geocoding_fallback_to_centroids():
    async def fail_provider(_t: float):
        raise ProviderHttpError(503, "upstream down")

    async def indiranagar_centroid(_t: float):
        hit = _match_centroid_forward("Indiranagar")
        assert hit is not None
        return hit

    res_ind = asyncio.run(
        geocode_forward(
            "Indiranagar",
            providers_override=[
                ProviderSpec(name="mapbox_geocoding", execute=fail_provider, max_retries=0),
                ProviderSpec(name="nominatim", execute=fail_provider, max_retries=0),
                ProviderSpec(name="builtin_indian_centroids", execute=indiranagar_centroid, source="fallback_api", max_retries=0),
            ],
        )
    )
    assert res_ind["result"]["locality"] == "Indiranagar"
    assert res_ind["result"]["geo"]["coordinates"][0] == round(res_ind["result"]["lng"], 6)
    assert res_ind["meta"]["fallbackUsed"] is True

    rev_murad = _match_centroid_reverse(28.7848, 77.5036)
    assert "Muradnagar" in rev_murad["label"]
    assert "Indiranagar" not in rev_murad["label"]


def test_muradnagar_nearby_osm_and_overpass_timeout_demo_fallback(monkeypatch):
    # Case A: Real OSM store in Muradnagar -> no Indiranagar leak, holds disabled
    async def fake_muradnagar_osm(_lat: float, _lng: float, _r: float):
        return [
            PharmacySchema(
                id="osm-node-999001",
                name="Shri Balaji Medical Store",
                address="Main Road, Muradnagar",
                area="Muradnagar",
                distance=0.42,
                distanceKm=0.42,
                distanceText="0.42 km away",
                verified=False,
                verificationStatus="unverified",
                inventoryVerified=False,
                stockVerified=False,
                holdsEnabled=False,
                coordinates=Coordinates(x=50.0, y=50.0),
                lat=28.7850,
                lng=77.5050,
                geo=to_geojson_point(28.7850, 77.5050),
                dataSource="openstreetmap",
                source="osm_unverified",
                isDemo=False,
                inventory={},
            )
        ]

    monkeypatch.setattr(pharmacies_router, "_fetch_osm_pharmacies", fake_muradnagar_osm)
    r_osm = client.get(
        "/api/pharmacies/nearby",
        params={"lat": 28.7848, "lng": 77.5036, "radiusKm": 5, "envelope": "true"},
    )
    assert r_osm.status_code == 200
    body = r_osm.json()
    assert body["ok"] is True
    assert len(body["data"]) == 1
    store = body["data"][0]
    assert store["source"] == "osm_unverified"
    assert store["holdsEnabled"] is False
    assert store["stockVerified"] is False
    assert store["inventory"] == {}
    assert store["area"] == "Muradnagar"

    # Attempt to place hold on OSM store -> blocked with 400
    demo_login = client.post("/api/auth/demo-login", json={"role": "patient"})
    assert demo_login.status_code == 200
    hold_attempt = client.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": "osm-node-999001",
            "quantity": 1,
            "patientName": "Test Patient",
        },
    )
    assert hold_attempt.status_code == 400

    # Case B: Overpass timeout -> demo fallback only with honest distanceKm (> 1700 km)
    async def timeout_osm(_lat: float, _lng: float, _r: float):
        return []

    monkeypatch.setattr(pharmacies_router, "_fetch_osm_pharmacies", timeout_osm)
    r_fallback = client.get(
        "/api/pharmacies/nearby",
        params={"lat": 28.7848, "lng": 77.5036, "radiusKm": 5, "envelope": "true"},
    )
    assert r_fallback.status_code == 200
    fb_body = r_fallback.json()
    assert fb_body["meta"]["source"] == "demo_seed"
    assert fb_body["meta"]["fallbackUsed"] is True
    assert len(fb_body["data"]) >= 1
    for ds in fb_body["data"]:
        assert ds["source"] == "demo_seed"
        assert ds["distanceKm"] > 1700.0  # Honest Muradnagar -> Indiranagar distance!

    # Direct orchestrator timeout test on Overpass provider chain
    async def slow_overpass(_t: float):
        await asyncio.sleep(0.2)
        return []

    ext_res = asyncio.run(
        fetch_external_nearby_pharmacies(
            28.7848,
            77.5036,
            5.0,
            providers_override=[
                ProviderSpec(name="overpass_osm", execute=slow_overpass, timeout_seconds=0.03, max_retries=0),
            ],
        )
    )
    assert ext_res["stores"] == []
    assert ext_res["meta"]["attemptedProviders"][0]["status"] == "timeout"


def test_haversine_routing_fallback_when_external_apis_disabled(monkeypatch):
    from app.services import geospatial as geo_svc

    monkeypatch.setattr(geo_svc, "ENABLE_EXTERNAL_ROUTING", False)
    r = client.get(
        "/api/geo/route",
        params={
            "fromLat": 28.7848,
            "fromLng": 77.5036,
            "toLat": 28.6692,
            "toLng": 77.4538,
            "mode": "driving",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    route = body["data"]
    assert route["estimated"] is True
    assert route["provider"] == "haversine_estimate"
    assert 10.0 <= route["distanceKm"] <= 25.0
    assert route["durationMinutes"] > 0
    # GeoJSON LineString coordinates must be [lng, lat]
    assert route["geometry"]["type"] == "LineString"
    assert route["geometry"]["coordinates"][0] == [77.5036, 28.7848]


def test_public_store_slug_listing_and_map_config_secret_safety():
    # Lookup by slugified ID / name returns safe public fields only
    r = client.get("/api/pharmacies/xyz-pharmacy")
    assert r.status_code == 200
    data = r.json()
    assert data["id"] == "xyz-pharmacy"
    assert data["geo"]["type"] == "Point"
    for forbidden in ("passwordHash", "password_hash", "email", "auditLogs", "reservations"):
        assert forbidden not in data

    # Lookup by slugified pharmacy name
    r_slug = client.get("/api/pharmacies/demo-pharmacy-a-sample-store-indiranagar")
    assert r_slug.status_code == 200
    assert r_slug.json()["id"] == "xyz-pharmacy"

    # /api/map/config MUST NEVER leak secret sk.* Mapbox token
    cfg = client.get("/api/map/config")
    assert cfg.status_code == 200
    cfg_body = cfg.json()["data"]
    assert cfg_body["mapboxConfigured"] is False
    assert cfg_body["mapboxPublicToken"] is None
    assert cfg_body["provider"] == "osm_leaflet"
    assert "sk.secret" not in str(cfg_body)
