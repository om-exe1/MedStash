import math
import re
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from ..config import ALLOW_DEMO_SEED_FALLBACK, MIN_NEARBY_THRESHOLD, SEED_DEMO_DATA
from ..database import get_db
from ..models import InventoryAuditLog, Medicine, Pharmacy, PharmacyStock, User, WalkInSale
from ..schemas import (
    ComparisonSort,
    Coordinates,
    InventoryAuditLogSchema,
    PharmacyComparisonItemSchema,
    PharmacyComparisonResponseSchema,
    PharmacyFreshnessItemSchema,
    PharmacyFreshnessReportSchema,
    PharmacySchema,
    PharmacyStockSchema,
    StockUpdateSchema,
    WalkInSaleCreate,
    WalkInSaleSchema,
)
from ..security import require_pharmacy_owner
from .alerts import dispatch_stock_availability_alerts
from ..services.demo_inventory import build_demo_stock_schema
from ..services.envelope import attach_meta_headers, build_meta, send_success, wants_envelope
from ..services.freshness import (
    compute_stock_freshness,
    format_update_source_label,
    record_inventory_change,
)
from ..services.geospatial import (
    fetch_external_nearby_pharmacies,
    geocode_forward,
    haversine_km,
    is_valid_coord,
    to_geojson_point,
)
from ..services.pharmacy_helpers import lookup_barcode_with_fallback, upload_image_with_fallback
from ..services.holds import hold_event_bus, reconcile_expired_holds

router = APIRouter(prefix="/api/pharmacies", tags=["Pharmacies"])


def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    return haversine_km(lat1, lon1, lat2, lon2)


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").strip().lower()).strip("-")


def _derive_stock_status(quantity: Optional[int], requested_status: Optional[str]) -> str:
    if quantity is None:
        return "Unknown"
    if quantity == 0:
        return "Out of stock"
    if requested_status in ("Available", "Low stock", "Out of stock"):
        if requested_status == "Out of stock" and quantity > 0:
            return "Low stock" if quantity < 5 else "Available"
        return requested_status
    return "Low stock" if quantity < 5 else "Available"


def _build_pharmacy_schema(
    pharmacy: Pharmacy,
    user_lat: Optional[float] = None,
    user_lng: Optional[float] = None,
) -> PharmacySchema:
    inventory_dict: Dict[str, PharmacyStockSchema] = {}
    has_verified_inventory = False
    for stock in pharmacy.stock_items:
        if stock.inventory_verified:
            has_verified_inventory = True
        freshness = compute_stock_freshness(stock, is_demo_pharmacy=bool(pharmacy.is_demo))
        inventory_dict[stock.medicine_id] = PharmacyStockSchema(
            status=stock.status,
            quantity=stock.quantity,
            price=stock.price,
            lastUpdated=stock.last_updated or "Unknown",
            lastUpdatedAt=stock.last_updated_at.isoformat() if stock.last_updated_at else None,
            inventoryVerified=bool(stock.inventory_verified),
            inventoryVerificationStatus=stock.inventory_verification_status or "unverified",
            dataSource=stock.data_source or pharmacy.data_source or "pharmacy_portal",
            updateSource=freshness["updateSource"],
            updateSourceLabel=freshness["updateSourceLabel"],
            freshnessTier=freshness["freshnessTier"],
            freshnessLabel=freshness["freshnessLabel"],
            ageMinutes=freshness["ageMinutes"],
            isLive=freshness["isLive"],
            isDemo=bool(stock.is_demo or pharmacy.is_demo),
            version=int(stock.version or 1),
        )

    dist = pharmacy.distance
    dist_text = pharmacy.distance_text

    if (
        user_lat is not None
        and user_lng is not None
        and is_valid_coord(user_lat, user_lng, allow_null_island=True)
        and is_valid_coord(pharmacy.lat, pharmacy.lng)
    ):
        dist = haversine(user_lat, user_lng, pharmacy.lat, pharmacy.lng)
        dist_text = f"{dist} km away"

    is_demo = bool(pharmacy.is_demo)
    return PharmacySchema(
        id=pharmacy.id,
        name=pharmacy.name,
        address=pharmacy.address,
        area=pharmacy.area,
        distance=dist,
        distanceKm=dist,
        distanceText=dist_text,
        rating=pharmacy.rating,
        reviewsCount=pharmacy.reviews_count,
        ratingSource=pharmacy.rating_source,
        verified=bool(pharmacy.verified and pharmacy.verification_status == "verified"),
        verificationStatus=pharmacy.verification_status or ("demo" if is_demo else "unverified"),
        inventoryVerified=has_verified_inventory,
        stockVerified=has_verified_inventory,
        holdsEnabled=True,
        openStatus=pharmacy.open_status,
        phone=pharmacy.phone,
        coordinates=Coordinates(x=pharmacy.coord_x, y=pharmacy.coord_y),
        lat=pharmacy.lat,
        lng=pharmacy.lng,
        geo=to_geojson_point(pharmacy.lat, pharmacy.lng),
        dataSource=pharmacy.data_source or ("demo_seed" if is_demo else "pharmacy_portal"),
        source="demo_seed" if is_demo else "live",
        isDemo=is_demo,
        lastUpdatedAt=pharmacy.last_updated_at.isoformat() if pharmacy.last_updated_at else None,
        inventory=inventory_dict,
    )


