"""Multi-API geospatial service built on Phase 1's with_fallback() orchestrator.

Provides:
- Strict coordinate hygiene & GeoJSON [lng, lat] helpers (guards NaN, Inf, null, out-of-range, (0, 0))
- 4-tier forward & reverse geocoding (Mapbox -> Nominatim [1 req/s] -> Geoapify/LocationIQ/Photon -> Built-in Indian centroids + DB partner cities)
- Multi-API nearby pharmacy discovery (Overpass -> Geoapify Places -> Mapbox Search) with 20-min grid cache
  (external records are ALWAYS marked unverified with holdsEnabled=False, stockVerified=False, inventory={})
- 3-tier distance / ETA / route chain (Mapbox Directions -> OpenRouteService / OSRM -> Haversine estimate)
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import math
from pathlib import Path
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple
import urllib.parse

import httpx
from sqlalchemy.orm import Session

from ..config import (
    ENABLE_EXTERNAL_ROUTING,
    GEOAPIFY_API_KEY,
    GEOCODE_USER_AGENT,
    LOCATIONIQ_API_KEY,
    MAPBOX_ACCESS_TOKEN,
    OPENROUTESERVICE_API_KEY,
    OSRM_BASE_URL,
    PHOTON_BASE_URL,
)
from ..models import Pharmacy
from .provider_orchestrator import (
    AllProvidersFailedError,
    ProviderHttpError,
    ProviderSpec,
    with_fallback,
)

logger = logging.getLogger("medstash.geospatial")

LOCALITIES_PATH = Path(__file__).resolve().parent.parent / "data" / "indian_localities.json"
GEOCODE_CACHE_TTL_SECONDS = 86400       # 24 hours
NEARBY_GRID_CACHE_TTL_SECONDS = 1200    # 20 minutes
ROUTE_CACHE_TTL_SECONDS = 900           # 15 minutes

_LOCALITIES_CACHE: Optional[List[Dict[str, Any]]] = None
_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]+")
_MULTISPACE_RE = re.compile(r"\s+")

_URBAN_SPEED_KMH = {
    "driving": 22.0,
    "cycling": 14.0,
    "walking": 4.5,
}


def _normalize_place_text(raw: str) -> str:
    cleaned = _NON_ALNUM_RE.sub(" ", (raw or "").lower())
    return _MULTISPACE_RE.sub(" ", cleaned).strip()


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# 1. Coordinate Hygiene & GeoJSON [lng, lat]
# ---------------------------------------------------------------------------

def is_null_island(lat: float, lng: float, tol: float = 0.01) -> bool:
    return abs(lat) < tol and abs(lng) < tol


def is_valid_coord(lat: Any, lng: Any, *, allow_null_island: bool = False) -> bool:
    if lat is None or lng is None or isinstance(lat, bool) or isinstance(lng, bool):
        return False
    try:
        la = float(lat)
        ln = float(lng)
    except (TypeError, ValueError):
        return False
    if not (math.isfinite(la) and math.isfinite(ln)):
        return False
    if la < -90.0 or la > 90.0 or ln < -180.0 or ln > 180.0:
        return False
    if not allow_null_island and is_null_island(la, ln):
        return False
    return True


def validate_coord(lat: Any, lng: Any, *, allow_null_island: bool = False) -> Tuple[float, float]:
    if not is_valid_coord(lat, lng, allow_null_island=allow_null_island):
        raise ValueError("Invalid coordinates: expected finite lat in [-90,90], lng in [-180,180], not (0,0).")
    return float(lat), float(lng)


def to_geojson_point(lat: Any, lng: Any) -> Optional[Dict[str, Any]]:
    """Return strict GeoJSON Point with [lng, lat] coordinate order, or None if invalid."""
    if not is_valid_coord(lat, lng):
        return None
    return {"type": "Point", "coordinates": [round(float(lng), 6), round(float(lat), 6)]}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    earth_radius_km = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(earth_radius_km * c, 2)


def grid_cache_key(prefix: str, lat: float, lng: float, *, precision: int = 2, extra: str = "") -> str:
    la = round(float(lat), precision)
    ln = round(float(lng), precision)
    suffix = f":{extra}" if extra else ""
    return f"{prefix}:{la:.{precision}f}:{ln:.{precision}f}{suffix}"


def haversine_route_estimate(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str = "driving",
) -> Dict[str, Any]:
    straight_km = haversine_km(from_lat, from_lng, to_lat, to_lng)
    # Apply modest urban road-winding factor for non-straight street grids
    road_factor = 1.25 if mode == "driving" else (1.18 if mode == "cycling" else 1.12)
    est_km = round(straight_km * road_factor, 2)
    speed = _URBAN_SPEED_KMH.get(mode, 22.0)
    eta_minutes = max(1, int(math.ceil((est_km / speed) * 60))) if est_km > 0 else 0
    return {
        "distanceKm": est_km,
        "straightLineKm": straight_km,
        "durationMinutes": eta_minutes,
        "mode": mode,
        "estimated": True,
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [round(from_lng, 6), round(from_lat, 6)],
                [round(to_lng, 6), round(to_lat, 6)],
            ],
        },
        "provider": "haversine_estimate",
    }


# ---------------------------------------------------------------------------
# 2. Built-in Indian Locality Centroid Table (+ DB Partner City Centroids)
# ---------------------------------------------------------------------------

def load_indian_localities() -> List[Dict[str, Any]]:
    global _LOCALITIES_CACHE
    if _LOCALITIES_CACHE is not None:
        return _LOCALITIES_CACHE
    try:
        payload = json.loads(LOCALITIES_PATH.read_text(encoding="utf-8"))
        rows = payload.get("localities", [])
        if isinstance(rows, list):
            _LOCALITIES_CACHE = rows
            return rows
    except Exception as exc:
        logger.warning("Failed to load indian_localities.json: %s", type(exc).__name__)
    _LOCALITIES_CACHE = []
    return []


def _match_centroid_forward(query: str, db: Optional[Session] = None) -> Optional[Dict[str, Any]]:
    q_norm = _normalize_place_text(query)
    if not q_norm:
        return None

    for loc in load_indian_localities():
        names = [loc.get("name", ""), *loc.get("aliases", [])]
        for candidate in names:
            c_norm = _normalize_place_text(str(candidate))
            if c_norm and (q_norm == c_norm or c_norm in q_norm or q_norm in c_norm):
                lat = float(loc["lat"])
                lng = float(loc["lng"])
                label = f"{loc['name']}, {loc['city']}, {loc['state']}" if loc["name"] != loc["city"] else f"{loc['city']}, {loc['state']}"
                return {
                    "lat": lat,
                    "lng": lng,
                    "geo": to_geojson_point(lat, lng),
                    "label": label,
                    "locality": loc["name"],
                    "city": loc.get("city"),
                    "state": loc.get("state"),
                    "approximate": True,
                    "provider": "builtin_indian_centroids",
                }

    if db is not None:
        rows = (
            db.query(Pharmacy)
            .filter(Pharmacy.lat.isnot(None), Pharmacy.lng.isnot(None))
            .all()
        )
        matching = [
            p for p in rows
            if is_valid_coord(p.lat, p.lng)
            and (q_norm in _normalize_place_text(p.area or "") or q_norm in _normalize_place_text(p.address or ""))
        ]
        if matching:
            avg_lat = round(sum(float(p.lat) for p in matching) / len(matching), 6)
            avg_lng = round(sum(float(p.lng) for p in matching) / len(matching), 6)
            area_name = matching[0].area or query.strip()
            return {
                "lat": avg_lat,
                "lng": avg_lng,
                "geo": to_geojson_point(avg_lat, avg_lng),
                "label": f"{area_name} (partner area centroid)",
                "locality": area_name,
                "city": area_name,
                "state": None,
                "approximate": True,
                "provider": "db_partner_centroids",
            }
    return None


def _match_centroid_reverse(lat: float, lng: float, db: Optional[Session] = None) -> Dict[str, Any]:
    best_dist = float("inf")
    best_label = f"{lat:.4f}, {lng:.4f}"
    best_locality = "Current Location"
    best_city: Optional[str] = None
    best_state: Optional[str] = None

    for loc in load_indian_localities():
        d = haversine_km(lat, lng, float(loc["lat"]), float(loc["lng"]))
        if d < best_dist:
            best_dist = d
            best_locality = loc["name"]
            best_city = loc.get("city")
            best_state = loc.get("state")
            if d <= 25:
                best_label = (
                    f"{loc['name']}, {loc['city']}"
                    if loc["name"] != loc["city"]
                    else f"{loc['city']}, {loc['state']}"
                )
            else:
                best_label = f"Near {loc['city']}, {loc['state']} ({round(d)} km)"

    if db is not None:
        rows = db.query(Pharmacy).filter(Pharmacy.lat.isnot(None), Pharmacy.lng.isnot(None)).all()
        for p in rows:
            if not is_valid_coord(p.lat, p.lng):
                continue
            d = haversine_km(lat, lng, float(p.lat), float(p.lng))
            if d < best_dist and d <= 15:
                best_dist = d
                best_locality = p.area or best_locality
                best_label = f"{p.area} (near {p.name})" if p.area else best_label

    return {
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "geo": to_geojson_point(lat, lng),
        "label": best_label,
        "locality": best_locality,
        "city": best_city,
        "state": best_state,
        "approximate": True,
        "distanceToCentroidKm": round(best_dist, 2) if math.isfinite(best_dist) else None,
        "provider": "builtin_indian_centroids",
    }


# ---------------------------------------------------------------------------
# 3. Multi-API Geocoding Chains (Forward & Reverse)
# ---------------------------------------------------------------------------

async def _mapbox_forward(query: str, timeout_s: float) -> Dict[str, Any]:
    encoded = urllib.parse.quote(query.strip())
    url = f"https://api.mapbox.com/geocoding/v5/mapbox.places/{encoded}.json"
    params = {"access_token": MAPBOX_ACCESS_TOKEN, "limit": 1, "country": "IN"}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Mapbox geocoding HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No Mapbox geocode result")
    feat = features[0]
    lng, lat = feat["center"][0], feat["center"][1]
    return {
        "lat": float(lat),
        "lng": float(lng),
        "geo": to_geojson_point(lat, lng),
        "label": feat.get("place_name") or query.strip(),
        "locality": feat.get("text") or query.strip(),
        "approximate": False,
        "provider": "mapbox_geocoding",
    }


async def _nominatim_forward(query: str, timeout_s: float) -> Dict[str, Any]:
    headers = {"User-Agent": GEOCODE_USER_AGENT}
    params = {"format": "json", "q": query.strip(), "limit": 1, "addressdetails": 1}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://nominatim.openstreetmap.org/search", params=params, headers=headers)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Nominatim HTTP {resp.status_code}")
    items = resp.json() or []
    if not items:
        raise ProviderHttpError(404, "No Nominatim result")
    item = items[0]
    lat, lng = float(item["lat"]), float(item["lon"])
    addr = item.get("address") or {}
    locality = addr.get("suburb") or addr.get("neighbourhood") or addr.get("town") or addr.get("city") or query.strip()
    return {
        "lat": lat,
        "lng": lng,
        "geo": to_geojson_point(lat, lng),
        "label": item.get("display_name") or locality,
        "locality": locality,
        "city": addr.get("city") or addr.get("town"),
        "state": addr.get("state"),
        "approximate": False,
        "provider": "nominatim",
    }


async def _geoapify_forward(query: str, timeout_s: float) -> Dict[str, Any]:
    params = {"text": query.strip(), "limit": 1, "apiKey": GEOAPIFY_API_KEY, "filter": "countrycode:in"}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.geoapify.com/v1/geocode/search", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Geoapify HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No Geoapify result")
    props = features[0].get("properties") or {}
    lng, lat = features[0]["geometry"]["coordinates"][0], features[0]["geometry"]["coordinates"][1]
    return {
        "lat": float(lat),
        "lng": float(lng),
        "geo": to_geojson_point(lat, lng),
        "label": props.get("formatted") or query.strip(),
        "locality": props.get("suburb") or props.get("city") or query.strip(),
        "city": props.get("city"),
        "state": props.get("state"),
        "approximate": False,
        "provider": "geoapify_geocoding",
    }


async def _locationiq_forward(query: str, timeout_s: float) -> Dict[str, Any]:
    params = {"key": LOCATIONIQ_API_KEY, "q": query.strip(), "format": "json", "limit": 1}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://us1.locationiq.com/v1/search", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"LocationIQ HTTP {resp.status_code}")
    items = resp.json() or []
    if not items:
        raise ProviderHttpError(404, "No LocationIQ result")
    item = items[0]
    lat, lng = float(item["lat"]), float(item["lon"])
    return {
        "lat": lat,
        "lng": lng,
        "geo": to_geojson_point(lat, lng),
        "label": item.get("display_name") or query.strip(),
        "locality": query.strip(),
        "approximate": False,
        "provider": "locationiq",
    }


async def _photon_forward(query: str, timeout_s: float) -> Dict[str, Any]:
    params = {"q": query.strip(), "limit": 1}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(f"{PHOTON_BASE_URL}/api/", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Photon HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No Photon result")
    props = features[0].get("properties") or {}
    lng, lat = features[0]["geometry"]["coordinates"][0], features[0]["geometry"]["coordinates"][1]
    parts = [props.get("name"), props.get("city"), props.get("state")]
    label = ", ".join(str(p).strip() for p in parts if p) or query.strip()
    return {
        "lat": float(lat),
        "lng": float(lng),
        "geo": to_geojson_point(lat, lng),
        "label": label,
        "locality": props.get("name") or props.get("city") or query.strip(),
        "city": props.get("city"),
        "state": props.get("state"),
        "approximate": False,
        "provider": "photon",
    }


async def geocode_forward(
    query: str,
    *,
    db: Optional[Session] = None,
    providers_override: Optional[Sequence[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Forward-geocode locality/address via 4-tier failover chain with 24h cache."""
    clean_q = query.strip()
    norm_q = _normalize_place_text(clean_q)
    if not norm_q:
        raise ValueError("Search query cannot be empty.")

    def _default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        async def _centroid_exec(_t: float) -> Dict[str, Any]:
            hit = _match_centroid_forward(clean_q, db=db)
            if not hit:
                raise ProviderHttpError(404, "No built-in centroid match")
            return hit

        return [
            ProviderSpec(
                name="mapbox_geocoding",
                is_configured=lambda: bool(MAPBOX_ACCESS_TOKEN),
                execute=lambda t: _mapbox_forward(clean_q, t),
                source="live",
                timeout_seconds=3.5,
                max_retries=1,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="nominatim",
                is_configured=lambda: True,
                execute=lambda t: _nominatim_forward(clean_q, t),
                source="fallback_api",
                timeout_seconds=4.0,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=1,
                min_interval_seconds=1.0,
            ),
            ProviderSpec(
                name="geoapify_geocoding",
                is_configured=lambda: bool(GEOAPIFY_API_KEY),
                execute=lambda t: _geoapify_forward(clean_q, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="locationiq",
                is_configured=lambda: bool(LOCATIONIQ_API_KEY),
                execute=lambda t: _locationiq_forward(clean_q, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="photon",
                is_configured=lambda: True,
                execute=lambda t: _photon_forward(clean_q, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=2,
            ),
            ProviderSpec(
                name="builtin_indian_centroids",
                is_configured=lambda: True,
                execute=_centroid_exec,
                source="fallback_api",
                timeout_seconds=1.0,
                max_retries=0,
                fallback_on_not_found=True,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    cache_key = None if providers_override is not None else f"geo:fwd:{norm_q}"
    try:
        res = await with_fallback(
            providers,
            cache_key=cache_key,
            cache_ttl_seconds=GEOCODE_CACHE_TTL_SECONDS,
            fallback_on_not_found=True,
        )
        return {"result": res.value, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "result": None,
            "meta": {
                "source": "live",
                "provider": "none",
                "fallbackUsed": True,
                "attemptedProviders": exc.attempted_providers,
                "cached": False,
                "latencyMs": 0,
                "timestamp": _utc_now_iso(),
            },
        }


async def _mapbox_reverse(lat: float, lng: float, timeout_s: float) -> Dict[str, Any]:
    url = f"https://api.mapbox.com/geocoding/v5/mapbox.places/{lng:.6f},{lat:.6f}.json"
    params = {"access_token": MAPBOX_ACCESS_TOKEN, "limit": 1}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Mapbox reverse HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No Mapbox reverse match")
    feat = features[0]
    return {
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "geo": to_geojson_point(lat, lng),
        "label": feat.get("place_name") or f"{lat:.4f}, {lng:.4f}",
        "locality": feat.get("text") or "Current Location",
        "approximate": False,
        "provider": "mapbox_geocoding",
    }


async def _nominatim_reverse(lat: float, lng: float, timeout_s: float) -> Dict[str, Any]:
    headers = {"User-Agent": GEOCODE_USER_AGENT}
    params = {"format": "json", "lat": f"{lat:.6f}", "lon": f"{lng:.6f}", "addressdetails": 1}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://nominatim.openstreetmap.org/reverse", params=params, headers=headers)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Nominatim reverse HTTP {resp.status_code}")
    data = resp.json() or {}
    addr = data.get("address") or {}
    locality = (
        addr.get("suburb")
        or addr.get("neighbourhood")
        or addr.get("city_district")
        or addr.get("town")
        or addr.get("city")
        or addr.get("village")
        or "Current Location"
    )
    city = addr.get("city") or addr.get("town") or addr.get("county")
    state = addr.get("state")
    label_parts = [p for p in (locality, city if city != locality else None, state) if p]
    return {
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "geo": to_geojson_point(lat, lng),
        "label": ", ".join(label_parts) if label_parts else (data.get("display_name") or f"{lat:.4f}, {lng:.4f}"),
        "locality": locality,
        "city": city,
        "state": state,
        "approximate": False,
        "provider": "nominatim",
    }


async def _geoapify_reverse(lat: float, lng: float, timeout_s: float) -> Dict[str, Any]:
    params = {"lat": f"{lat:.6f}", "lon": f"{lng:.6f}", "apiKey": GEOAPIFY_API_KEY}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.geoapify.com/v1/geocode/reverse", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Geoapify reverse HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No Geoapify reverse match")
    props = features[0].get("properties") or {}
    return {
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "geo": to_geojson_point(lat, lng),
        "label": props.get("formatted") or f"{lat:.4f}, {lng:.4f}",
        "locality": props.get("suburb") or props.get("city") or "Current Location",
        "city": props.get("city"),
        "state": props.get("state"),
        "approximate": False,
        "provider": "geoapify_geocoding",
    }


async def geocode_reverse(
    lat: float,
    lng: float,
    *,
    db: Optional[Session] = None,
    providers_override: Optional[Sequence[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Reverse-geocode GPS coords to a locality label via failover chain with 24h rounded-grid cache."""
    v_lat, v_lng = validate_coord(lat, lng)

    def _default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        async def _centroid_exec(_t: float) -> Dict[str, Any]:
            return _match_centroid_reverse(v_lat, v_lng, db=db)

        return [
            ProviderSpec(
                name="mapbox_geocoding",
                is_configured=lambda: bool(MAPBOX_ACCESS_TOKEN),
                execute=lambda t: _mapbox_reverse(v_lat, v_lng, t),
                source="live",
                timeout_seconds=3.5,
                max_retries=1,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="nominatim",
                is_configured=lambda: True,
                execute=lambda t: _nominatim_reverse(v_lat, v_lng, t),
                source="fallback_api",
                timeout_seconds=4.0,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=1,
                min_interval_seconds=1.0,
            ),
            ProviderSpec(
                name="geoapify_geocoding",
                is_configured=lambda: bool(GEOAPIFY_API_KEY),
                execute=lambda t: _geoapify_reverse(v_lat, v_lng, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="builtin_indian_centroids",
                is_configured=lambda: True,
                execute=_centroid_exec,
                source="fallback_api",
                timeout_seconds=1.0,
                max_retries=0,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    cache_key = None if providers_override is not None else grid_cache_key("geo:rev", v_lat, v_lng, precision=3)
    res = await with_fallback(
        providers,
        cache_key=cache_key,
        cache_ttl_seconds=GEOCODE_CACHE_TTL_SECONDS,
        fallback_on_not_found=True,
    )
    return {"result": res.value, "meta": res.meta}


# ---------------------------------------------------------------------------
# 4. External Nearby Pharmacy Discovery (Overpass -> Geoapify -> Mapbox)
# ---------------------------------------------------------------------------

def _build_external_store_dict(
    *,
    store_id: str,
    name: str,
    address: str,
    area: str,
    lat: float,
    lng: float,
    distance_km: float,
    phone: Optional[str],
    open_status: Optional[str],
    data_source: str,
    source_tag: str,
) -> Dict[str, Any]:
    return {
        "id": store_id,
        "name": name,
        "address": address,
        "area": area,
        "distance": distance_km,
        "distanceKm": distance_km,
        "distanceText": f"{distance_km} km away",
        "rating": None,
        "reviewsCount": None,
        "ratingSource": None,
        "verified": False,
        "verificationStatus": "unverified",
        "inventoryVerified": False,
        "stockVerified": False,
        "holdsEnabled": False,
        "openStatus": open_status,
        "phone": phone,
        "coordinates": {"x": 50.0, "y": 50.0},
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "geo": to_geojson_point(lat, lng),
        "dataSource": data_source,
        "source": source_tag,
        "isDemo": False,
        "lastUpdatedAt": None,
        "inventory": {},
    }


async def _overpass_nearby(lat: float, lng: float, radius_km: float, timeout_s: float) -> List[Dict[str, Any]]:
    headers = {"User-Agent": GEOCODE_USER_AGENT}
    radius_m = min(int(radius_km * 1000), 50000)
    overpass_query = f"""
    [out:json][timeout:5];
    (
      node["amenity"="pharmacy"](around:{radius_m},{lat},{lng});
      way["amenity"="pharmacy"](around:{radius_m},{lat},{lng});
    );
    out center 30;
    """
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            "https://overpass-api.de/api/interpreter",
            data={"data": overpass_query},
            headers=headers,
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Overpass HTTP {resp.status_code}")

    items: List[Dict[str, Any]] = []
    seen: set[str] = set()
    for elem in (resp.json() or {}).get("elements", []):
        p_lat = elem.get("lat") or (elem.get("center") or {}).get("lat")
        p_lng = elem.get("lon") or (elem.get("center") or {}).get("lon")
        if not is_valid_coord(p_lat, p_lng):
            continue
        dist = haversine_km(lat, lng, float(p_lat), float(p_lng))
        if dist > radius_km:
            continue
        osm_id = f"osm-{elem.get('type', 'node')}-{elem.get('id')}"
        if osm_id in seen:
            continue
        seen.add(osm_id)
        tags = elem.get("tags") or {}
        name = (tags.get("name") or tags.get("brand") or "").strip() or "Unnamed Pharmacy (OpenStreetMap)"
        addr_parts = [
            tags.get("addr:housenumber"),
            tags.get("addr:street"),
            tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
            tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:village"),
            tags.get("addr:postcode"),
        ]
        clean_addr = ", ".join(part.strip() for part in addr_parts if isinstance(part, str) and part.strip())
        area = (
            tags.get("addr:suburb")
            or tags.get("addr:neighbourhood")
            or tags.get("addr:city")
            or tags.get("addr:town")
            or tags.get("addr:village")
            or "Area unavailable"
        )
        items.append(
            _build_external_store_dict(
                store_id=osm_id,
                name=name,
                address=clean_addr or "Address unavailable (OpenStreetMap)",
                area=area,
                lat=float(p_lat),
                lng=float(p_lng),
                distance_km=dist,
                phone=(tags.get("phone") or tags.get("contact:phone") or "").strip() or None,
                open_status=(tags.get("opening_hours") or "").strip() or None,
                data_source="openstreetmap",
                source_tag="osm_unverified",
            )
        )
    if not items:
        raise ProviderHttpError(404, "No Overpass pharmacies in radius")
    return items


async def _geoapify_nearby(lat: float, lng: float, radius_km: float, timeout_s: float) -> List[Dict[str, Any]]:
    radius_m = min(int(radius_km * 1000), 50000)
    params = {
        "categories": "healthcare.pharmacy",
        "filter": f"circle:{lng:.6f},{lat:.6f},{radius_m}",
        "bias": f"proximity:{lng:.6f},{lat:.6f}",
        "limit": 25,
        "apiKey": GEOAPIFY_API_KEY,
    }
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.geoapify.com/v2/places", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Geoapify Places HTTP {resp.status_code}")

    items: List[Dict[str, Any]] = []
    for feat in (resp.json() or {}).get("features", []):
        coords = (feat.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2 or not is_valid_coord(coords[1], coords[0]):
            continue
        p_lng, p_lat = float(coords[0]), float(coords[1])
        dist = haversine_km(lat, lng, p_lat, p_lng)
        if dist > radius_km:
            continue
        props = feat.get("properties") or {}
        place_id = props.get("place_id") or f"{p_lat:.5f}-{p_lng:.5f}"
        items.append(
            _build_external_store_dict(
                store_id=f"geoapify-{place_id}",
                name=(props.get("name") or "").strip() or "Unnamed Pharmacy (Geoapify)",
                address=props.get("formatted") or "Address unavailable",
                area=props.get("suburb") or props.get("city") or "Area unavailable",
                lat=p_lat,
                lng=p_lng,
                distance_km=dist,
                phone=((props.get("contact") or {}).get("phone") or "").strip() or None,
                open_status=props.get("opening_hours"),
                data_source="geoapify",
                source_tag="osm_unverified",
            )
        )
    if not items:
        raise ProviderHttpError(404, "No Geoapify pharmacies in radius")
    return items


async def _mapbox_nearby(lat: float, lng: float, radius_km: float, timeout_s: float) -> List[Dict[str, Any]]:
    url = "https://api.mapbox.com/search/searchbox/v1/category/pharmacy"
    params = {
        "access_token": MAPBOX_ACCESS_TOKEN,
        "proximity": f"{lng:.6f},{lat:.6f}",
        "limit": 25,
    }
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Mapbox Search HTTP {resp.status_code}")

    items: List[Dict[str, Any]] = []
    for feat in (resp.json() or {}).get("features", []):
        coords = (feat.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2 or not is_valid_coord(coords[1], coords[0]):
            continue
        p_lng, p_lat = float(coords[0]), float(coords[1])
        dist = haversine_km(lat, lng, p_lat, p_lng)
        if dist > radius_km:
            continue
        props = feat.get("properties") or {}
        mb_id = props.get("mapbox_id") or f"{p_lat:.5f}-{p_lng:.5f}"
        items.append(
            _build_external_store_dict(
                store_id=f"mapbox-{mb_id}",
                name=(props.get("name") or "").strip() or "Unnamed Pharmacy (Mapbox)",
                address=props.get("full_address") or props.get("address") or "Address unavailable",
                area=props.get("place_formatted") or "Area unavailable",
                lat=p_lat,
                lng=p_lng,
                distance_km=dist,
                phone=None,
                open_status=None,
                data_source="mapbox",
                source_tag="osm_unverified",
            )
        )
    if not items:
        raise ProviderHttpError(404, "No Mapbox pharmacies in radius")
    return items


async def fetch_external_nearby_pharmacies(
    lat: float,
    lng: float,
    radius_km: float,
    *,
    providers_override: Optional[Sequence[ProviderSpec[List[Dict[str, Any]]]]] = None,
) -> Dict[str, Any]:
    """Discover real external pharmacies via Overpass -> Geoapify -> Mapbox with 20-min grid cache."""
    if not is_valid_coord(lat, lng):
        return {
            "stores": [],
            "meta": {
                "source": "live",
                "provider": "coord_guard",
                "fallbackUsed": False,
                "attemptedProviders": [],
                "cached": False,
                "latencyMs": 0,
                "timestamp": _utc_now_iso(),
            },
        }

    def _default_providers() -> List[ProviderSpec[List[Dict[str, Any]]]]:
        return [
            ProviderSpec(
                name="overpass_osm",
                is_configured=lambda: True,
                execute=lambda t: _overpass_nearby(lat, lng, radius_km, t),
                source="fallback_api",
                timeout_seconds=4.5,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=2,
            ),
            ProviderSpec(
                name="geoapify_places",
                is_configured=lambda: bool(GEOAPIFY_API_KEY),
                execute=lambda t: _geoapify_nearby(lat, lng, radius_km, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="mapbox_search",
                is_configured=lambda: bool(MAPBOX_ACCESS_TOKEN),
                execute=lambda t: _mapbox_nearby(lat, lng, radius_km, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    cache_key = None if providers_override is not None else grid_cache_key("geo:nearby", lat, lng, precision=2, extra=f"r{int(round(radius_km))}")
    try:
        res = await with_fallback(
            providers,
            cache_key=cache_key,
            cache_ttl_seconds=NEARBY_GRID_CACHE_TTL_SECONDS,
            fallback_on_not_found=True,
        )
        return {"stores": res.value, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "stores": [],
            "meta": {
                "source": "fallback_api",
                "provider": "none",
                "fallbackUsed": True,
                "attemptedProviders": exc.attempted_providers,
                "cached": False,
                "latencyMs": 0,
                "timestamp": _utc_now_iso(),
            },
        }


# ---------------------------------------------------------------------------
# 5. Multi-API Distance / ETA / Route Chain
# ---------------------------------------------------------------------------

async def _mapbox_route(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
    timeout_s: float,
) -> Dict[str, Any]:
    mb_profile = "driving" if mode == "driving" else ("cycling" if mode == "cycling" else "walking")
    url = f"https://api.mapbox.com/directions/v5/mapbox/{mb_profile}/{from_lng:.6f},{from_lat:.6f};{to_lng:.6f},{to_lat:.6f}"
    params = {"access_token": MAPBOX_ACCESS_TOKEN, "geometries": "geojson", "overview": "simplified"}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Mapbox Directions HTTP {resp.status_code}")
    routes = (resp.json() or {}).get("routes") or []
    if not routes:
        raise ProviderHttpError(404, "No Mapbox route found")
    r0 = routes[0]
    dist_km = round(float(r0["distance"]) / 1000.0, 2)
    dur_min = max(1, int(math.ceil(float(r0["duration"]) / 60.0)))
    return {
        "distanceKm": dist_km,
        "straightLineKm": haversine_km(from_lat, from_lng, to_lat, to_lng),
        "durationMinutes": dur_min,
        "mode": mode,
        "estimated": False,
        "geometry": r0.get("geometry"),
        "provider": "mapbox_directions",
    }


async def _ors_route(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
    timeout_s: float,
) -> Dict[str, Any]:
    ors_profile = "driving-car" if mode == "driving" else ("cycling-regular" if mode == "cycling" else "foot-walking")
    url = f"https://api.openrouteservice.org/v2/directions/{ors_profile}"
    params = {
        "api_key": OPENROUTESERVICE_API_KEY,
        "start": f"{from_lng:.6f},{from_lat:.6f}",
        "end": f"{to_lng:.6f},{to_lat:.6f}",
    }
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"OpenRouteService HTTP {resp.status_code}")
    features = (resp.json() or {}).get("features") or []
    if not features:
        raise ProviderHttpError(404, "No ORS route found")
    feat = features[0]
    summary = ((feat.get("properties") or {}).get("summary")) or {}
    dist_km = round(float(summary["distance"]) / 1000.0, 2)
    dur_min = max(1, int(math.ceil(float(summary["duration"]) / 60.0)))
    return {
        "distanceKm": dist_km,
        "straightLineKm": haversine_km(from_lat, from_lng, to_lat, to_lng),
        "durationMinutes": dur_min,
        "mode": mode,
        "estimated": False,
        "geometry": feat.get("geometry"),
        "provider": "openrouteservice",
    }


async def _osrm_route(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
    timeout_s: float,
) -> Dict[str, Any]:
    osrm_profile = "driving" if mode == "driving" else ("bike" if mode == "cycling" else "foot")
    url = f"{OSRM_BASE_URL}/route/v1/{osrm_profile}/{from_lng:.6f},{from_lat:.6f};{to_lng:.6f},{to_lat:.6f}"
    params = {"overview": "simplified", "geometries": "geojson"}
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(url, params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"OSRM HTTP {resp.status_code}")
    routes = (resp.json() or {}).get("routes") or []
    if not routes:
        raise ProviderHttpError(404, "No OSRM route found")
    r0 = routes[0]
    dist_km = round(float(r0["distance"]) / 1000.0, 2)
    dur_min = max(1, int(math.ceil(float(r0["duration"]) / 60.0)))
    return {
        "distanceKm": dist_km,
        "straightLineKm": haversine_km(from_lat, from_lng, to_lat, to_lng),
        "durationMinutes": dur_min,
        "mode": mode,
        "estimated": False,
        "geometry": r0.get("geometry"),
        "provider": "osrm",
    }


async def compute_route_with_fallback(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    *,
    mode: str = "driving",
    enable_external: Optional[bool] = None,
    providers_override: Optional[Sequence[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Compute distance/ETA/route via Mapbox Directions -> ORS / OSRM -> Haversine estimate."""
    f_lat, f_lng = validate_coord(from_lat, from_lng)
    t_lat, t_lng = validate_coord(to_lat, to_lng)
    clean_mode = mode if mode in _URBAN_SPEED_KMH else "driving"
    use_ext = ENABLE_EXTERNAL_ROUTING if enable_external is None else enable_external

    def _default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        async def _haversine_exec(_t: float) -> Dict[str, Any]:
            return haversine_route_estimate(f_lat, f_lng, t_lat, t_lng, mode=clean_mode)

        return [
            ProviderSpec(
                name="mapbox_directions",
                is_configured=lambda: bool(use_ext and MAPBOX_ACCESS_TOKEN),
                execute=lambda t: _mapbox_route(f_lat, f_lng, t_lat, t_lng, clean_mode, t),
                source="live",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="openrouteservice",
                is_configured=lambda: bool(use_ext and OPENROUTESERVICE_API_KEY),
                execute=lambda t: _ors_route(f_lat, f_lng, t_lat, t_lng, clean_mode, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="osrm",
                is_configured=lambda: bool(use_ext),
                execute=lambda t: _osrm_route(f_lat, f_lng, t_lat, t_lng, clean_mode, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=2,
            ),
            ProviderSpec(
                name="haversine_estimate",
                is_configured=lambda: True,
                execute=_haversine_exec,
                source="fallback_api",
                timeout_seconds=1.0,
                max_retries=0,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    cache_key = None if providers_override is not None else (
        f"geo:route:{clean_mode}:{f_lat:.3f},{f_lng:.3f}:{t_lat:.3f},{t_lng:.3f}"
    )
    res = await with_fallback(
        providers,
        cache_key=cache_key,
        cache_ttl_seconds=ROUTE_CACHE_TTL_SECONDS,
        fallback_on_not_found=True,
    )
    return {"route": res.value, "meta": res.meta}
