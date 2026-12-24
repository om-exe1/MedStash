"""Geospatial endpoints: forward/reverse geocoding, distance/ETA routing, and safe map config."""

from __future__ import annotations

import math
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..config import (
    ENABLE_EXTERNAL_ROUTING,
    MAPBOX_ACCESS_TOKEN,
    MAPBOX_PUBLIC_TOKEN,
    MAPBOX_STYLE_URL,
)
from ..database import get_db
from ..services.envelope import build_meta, send_success
from ..services.geospatial import (
    compute_route_with_fallback,
    geocode_forward,
    geocode_reverse,
    is_valid_coord,
)

geo_router = APIRouter(prefix="/api/geo", tags=["Geospatial"])
map_router = APIRouter(prefix="/api/map", tags=["Map Config"])


@geo_router.get("/geocode")
async def forward_geocode(
    q: str = Query(..., min_length=1, max_length=160, description="Locality, neighborhood, or address"),
    db: Session = Depends(get_db),
):
    """Forward-geocode locality/address via multi-API failover chain (cached 24h)."""
    try:
        res = await geocode_forward(q, db=db)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))

    if not res.get("result"):
        return send_success(None, res.get("meta"), status_code=200)
    return send_success(res["result"], res["meta"], status_code=200)


@geo_router.get("/reverse")
async def reverse_geocode(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    db: Session = Depends(get_db),
):
    """Reverse-geocode GPS coordinates to a locality label via multi-API failover chain (cached 24h)."""
    if not (math.isfinite(lat) and math.isfinite(lng)) or not is_valid_coord(lat, lng):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid coordinates: expected finite lat in [-90,90], lng in [-180,180], not (0,0).",
        )
    res = await geocode_reverse(lat, lng, db=db)
    return send_success(res["result"], res["meta"], status_code=200)


@geo_router.get("/route")
async def route_eta(
    fromLat: float = Query(..., ge=-90, le=90),
    fromLng: float = Query(..., ge=-180, le=180),
    toLat: float = Query(..., ge=-90, le=90),
    toLng: float = Query(..., ge=-180, le=180),
    mode: Literal["driving", "cycling", "walking"] = Query("driving"),
):
    """Compute distance, ETA, and geometry via Mapbox -> ORS / OSRM -> Haversine estimate."""
    if not (
        math.isfinite(fromLat)
        and math.isfinite(fromLng)
        and math.isfinite(toLat)
        and math.isfinite(toLng)
        and is_valid_coord(fromLat, fromLng)
        and is_valid_coord(toLat, toLng)
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid origin or destination coordinates.",
        )

    res = await compute_route_with_fallback(fromLat, fromLng, toLat, toLng, mode=mode)
    return send_success(res["route"], res["meta"], status_code=200)


@map_router.get("/config")
def get_map_config():
    """Return safe public map rendering config (NEVER exposes secret server-only keys)."""
    safe_public_token = None
    if MAPBOX_PUBLIC_TOKEN and MAPBOX_PUBLIC_TOKEN.startswith("pk."):
        safe_public_token = MAPBOX_PUBLIC_TOKEN
    elif MAPBOX_ACCESS_TOKEN and MAPBOX_ACCESS_TOKEN.startswith("pk."):
        safe_public_token = MAPBOX_ACCESS_TOKEN

    mapbox_enabled = bool(safe_public_token)
    meta = build_meta(source="live", provider="medstash_api")
    return send_success(
        {
            "provider": "mapbox" if mapbox_enabled else "osm_leaflet",
            "mapboxConfigured": mapbox_enabled,
            "mapboxPublicToken": safe_public_token,
            "mapboxStyleUrl": MAPBOX_STYLE_URL if mapbox_enabled else None,
            "fallbackTileUrl": "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
            "fallbackAttribution": "© OpenStreetMap contributors",
            "externalRoutingEnabled": ENABLE_EXTERNAL_ROUTING,
            "defaultCenter": {"lat": 28.6139, "lng": 77.2090},
            "defaultCenterGeoJson": {"type": "Point", "coordinates": [77.2090, 28.6139]},
        },
        meta,
        status_code=200,
    )