async def _fetch_osm_pharmacies(lat: float, lng: float, radius_km: float) -> List[PharmacySchema]:
    """Query external pharmacies (Overpass -> Geoapify -> Mapbox) read-only with 20-min grid cache.

    Never fabricates inventory or enables counter holds on external unverified stores.
    """
    if not is_valid_coord(lat, lng):
        return []
    res = await fetch_external_nearby_pharmacies(lat, lng, radius_km)
    schemas: List[PharmacySchema] = []
    for raw in res.get("stores", []):
        schemas.append(
            PharmacySchema(
                id=raw["id"],
                name=raw["name"],
                address=raw["address"],
                area=raw["area"],
                distance=raw.get("distance"),
                distanceKm=raw.get("distanceKm"),
                distanceText=raw.get("distanceText"),
                rating=None,
                reviewsCount=None,
                ratingSource=None,
                verified=False,
                verificationStatus="unverified",
                inventoryVerified=False,
                stockVerified=False,
                holdsEnabled=False,
                openStatus=raw.get("openStatus"),
                phone=raw.get("phone"),
                coordinates=Coordinates(x=50.0, y=50.0),
                lat=raw.get("lat"),
                lng=raw.get("lng"),
                geo=raw.get("geo") or to_geojson_point(raw.get("lat"), raw.get("lng")),
                dataSource=raw.get("dataSource", "openstreetmap"),
                source="osm_unverified",
                isDemo=False,
                lastUpdatedAt=None,
                inventory={},
            )
        )
    return schemas


def _get_featured_demo_medicines(db: Session) -> List[Medicine]:
    return (
        db.query(Medicine)
        .filter(Medicine.source == "dataset_import")
        .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.verified.desc(), Medicine.name.asc())
        .limit(60)
        .all()
    )


@router.get("", response_model=List[PharmacySchema])
def get_pharmacies(
    lat: Optional[float] = Query(None, ge=-90, le=90, description="Optional user latitude for distance sorting"),
    lng: Optional[float] = Query(None, ge=-180, le=180, description="Optional user longitude for distance sorting"),
    medicine_id: Optional[str] = Query(None, description="Optional medicine ID to ensure demo catalog stock is included"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies (defaults to server demo setting)"),
    db: Session = Depends(get_db),
):
    """Return registered (and optional demo) pharmacies with eager-loaded inventory."""
    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    query = db.query(Pharmacy).options(joinedload(Pharmacy.stock_items))
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    target_medicine: Optional[Medicine] = None
    demo_featured_meds: List[Medicine] = []
    if show_demo:
        # Include deterministic demo stock for the featured dataset_import medicines
        # shown in the default 120-item catalog list so cards across Home/Search/Map
        # show availability without inserting 60,000+ rows into PostgreSQL.
        demo_featured_meds = _get_featured_demo_medicines(db)
        if medicine_id:
            target_medicine = db.query(Medicine).filter(Medicine.id == medicine_id).first()

    results = []
    for p in query.all():
        schema = _build_pharmacy_schema(p, lat, lng)
        if p.is_demo and show_demo:
            for med in demo_featured_meds:
                if med.id not in schema.inventory:
                    schema.inventory[med.id] = build_demo_stock_schema(p.id, med)
            if target_medicine and target_medicine.id not in schema.inventory:
                # Only synthesize on-demand stock for dataset_import (or when explicitly requested);
                # starter_seed rows are seeded directly in DB by seed_database().
                if target_medicine.source == "dataset_import":
                    schema.inventory[target_medicine.id] = build_demo_stock_schema(p.id, target_medicine)
        results.append(schema)
    if lat is not None and lng is not None:
        results.sort(key=lambda x: x.distance if x.distance is not None else float("inf"))
    return results


@router.get("/nearby", response_model=List[PharmacySchema])
async def get_nearby_pharmacies(
    request: Request,
    response: Response,
    lat: float = Query(..., ge=-90, le=90, description="User latitude"),
    lng: float = Query(..., ge=-180, le=180, description="User longitude"),
    radius: float = Query(5.0, gt=0, le=100, description="Search radius in km (legacy alias)"),
    radiusKm: Optional[float] = Query(None, gt=0, le=100, description="Search radius in km"),
    open24x7: bool = Query(False, description="Filter to 24x7 open pharmacies"),
    verified: bool = Query(False, description="Filter to verified partner pharmacies only"),
    medicine: Optional[str] = Query(None, description="Optional medicine ID/name filter (DB partner stores only)"),
    include_osm: bool = Query(True, description="Include read-only Overpass/Geoapify/Mapbox pharmacy POIs"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies"),
    db: Session = Depends(get_db),
):
    """Multi-tier nearby discovery: DB partner stores -> Overpass/Geoapify/Mapbox -> explicit demo fallback."""
    if not (math.isfinite(lat) and math.isfinite(lng)):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Coordinates must be finite numbers.")
    if not is_valid_coord(lat, lng):
        empty_meta = build_meta(source="live", provider="coord_guard", attempted_providers=[])
        attach_meta_headers(response, empty_meta)
        return send_success([], empty_meta) if wants_envelope(request) else []

    eff_radius = radiusKm if radiusKm is not None else radius
    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    med_filter = (medicine or "").strip().lower()

    query = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items))
        .filter(Pharmacy.lat.isnot(None), Pharmacy.lng.isnot(None))
    )
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    all_db_pharmacies = query.all()
    results: List[PharmacySchema] = []
    db_coords: List[tuple[float, float]] = []
    real_in_radius = 0

    for p in all_db_pharmacies:
        if not is_valid_coord(p.lat, p.lng):
            continue
        dist = haversine(lat, lng, p.lat, p.lng)
        if dist > eff_radius:
            continue
        schema = _build_pharmacy_schema(p, lat, lng)
        if verified and (not schema.verified or schema.isDemo):
            continue
        if open24x7 and (not schema.openStatus or "24" not in schema.openStatus):
            continue
        if med_filter:
            has_med = any(
                (mid.lower() == med_filter or med_filter in mid.lower())
                and st.status not in ("Out of stock", "Unknown")
                and (st.quantity or 0) > 0
                for mid, st in schema.inventory.items()
            )
            if not has_med:
                continue
        results.append(schema)
        db_coords.append((p.lat, p.lng))
        if not schema.isDemo:
            real_in_radius += 1

    fallback_used = False
    resolved_source = "live" if real_in_radius > 0 else ("demo_seed" if results else "fallback_api")
    resolved_provider = "medstash_db" if results else "none"
    attempted: List[Dict[str, Any]] = [{"name": "medstash_db", "status": "ok"}]

    # Source 2: External discovery only when DB stores in radius fall below threshold (and no medicine/verified-only filter)
    if include_osm and not verified and not med_filter and len(results) < MIN_NEARBY_THRESHOLD:
        osm_stores = await _fetch_osm_pharmacies(lat, lng, eff_radius)
        attempted.append({"name": "external_osm_chain", "status": "ok" if osm_stores else "error"})
        for osm in osm_stores:
            if open24x7 and (not osm.openStatus or "24" not in osm.openStatus):
                continue
            # Ensure unverified external records NEVER enable holds or claim verified stock
            osm.source = "osm_unverified"
            osm.holdsEnabled = False
            osm.stockVerified = False
            osm.verified = False
            if osm.lat is not None and osm.lng is not None:
                duplicate = any(
                    haversine(osm.lat, osm.lng, d_lat, d_lng) < 0.03
                    for d_lat, d_lng in db_coords
                )
                if not duplicate:
                    osm.distanceKm = osm.distance
                    results.append(osm)
                    if not results or resolved_provider == "none":
                        resolved_provider = osm.dataSource or "openstreetmap"
        if osm_stores and real_in_radius == 0:
            fallback_used = True
            resolved_source = "fallback_api"
            resolved_provider = osm_stores[0].dataSource or "openstreetmap"

    # Source 4: Explicit dev/demo fallback ONLY when zero real & external stores found, reporting honest distanceKm
    if not results and ALLOW_DEMO_SEED_FALLBACK and include_demo is not False and not verified:
        demo_stores = [p for p in all_db_pharmacies if p.is_demo and is_valid_coord(p.lat, p.lng)]
        for dp in demo_stores:
            schema = _build_pharmacy_schema(dp, lat, lng)
            schema.source = "demo_seed"
            if open24x7 and (not schema.openStatus or "24" not in schema.openStatus):
                continue
            if med_filter:
                has_med = any(
                    (mid.lower() == med_filter or med_filter in mid.lower())
                    and st.status not in ("Out of stock", "Unknown")
                    and (st.quantity or 0) > 0
                    for mid, st in schema.inventory.items()
                )
                if not has_med:
                    continue
            results.append(schema)
        if results:
            fallback_used = True
            resolved_source = "demo_seed"
            resolved_provider = "demo_seed_fallback"
            attempted.append({"name": "demo_seed_fallback", "status": "ok"})

    results.sort(key=lambda x: x.distance if x.distance is not None else float("inf"))
    meta = build_meta(
        source=resolved_source,
        provider=resolved_provider,
        fallback_used=fallback_used,
        attempted_providers=attempted,
    )
    attach_meta_headers(response, meta)
    if wants_envelope(request):
        return send_success([r.model_dump() for r in results], meta)
    return results


@router.get("/compare", response_model=PharmacyComparisonResponseSchema)
def compare_pharmacies_for_medicine(
    medicine_id: str = Query(..., min_length=1, description="Medicine ID to compare across pharmacies"),
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    max_distance: Optional[float] = Query(None, gt=0, le=200),
    sort_by: ComparisonSort = Query("smart"),
    in_stock_only: bool = Query(False),
    verified_only: bool = Query(False),
    include_demo: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
):
    """Compare pharmacies for a specific medicine by price, distance, stock freshness, and availability."""
    medicine = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not medicine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    query = db.query(Pharmacy).options(joinedload(Pharmacy.stock_items))
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    now = datetime.now(timezone.utc)
    tier_rank = {"fresh": 0, "recent": 1, "aging": 2, "stale": 3, "demo": 4, "unknown": 5}
    raw_items: List[PharmacyComparisonItemSchema] = []

    for pharm in query.all():
        dist = pharm.distance
        dist_text = pharm.distance_text or pharm.area
        if lat is not None and lng is not None and pharm.lat is not None and pharm.lng is not None:
            dist = haversine(lat, lng, pharm.lat, pharm.lng)
            dist_text = f"{dist} km away"

        if max_distance is not None and dist is not None and dist > max_distance:
            continue

        stock_row = next((s for s in pharm.stock_items if s.medicine_id == medicine_id), None)
        if verified_only and (not stock_row or not stock_row.inventory_verified or pharm.is_demo):
            continue

        stock_schema: Optional[PharmacyStockSchema] = None
        freshness_tier = "unknown"
        freshness_label = "No stock update"
        age_minutes: Optional[int] = None
        is_live = False
        source_label = "No inventory feed"
        avail_status = "Unknown"
        price: Optional[float] = None
        qty: Optional[int] = None
        can_reserve = False

        if stock_row:
            freshness = compute_stock_freshness(stock_row, is_demo_pharmacy=bool(pharm.is_demo), now=now)
            freshness_tier = freshness["freshnessTier"]
            freshness_label = freshness["freshnessLabel"]
            age_minutes = freshness["ageMinutes"]
            is_live = freshness["isLive"]
            source_label = freshness["updateSourceLabel"]
            avail_status = stock_row.status
            price = stock_row.price
            qty = stock_row.quantity
            can_reserve = bool(
                avail_status not in ("Out of stock", "Unknown")
                and qty is not None
                and qty > 0
                and price is not None
            )
            stock_schema = PharmacyStockSchema(
                status=stock_row.status,
                quantity=qty,
                price=price,
                lastUpdated=stock_row.last_updated or "Unknown",
                lastUpdatedAt=stock_row.last_updated_at.isoformat() if stock_row.last_updated_at else None,
                inventoryVerified=bool(stock_row.inventory_verified),
                inventoryVerificationStatus=stock_row.inventory_verification_status or "unverified",
                dataSource=stock_row.data_source or pharm.data_source or "pharmacy_portal",
                updateSource=freshness["updateSource"],
                updateSourceLabel=source_label,
                freshnessTier=freshness_tier,
                freshnessLabel=freshness_label,
                ageMinutes=age_minutes,
                isLive=is_live,
                isDemo=bool(stock_row.is_demo or pharm.is_demo),
            )
        elif pharm.is_demo and SEED_DEMO_DATA and not verified_only:
            stock_schema = build_demo_stock_schema(pharm.id, medicine)
            freshness_tier = "demo"
            freshness_label = stock_schema.freshnessLabel
            age_minutes = None
            is_live = False
            source_label = stock_schema.updateSourceLabel
            avail_status = stock_schema.status
            price = stock_schema.price
            qty = stock_schema.quantity
            can_reserve = True

        if in_stock_only and not can_reserve:
            continue

        # Smart preference score (higher is better): balances reservable stock, freshness, verification, price & distance
        score = 0.0
        if can_reserve:
            score += 50.0
        elif avail_status == "Low stock":
            score += 20.0
        if stock_row and stock_row.inventory_verified and not pharm.is_demo:
            score += 18.0
        score += max(0.0, 15.0 - (tier_rank.get(freshness_tier, 5) * 3.0))
        if price is not None:
            score += max(0.0, 12.0 - min(price, 1200.0) / 100.0)
        if dist is not None:
            score += max(0.0, 10.0 - min(dist, 50.0) / 5.0)

        raw_items.append(
            PharmacyComparisonItemSchema(
                pharmacyId=pharm.id,
                pharmacyName=pharm.name,
                area=pharm.area,
                address=pharm.address,
                verified=bool(pharm.verified and pharm.verification_status == "verified"),
                verificationStatus=pharm.verification_status or ("demo" if pharm.is_demo else "unverified"),
                isDemo=bool(pharm.is_demo),
                dataSource=pharm.data_source or "pharmacy_portal",
                distance=dist,
                distanceText=dist_text,
                openStatus=pharm.open_status,
                phone=pharm.phone,
                stock=stock_schema,
                price=price,
                quantity=qty,
                availabilityStatus=avail_status,
                canReserve=can_reserve,
                freshnessTier=freshness_tier,
                freshnessLabel=freshness_label,
                ageMinutes=age_minutes,
                isLive=is_live,
                updateSourceLabel=source_label,
                comparisonScore=round(score, 2),
                highlights=[],
            )
        )

    reservable_prices = [x.price for x in raw_items if x.canReserve and x.price is not None]
    known_distances = [x.distance for x in raw_items if x.distance is not None]
    lowest_price = min(reservable_prices) if reservable_prices else None
    closest_distance = min(known_distances) if known_distances else None

    for item in raw_items:
        if item.canReserve and lowest_price is not None and item.price == lowest_price:
            item.highlights.append("Lowest Price")
        if closest_distance is not None and item.distance == closest_distance:
            item.highlights.append("Nearest")
        if item.isLive:
            item.highlights.append("Live Verified")
        elif item.verified:
            item.highlights.append("Verified Store")

    if sort_by == "price":
        raw_items.sort(
            key=lambda x: (
                0 if x.canReserve else 1,
                x.price if x.price is not None else float("inf"),
                x.distance if x.distance is not None else float("inf"),
            )
        )
    elif sort_by == "distance":
        raw_items.sort(
            key=lambda x: (
                x.distance if x.distance is not None else float("inf"),
                0 if x.canReserve else 1,
                x.price if x.price is not None else float("inf"),
            )
        )
    elif sort_by == "freshness":
        raw_items.sort(
            key=lambda x: (
                tier_rank.get(x.freshnessTier, 5),
                x.ageMinutes if x.ageMinutes is not None else float("inf"),
                0 if x.canReserve else 1,
            )
        )
    elif sort_by == "availability":
        raw_items.sort(
            key=lambda x: (
                0 if x.canReserve else 1,
                -(x.quantity if x.quantity is not None else -1),
                x.price if x.price is not None else float("inf"),
            )
        )
    else:
        raw_items.sort(key=lambda x: (-x.comparisonScore, x.price if x.price is not None else float("inf")))

    return PharmacyComparisonResponseSchema(
        medicineId=medicine.id,
        medicineName=medicine.name,
        medicineGeneric=medicine.generic,
        medicineStrength=medicine.strength,
        sortBy=sort_by,
        totalCompared=len(raw_items),
        inStockCount=sum(1 for x in raw_items if x.canReserve),
        lowestPrice=lowest_price,
        closestDistance=closest_distance,
        items=raw_items,
    )


@router.get("/search-area", response_model=List[PharmacySchema])
async def search_area_pharmacies(
    request: Request,
    response: Response,
    q: str = Query(..., min_length=1, description="Locality, address, or city to search"),
    radius: float = Query(10.0, gt=0, le=100, description="Radius in km"),
    include_osm: bool = Query(True, description="Include genuine read-only OpenStreetMap pharmacy locations"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies"),
    db: Session = Depends(get_db),
):
    """Read-only search for pharmacies matching area text or multi-API geocoded coordinates."""
    clean_q = q.strip()
    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    query = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items))
        .filter(
            (Pharmacy.name.ilike(f"%{clean_q}%"))
            | (Pharmacy.address.ilike(f"%{clean_q}%"))
            | (Pharmacy.area.ilike(f"%{clean_q}%"))
        )
    )
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    matched = query.all()
    if matched:
        return [_build_pharmacy_schema(p) for p in matched]

    geo = await geocode_forward(clean_q, db=db)
    hit = geo.get("result")
    if hit and is_valid_coord(hit.get("lat"), hit.get("lng")):
        return await get_nearby_pharmacies(
            request=request,
            response=response,
            lat=float(hit["lat"]),
            lng=float(hit["lng"]),
            radius=radius,
            radiusKm=radius,
            open24x7=False,
            verified=False,
            medicine=None,
            include_osm=include_osm,
            include_demo=include_demo,
            db=db,
        )

    return []


@router.get("/barcode/{barcode}")
async def lookup_pharmacy_barcode(
    barcode: str,
    _current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Optional barcode lookup helper: local DB barcode index -> OpenFDA NDC -> manual prompt."""
    try:
        res = await lookup_barcode_with_fallback(barcode, db=db)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))
    return send_success(res["result"], res["meta"], status_code=200)


@router.post("/media/upload")
async def upload_store_media(
    file: UploadFile = File(...),
    _current_user: User = Depends(require_pharmacy_owner),
):
    """Optional cloud image upload (Cloudinary -> S3/R2). Never writes to ephemeral local disk."""
    content = await file.read()
    try:
        res = await upload_image_with_fallback(
            content,
            filename=file.filename or "upload.png",
            content_type=file.content_type or "application/octet-stream",
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))
    if not res["uploaded"]:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=res["message"])
    return send_success(res["asset"], res["meta"], status_code=201)


@router.get("/{pharmacy_id}/audit-history", response_model=List[InventoryAuditLogSchema])
def get_inventory_audit_history(
    request: Request,
    pharmacy_id: str,
    medicine_id: Optional[str] = Query(None, description="Optional filter by medicine ID"),
    update_source: Optional[str] = Query(None, description="Optional filter by update source"),
    action: Optional[str] = Query(None, description="Optional filter by canonical action code"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Return immutable paginated inventory audit logs strictly for the authenticated owner's pharmacy."""
    if current_user.pharmacy_id != pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to inspect audit logs for another pharmacy",
        )

    query = db.query(InventoryAuditLog).filter(InventoryAuditLog.pharmacy_id == pharmacy_id)
    if medicine_id and medicine_id.strip():
        query = query.filter(InventoryAuditLog.medicine_id == medicine_id.strip())
    if update_source and update_source.strip():
        query = query.filter(InventoryAuditLog.update_source == update_source.strip())
    if action and action.strip():
        query = query.filter(InventoryAuditLog.action == action.strip().upper())

    offset = (page - 1) * limit
    logs = (
        query.order_by(InventoryAuditLog.created_at.desc(), InventoryAuditLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    med_lookup = {m.id: m.name for m in db.query(Medicine.id, Medicine.name).all()}

    items = [
        InventoryAuditLogSchema(
            id=log.id,
            pharmacyId=log.pharmacy_id,
            medicineId=log.medicine_id,
            medicineName=med_lookup.get(log.medicine_id, log.medicine_id),
            changedByUserId=log.changed_by_user_id,
            changedByName=log.changed_by_name,
            changedByRole=log.changed_by_role,
            updateSource=log.update_source,
            updateSourceLabel=format_update_source_label(log.update_source),
            action=log.action,
            requestId=log.request_id,
            oldStatus=log.old_status,
            newStatus=log.new_status,
            oldQuantity=log.old_quantity,
            newQuantity=log.new_quantity,
            oldPrice=log.old_price,
            newPrice=log.new_price,
            note=log.note,
            createdAt=log.created_at.isoformat() if log.created_at else "",
        )
        for log in logs
    ]
    if wants_envelope(request):
        return send_success(
            {"items": [i.model_dump() for i in items], "page": page, "limit": limit},
            build_meta(source="live", provider="medstash_db"),
        )
    return items


@router.get("/{pharmacy_id}/walk-in-sales", response_model=List[WalkInSaleSchema])
def list_walk_in_sales(
    pharmacy_id: str,
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """List walk-in sale receipts strictly for the authenticated owner's pharmacy."""
    if current_user.pharmacy_id != pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to inspect walk-in sales for another pharmacy",
        )
    rows = (
        db.query(WalkInSale)
        .filter(WalkInSale.pharmacy_id == pharmacy_id)
        .order_by(WalkInSale.created_at.desc(), WalkInSale.id.desc())
        .limit(limit)
        .all()
    )
    return [
        WalkInSaleSchema(
            id=r.id,
            receiptCode=r.receipt_code,
            pharmacyId=r.pharmacy_id,
            medicineId=r.medicine_id,
            medicineName=r.medicine_name,
            quantity=r.quantity,
            unitPrice=r.unit_price,
            totalPrice=r.total_price,
            paymentMethod=r.payment_method,
            customerName=r.customer_name,
            note=r.note,
            recordedByUserId=r.recorded_by_user_id,
            idempotentReplay=False,
            createdAt=r.created_at.isoformat() if r.created_at else "",
        )
        for r in rows
    ]


@router.post("/{pharmacy_id}/walk-in-sales", response_model=WalkInSaleSchema, status_code=status.HTTP_201_CREATED)
def record_walk_in_sale(
    request: Request,
    pharmacy_id: str,
    sale_data: WalkInSaleCreate,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Atomically record a walk-in sale with required Idempotency-Key deduplication."""
    if current_user.pharmacy_id != pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to record walk-in sales for another pharmacy",
        )

    clean_idem = (idempotency_key or "").strip()
    if not clean_idem:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Idempotency-Key header is required for walk-in sales to prevent duplicate stock deductions.",
        )

    scoped_idem = f"{pharmacy_id}:{clean_idem}"
    existing = db.query(WalkInSale).filter(WalkInSale.idempotency_key == scoped_idem).first()
    if existing:
        return WalkInSaleSchema(
            id=existing.id,
            receiptCode=existing.receipt_code,
            pharmacyId=existing.pharmacy_id,
            medicineId=existing.medicine_id,
            medicineName=existing.medicine_name,
            quantity=existing.quantity,
            unitPrice=existing.unit_price,
            totalPrice=existing.total_price,
            paymentMethod=existing.payment_method,
            customerName=existing.customer_name,
            note=existing.note,
            recordedByUserId=existing.recorded_by_user_id,
            idempotentReplay=True,
            createdAt=existing.created_at.isoformat() if existing.created_at else "",
        )

    pharmacy = db.query(Pharmacy).filter(Pharmacy.id == pharmacy_id).first()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")

    med = db.query(Medicine).filter(Medicine.id == sale_data.medicineId).first()
    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    stock_before = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == sale_data.medicineId,
        )
        .first()
    )
    if not stock_before:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{med.name} is not stocked in your pharmacy inventory.",
        )
    if stock_before.price is None or not math.isfinite(stock_before.price) or stock_before.price <= 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Medicine price is invalid. Update unit price before recording a walk-in sale.",
        )

    old_status = stock_before.status
    old_qty = stock_before.quantity
    old_price = stock_before.price
    unit_price = float(stock_before.price)
    total_price = round(unit_price * sale_data.quantity, 2)
    threshold = int(pharmacy.low_stock_threshold or 5)

    # Atomic conditional stock decrement — prevents negative stock under concurrency
    updated_rows = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == sale_data.medicineId,
            PharmacyStock.quantity.isnot(None),
            PharmacyStock.quantity >= sale_data.quantity,
        )
        .update(
            {
                PharmacyStock.quantity: PharmacyStock.quantity - sale_data.quantity,
                PharmacyStock.version: PharmacyStock.version + 1,
            },
            synchronize_session=False,
        )
    )
    if updated_rows == 0:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Insufficient stock for {med.name}. Available units: {old_qty if old_qty is not None else 0}.",
        )

    db.expire(stock_before)
    stock = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == sale_data.medicineId,
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    new_qty = int(stock.quantity or 0)
    stock.status = "Out of stock" if new_qty == 0 else ("Low stock" if new_qty <= threshold else "Available")
    stock.last_updated = now.strftime("%b %d, %H:%M UTC")
    stock.last_updated_at = now
    stock.update_source = "walkin_sale"
    if not pharmacy.is_demo:
        stock.is_demo = False
    pharmacy.last_updated_at = now

    req_id = getattr(request.state, "request_id", None)
    receipt = WalkInSale(
        id=f"sale-{uuid.uuid4().hex[:12]}",
        receipt_code=f"WKS-{secrets.token_hex(3).upper()}",
        idempotency_key=scoped_idem,
        pharmacy_id=pharmacy_id,
        medicine_id=sale_data.medicineId,
        medicine_name=med.name,
        quantity=sale_data.quantity,
        unit_price=unit_price,
        total_price=total_price,
        payment_method=sale_data.paymentMethod,
        customer_name=(sale_data.customerName or "").strip() or None,
        note=(sale_data.note or "").strip() or None,
        recorded_by_user_id=current_user.id,
        request_id=req_id,
        created_at=now,
    )
    db.add(receipt)
    record_inventory_change(
        db,
        pharmacy_id=pharmacy_id,
        medicine_id=sale_data.medicineId,
        user=current_user,
        update_source="walkin_sale",
        action="WALK_IN_SALE",
        request_id=req_id,
        old_status=old_status,
        new_status=stock.status,
        old_quantity=old_qty,
        new_quantity=new_qty,
        old_price=old_price,
        new_price=unit_price,
        note=sale_data.note or f"Walk-in sale {receipt.receipt_code} ({sale_data.quantity} unit(s))",
        created_at=now,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        replay = db.query(WalkInSale).filter(WalkInSale.idempotency_key == scoped_idem).first()
        if replay:
            return WalkInSaleSchema(
                id=replay.id,
                receiptCode=replay.receipt_code,
                pharmacyId=replay.pharmacy_id,
                medicineId=replay.medicine_id,
                medicineName=replay.medicine_name,
                quantity=replay.quantity,
                unitPrice=replay.unit_price,
                totalPrice=replay.total_price,
                paymentMethod=replay.payment_method,
                customerName=replay.customer_name,
                note=replay.note,
                recordedByUserId=replay.recorded_by_user_id,
                idempotentReplay=True,
                createdAt=replay.created_at.isoformat() if replay.created_at else "",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate walk-in sale conflict. Please retry with a fresh Idempotency-Key.",
        )

    db.refresh(receipt)
    return WalkInSaleSchema(
        id=receipt.id,
        receiptCode=receipt.receipt_code,
        pharmacyId=receipt.pharmacy_id,
        medicineId=receipt.medicine_id,
        medicineName=receipt.medicine_name,
        quantity=receipt.quantity,
        unitPrice=receipt.unit_price,
        totalPrice=receipt.total_price,
        paymentMethod=receipt.payment_method,
        customerName=receipt.customer_name,
        note=receipt.note,
        recordedByUserId=receipt.recorded_by_user_id,
        idempotentReplay=False,
        createdAt=receipt.created_at.isoformat() if receipt.created_at else "",
    )


@router.get("/{pharmacy_id}/freshness", response_model=PharmacyFreshnessReportSchema)
def get_pharmacy_freshness(
    pharmacy_id: str,
    verified_only: Optional[bool] = Query(None, description="Filter to verified or unverified items"),
    db: Session = Depends(get_db),
):
    """Return freshness breakdown (verified vs unverified, live vs aging/stale) for a pharmacy."""
    pharmacy = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items).joinedload(PharmacyStock.medicine))
        .filter(Pharmacy.id == pharmacy_id)
        .first()
    )
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")

    now = datetime.now(timezone.utc)
    verified_count = 0
    unverified_count = 0
    live_count = 0
    stale_count = 0
    demo_count = 0
    items: List[PharmacyFreshnessItemSchema] = []

    for stock in pharmacy.stock_items:
        freshness = compute_stock_freshness(stock, is_demo_pharmacy=bool(pharmacy.is_demo), now=now)
        is_verified = bool(stock.inventory_verified)
        if is_verified:
            verified_count += 1
        else:
            unverified_count += 1
        if freshness["isLive"]:
            live_count += 1
        if freshness["freshnessTier"] == "stale":
            stale_count += 1
        if freshness["freshnessTier"] == "demo":
            demo_count += 1

        if verified_only is not None and is_verified != verified_only:
            continue

        items.append(
            PharmacyFreshnessItemSchema(
                medicineId=stock.medicine_id,
                medicineName=stock.medicine.name if stock.medicine else stock.medicine_id,
                status=stock.status,
                quantity=stock.quantity,
                price=stock.price,
                inventoryVerified=is_verified,
                updateSource=freshness["updateSource"],
                updateSourceLabel=freshness["updateSourceLabel"],
                freshnessTier=freshness["freshnessTier"],
                freshnessLabel=freshness["freshnessLabel"],
                ageMinutes=freshness["ageMinutes"],
                isLive=freshness["isLive"],
                lastUpdated=stock.last_updated or "Unknown",
                lastUpdatedAt=stock.last_updated_at.isoformat() if stock.last_updated_at else None,
            )
        )

    return PharmacyFreshnessReportSchema(
        pharmacyId=pharmacy.id,
        pharmacyName=pharmacy.name,
        verifiedCount=verified_count,
        unverifiedCount=unverified_count,
        liveCount=live_count,
        staleCount=stale_count,
        demoCount=demo_count,
        items=items,
    )


@router.get("/{pharmacy_id}", response_model=PharmacySchema)
def get_pharmacy_by_id(
    pharmacy_id: str,
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    db: Session = Depends(get_db),
):
    """Public Store Listing by ID or slugified store name (strictly safe public fields only)."""
    p = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items))
        .filter(Pharmacy.id == pharmacy_id)
        .first()
    )
    if not p:
        target_slug = _slugify(pharmacy_id)
        if target_slug:
            for candidate in db.query(Pharmacy).options(joinedload(Pharmacy.stock_items)).all():
                if _slugify(candidate.id) == target_slug or _slugify(candidate.name) == target_slug:
                    p = candidate
                    break
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")
    reconcile_expired_holds(db, pharmacy_id=p.id)
    db.expire(p)
    schema = _build_pharmacy_schema(p, lat, lng)
    if p.is_demo and SEED_DEMO_DATA:
        for med in _get_featured_demo_medicines(db):
            if med.id not in schema.inventory:
                schema.inventory[med.id] = build_demo_stock_schema(p.id, med)
    return schema


@router.put("/{pharmacy_id}/inventory/{medicine_id}", response_model=PharmacyStockSchema)
@router.post("/{pharmacy_id}/inventory/{medicine_id}", response_model=PharmacyStockSchema)
def update_pharmacy_stock(
    request: Request,
    pharmacy_id: str,
    medicine_id: str,
    update_data: StockUpdateSchema,
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Update or add a medicine stock entry atomically with version/non-negative guards."""
    if current_user.pharmacy_id != pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify inventory for another pharmacy",
        )

    if update_data.price is not None and not math.isfinite(update_data.price):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Price must be a finite positive number.",
        )

    pharmacy = db.query(Pharmacy).filter(Pharmacy.id == pharmacy_id).first()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")

    med = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    now = datetime.now(timezone.utc)
    timestamp_label = now.strftime("%b %d, %H:%M UTC")
    req_id = getattr(request.state, "request_id", None)
    stock = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == medicine_id,
        )
        .first()
    )

    old_status = stock.status if stock else None
    old_quantity = stock.quantity if stock else None
    old_price = stock.price if stock else None
    source_tag = "owner_manual_update"
    action_code: Optional[str] = None

    if not stock:
        if update_data.delta is not None and update_data.delta < 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot decrement stock below zero for a medicine not yet in inventory.",
            )
        if update_data.markOut:
            qty = 0
        elif update_data.quantity is not None:
            qty = update_data.quantity
        elif update_data.delta is not None:
            qty = update_data.delta
        else:
            qty = 0
        price = update_data.price if update_data.price is not None else med.base_price
        req_status = "Out of stock" if update_data.markOut else update_data.status
        derived_status = _derive_stock_status(qty, req_status)
        stock = PharmacyStock(
            pharmacy_id=pharmacy_id,
            medicine_id=medicine_id,
            status=derived_status,
            quantity=qty,
            price=price,
            last_updated=update_data.lastUpdated or timestamp_label,
            last_updated_at=now,
            inventory_verified=not pharmacy.is_demo,
            inventory_verification_status="demo" if pharmacy.is_demo else "owner_reported",
            data_source="pharmacy_portal",
            update_source=source_tag,
            is_demo=bool(pharmacy.is_demo),
            version=1,
        )
        db.add(stock)
        med.usage_count = int(med.usage_count or 0) + 1
        action_code = "ADD_MEDICINE"
    else:
        if update_data.expectedVersion is not None and int(stock.version or 1) != update_data.expectedVersion:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Stock was modified concurrently by another request. Refresh inventory and retry.",
            )

        if update_data.delta is not None:
            delta_val = int(update_data.delta)
            q_filter = [
                PharmacyStock.pharmacy_id == pharmacy_id,
                PharmacyStock.medicine_id == medicine_id,
                PharmacyStock.quantity.isnot(None),
            ]
            if delta_val < 0:
                q_filter.append(PharmacyStock.quantity >= abs(delta_val))
            if update_data.expectedVersion is not None:
                q_filter.append(PharmacyStock.version == update_data.expectedVersion)
            updated = (
                db.query(PharmacyStock)
                .filter(*q_filter)
                .update(
                    {
                        PharmacyStock.quantity: PharmacyStock.quantity + delta_val,
                        PharmacyStock.version: PharmacyStock.version + 1,
                    },
                    synchronize_session=False,
                )
            )
            if updated == 0:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Stock update rejected: would result in negative quantity or stale version conflict.",
                )
            db.expire(stock)
            stock = (
                db.query(PharmacyStock)
                .filter(
                    PharmacyStock.pharmacy_id == pharmacy_id,
                    PharmacyStock.medicine_id == medicine_id,
                )
                .first()
            )
        else:
            if update_data.quantity is not None:
                stock.quantity = update_data.quantity
            if update_data.markOut or (update_data.status == "Out of stock" and update_data.quantity is None):
                stock.quantity = 0
                action_code = "MARK_OUT"
            stock.version = int(stock.version or 1) + 1

        if update_data.price is not None:
            stock.price = update_data.price
        req_status = "Out of stock" if update_data.markOut else update_data.status
        stock.status = _derive_stock_status(stock.quantity, req_status)
        stock.last_updated = update_data.lastUpdated or timestamp_label
        stock.last_updated_at = now
        stock.inventory_verified = not pharmacy.is_demo
        stock.inventory_verification_status = "demo" if pharmacy.is_demo else "owner_reported"
        stock.data_source = "pharmacy_portal"
        stock.update_source = source_tag
        if not pharmacy.is_demo:
            stock.is_demo = False

        if not action_code:
            if update_data.price is not None and old_price != stock.price and old_quantity == stock.quantity:
                action_code = "PRICE_CHANGE"
            elif stock.status == "Out of stock" and stock.quantity == 0:
                action_code = "MARK_OUT"
            else:
                action_code = "STOCK_ADJUST"

    pharmacy.last_updated_at = now
    record_inventory_change(
        db,
        pharmacy_id=pharmacy_id,
        medicine_id=medicine_id,
        user=current_user,
        update_source=source_tag,
        action=action_code,
        request_id=req_id,
        old_status=old_status,
        new_status=stock.status,
        old_quantity=old_quantity,
        new_quantity=stock.quantity,
        old_price=old_price,
        new_price=stock.price,
        note=update_data.note or ("Initial stock published" if old_status is None else "Owner counter update"),
        created_at=now,
    )
    dispatch_stock_availability_alerts(
        db,
        pharmacy=pharmacy,
        medicine=med,
        stock=stock,
        actor_user_id=current_user.id,
        old_status=old_status,
        old_quantity=old_quantity,
        old_price=old_price,
        now=now,
    )

    db.commit()
    db.refresh(stock)
    hold_event_bus.publish(
        pharmacy_id,
        "stock_updated",
        {
            "pharmacyId": pharmacy_id,
            "medicineId": medicine_id,
            "status": stock.status,
            "quantity": stock.quantity,
            "price": stock.price,
        },
    )

    freshness = compute_stock_freshness(stock, is_demo_pharmacy=bool(pharmacy.is_demo), now=now)
    return PharmacyStockSchema(
        status=stock.status,
        quantity=stock.quantity,
        price=stock.price,
        lastUpdated=stock.last_updated,
        lastUpdatedAt=stock.last_updated_at.isoformat() if stock.last_updated_at else None,
        inventoryVerified=bool(stock.inventory_verified),
        inventoryVerificationStatus=stock.inventory_verification_status,
        dataSource=stock.data_source,
        updateSource=freshness["updateSource"],
        updateSourceLabel=freshness["updateSourceLabel"],
        freshnessTier=freshness["freshnessTier"],
        freshnessLabel=freshness["freshnessLabel"],
        ageMinutes=freshness["ageMinutes"],
        isLive=freshness["isLive"],
        isDemo=bool(stock.is_demo),
        version=int(stock.version or 1),
    )
