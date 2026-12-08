import math
import urllib.parse
from datetime import datetime, timezone
from typing import Dict, List, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from ..config import SEED_DEMO_DATA
from ..database import get_db
from ..models import InventoryAuditLog, Medicine, Pharmacy, PharmacyStock, User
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
)
from ..security import require_pharmacy_owner
from .alerts import dispatch_stock_availability_alerts
from ..services.freshness import (
    compute_stock_freshness,
    format_update_source_label,
    record_inventory_change,
)

router = APIRouter(prefix="/api/pharmacies", tags=["Pharmacies"])


def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_km = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(earth_radius_km * c, 2)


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
        )

    dist = pharmacy.distance
    dist_text = pharmacy.distance_text

    if user_lat is not None and user_lng is not None and pharmacy.lat is not None and pharmacy.lng is not None:
        dist = haversine(user_lat, user_lng, pharmacy.lat, pharmacy.lng)
        dist_text = f"{dist} km away"

    return PharmacySchema(
        id=pharmacy.id,
        name=pharmacy.name,
        address=pharmacy.address,
        area=pharmacy.area,
        distance=dist,
        distanceText=dist_text,
        rating=pharmacy.rating,
        reviewsCount=pharmacy.reviews_count,
        ratingSource=pharmacy.rating_source,
        verified=bool(pharmacy.verified and pharmacy.verification_status == "verified"),
        verificationStatus=pharmacy.verification_status or ("demo" if pharmacy.is_demo else "unverified"),
        inventoryVerified=has_verified_inventory,
        openStatus=pharmacy.open_status,
        phone=pharmacy.phone,
        coordinates=Coordinates(x=pharmacy.coord_x, y=pharmacy.coord_y),
        lat=pharmacy.lat,
        lng=pharmacy.lng,
        dataSource=pharmacy.data_source or ("demo_seed" if pharmacy.is_demo else "pharmacy_portal"),
        isDemo=bool(pharmacy.is_demo),
        lastUpdatedAt=pharmacy.last_updated_at.isoformat() if pharmacy.last_updated_at else None,
        inventory=inventory_dict,
    )


async def _fetch_osm_pharmacies(lat: float, lng: float, radius_km: float) -> List[PharmacySchema]:
    """Query genuine OpenStreetMap pharmacy POIs read-only without inventing missing attributes or stock."""
    headers = {"User-Agent": "MedStash-Health-App/1.1 (contact: support@medstash.local)"}
    results: List[PharmacySchema] = []
    seen_ids: set[str] = set()

    # Skip external HTTP calls for ocean null-island coordinates (0, 0)
    if abs(lat) < 0.01 and abs(lng) < 0.01:
        return []

    radius_meters = min(int(radius_km * 1000), 50000)
    overpass_query = f"""
    [out:json][timeout:5];
    (
      node["amenity"="pharmacy"](around:{radius_meters},{lat},{lng});
      way["amenity"="pharmacy"](around:{radius_meters},{lat},{lng});
    );
    out center 25;
    """

    try:
        async with httpx.AsyncClient(timeout=4.5) as client:
            resp = await client.post("https://overpass-api.de/api/interpreter", data={"data": overpass_query}, headers=headers)
            if resp.status_code == 200:
                for elem in resp.json().get("elements", []):
                    p_lat = elem.get("lat") or elem.get("center", {}).get("lat")
                    p_lon = elem.get("lon") or elem.get("center", {}).get("lon")
                    if p_lat is None or p_lon is None:
                        continue
                    dist = haversine(lat, lng, float(p_lat), float(p_lon))
                    if dist > radius_km:
                        continue

                    tags = elem.get("tags", {})
                    osm_id = f"osm-{elem.get('type', 'node')}-{elem.get('id')}"
                    if osm_id in seen_ids:
                        continue
                    seen_ids.add(osm_id)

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
                    phone = (tags.get("phone") or tags.get("contact:phone") or "").strip() or None
                    opening = (tags.get("opening_hours") or "").strip() or None

                    results.append(
                        PharmacySchema(
                            id=osm_id,
                            name=name,
                            address=clean_addr or "Address unavailable (OpenStreetMap)",
                            area=area,
                            distance=dist,
                            distanceText=f"{dist} km away",
                            rating=None,
                            reviewsCount=None,
                            ratingSource=None,
                            verified=False,
                            verificationStatus="unverified",
                            inventoryVerified=False,
                            openStatus=opening,
                            phone=phone,
                            coordinates=Coordinates(x=50.0, y=50.0),
                            lat=float(p_lat),
                            lng=float(p_lon),
                            dataSource="openstreetmap",
                            isDemo=False,
                            lastUpdatedAt=None,
                            inventory={},
                        )
                    )
    except Exception:
        pass

    if results:
        return results

    # Fallback read-only search via Nominatim if Overpass returned nothing
    delta_lat = radius_km / 111.0
    cos_lat = max(0.1, math.cos(math.radians(lat)))
    delta_lon = radius_km / (111.0 * cos_lat)
    viewbox = f"{(lng - delta_lon):.5f},{(lat - delta_lat):.5f},{(lng + delta_lon):.5f},{(lat + delta_lat):.5f}"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            nom_resp = await client.get(
                f"https://nominatim.openstreetmap.org/search?format=json&q=pharmacy&viewbox={viewbox}&bounded=1&addressdetails=1&extratags=1&limit=20",
                headers=headers,
            )
            if nom_resp.status_code == 200:
                for item in nom_resp.json():
                    p_lat = item.get("lat")
                    p_lon = item.get("lon")
                    if p_lat is None or p_lon is None:
                        continue
                    dist = haversine(lat, lng, float(p_lat), float(p_lon))
                    if dist > radius_km:
                        continue
                    osm_id = f"osm-{item.get('osm_type', 'node')}-{item.get('osm_id')}"
                    if osm_id in seen_ids:
                        continue
                    seen_ids.add(osm_id)

                    addr = item.get("address") or {}
                    extratags = item.get("extratags") or {}
                    raw_name = (item.get("name") or "").strip()
                    name = raw_name if raw_name else "Unnamed Pharmacy (OpenStreetMap)"
                    area = (
                        addr.get("suburb")
                        or addr.get("neighbourhood")
                        or addr.get("city")
                        or addr.get("town")
                        or addr.get("village")
                        or "Area unavailable"
                    )
                    display_parts = [p.strip() for p in (item.get("display_name") or "").split(",") if p.strip()]
                    address = ", ".join(display_parts[:4]) if display_parts else "Address unavailable (OpenStreetMap)"
                    phone = (extratags.get("phone") or extratags.get("contact:phone") or "").strip() or None
                    opening = (extratags.get("opening_hours") or "").strip() or None

                    results.append(
                        PharmacySchema(
                            id=osm_id,
                            name=name,
                            address=address,
                            area=area,
                            distance=dist,
                            distanceText=f"{dist} km away",
                            rating=None,
                            reviewsCount=None,
                            ratingSource=None,
                            verified=False,
                            verificationStatus="unverified",
                            inventoryVerified=False,
                            openStatus=opening,
                            phone=phone,
                            coordinates=Coordinates(x=50.0, y=50.0),
                            lat=float(p_lat),
                            lng=float(p_lon),
                            dataSource="openstreetmap",
                            isDemo=False,
                            lastUpdatedAt=None,
                            inventory={},
                        )
                    )
    except Exception:
        pass

    return results


@router.get("", response_model=List[PharmacySchema])
def get_pharmacies(
    lat: Optional[float] = Query(None, ge=-90, le=90, description="Optional user latitude for distance sorting"),
    lng: Optional[float] = Query(None, ge=-180, le=180, description="Optional user longitude for distance sorting"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies (defaults to server demo setting)"),
    db: Session = Depends(get_db),
):
    """Return registered (and optional demo) pharmacies with eager-loaded inventory."""
    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    query = db.query(Pharmacy).options(joinedload(Pharmacy.stock_items))
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    results = [_build_pharmacy_schema(p, lat, lng) for p in query.all()]
    if lat is not None and lng is not None:
        results.sort(key=lambda x: x.distance if x.distance is not None else float("inf"))
    return results


@router.get("/nearby", response_model=List[PharmacySchema])
async def get_nearby_pharmacies(
    lat: float = Query(..., ge=-90, le=90, description="User latitude"),
    lng: float = Query(..., ge=-180, le=180, description="User longitude"),
    radius: float = Query(5.0, gt=0, le=100, description="Search radius in km"),
    include_osm: bool = Query(True, description="Include genuine read-only OpenStreetMap pharmacy locations"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies"),
    db: Session = Depends(get_db),
):
    """Return registered/demo DB pharmacies plus optional read-only OpenStreetMap POIs within radius."""
    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    query = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items))
        .filter(Pharmacy.lat.isnot(None), Pharmacy.lng.isnot(None))
    )
    if not show_demo:
        query = query.filter(Pharmacy.is_demo == False)  # noqa: E712

    results: List[PharmacySchema] = []
    db_coords: List[tuple[float, float]] = []
    for p in query.all():
        dist = haversine(lat, lng, p.lat, p.lng)
        if dist <= radius:
            results.append(_build_pharmacy_schema(p, lat, lng))
            db_coords.append((p.lat, p.lng))

    if include_osm:
        osm_stores = await _fetch_osm_pharmacies(lat, lng, radius)
        for osm in osm_stores:
            # Avoid duplicating an existing registered store at the exact same location
            duplicate = any(
                haversine(osm.lat or 0.0, osm.lng or 0.0, d_lat, d_lng) < 0.03
                for d_lat, d_lng in db_coords
            )
            if not duplicate:
                results.append(osm)

    results.sort(key=lambda x: x.distance if x.distance is not None else float("inf"))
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
    q: str = Query(..., min_length=1, description="Locality, address, or city to search"),
    radius: float = Query(10.0, gt=0, le=100, description="Radius in km"),
    include_osm: bool = Query(True, description="Include genuine read-only OpenStreetMap pharmacy locations"),
    include_demo: Optional[bool] = Query(None, description="Include demo seed pharmacies"),
    db: Session = Depends(get_db),
):
    """Read-only search for pharmacies matching area text or geocoded coordinates."""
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

    headers = {"User-Agent": "MedStash-Health-App/1.1 (contact: support@medstash.local)"}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            geo_resp = await client.get(
                f"https://nominatim.openstreetmap.org/search?format=json&q={urllib.parse.quote(clean_q)}&limit=1",
                headers=headers,
            )
            if geo_resp.status_code == 200:
                items = geo_resp.json()
                if items:
                    t_lat = float(items[0]["lat"])
                    t_lon = float(items[0]["lon"])
                    return await get_nearby_pharmacies(
                        lat=t_lat,
                        lng=t_lon,
                        radius=radius,
                        include_osm=include_osm,
                        include_demo=include_demo,
                        db=db,
                    )
    except Exception:
        pass

    return []


@router.get("/{pharmacy_id}/audit-history", response_model=List[InventoryAuditLogSchema])
def get_inventory_audit_history(
    pharmacy_id: str,
    medicine_id: Optional[str] = Query(None, description="Optional filter by medicine ID"),
    update_source: Optional[str] = Query(None, description="Optional filter by update source"),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Return chronological inventory audit logs strictly for the authenticated owner's pharmacy."""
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

    logs = (
        query.order_by(InventoryAuditLog.created_at.desc(), InventoryAuditLog.id.desc())
        .limit(limit)
        .all()
    )
    med_lookup = {m.id: m.name for m in db.query(Medicine.id, Medicine.name).all()}

    return [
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
    p = (
        db.query(Pharmacy)
        .options(joinedload(Pharmacy.stock_items))
        .filter(Pharmacy.id == pharmacy_id)
        .first()
    )
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")
    return _build_pharmacy_schema(p, lat, lng)


@router.put("/{pharmacy_id}/inventory/{medicine_id}", response_model=PharmacyStockSchema)
@router.post("/{pharmacy_id}/inventory/{medicine_id}", response_model=PharmacyStockSchema)
def update_pharmacy_stock(
    pharmacy_id: str,
    medicine_id: str,
    update_data: StockUpdateSchema,
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Update or add a medicine stock entry for the authenticated owner's pharmacy."""
    if current_user.pharmacy_id != pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify inventory for another pharmacy",
        )

    pharmacy = db.query(Pharmacy).filter(Pharmacy.id == pharmacy_id).first()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")

    med = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    now = datetime.now(timezone.utc)
    timestamp_label = now.strftime("%b %d, %H:%M UTC")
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

    if not stock:
        qty = update_data.quantity if update_data.quantity is not None else 0
        price = update_data.price if update_data.price is not None else med.base_price
        derived_status = _derive_stock_status(qty, update_data.status)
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
        )
        db.add(stock)
    else:
        if update_data.quantity is not None:
            stock.quantity = update_data.quantity
        if update_data.price is not None:
            stock.price = update_data.price
        if update_data.status == "Out of stock" and update_data.quantity is None:
            stock.quantity = 0
        stock.status = _derive_stock_status(stock.quantity, update_data.status)
        stock.last_updated = update_data.lastUpdated or timestamp_label
        stock.last_updated_at = now
        stock.inventory_verified = not pharmacy.is_demo
        stock.inventory_verification_status = "demo" if pharmacy.is_demo else "owner_reported"
        stock.data_source = "pharmacy_portal"
        stock.update_source = source_tag
        stock.is_demo = bool(pharmacy.is_demo)

    pharmacy.last_updated_at = now
    record_inventory_change(
        db,
        pharmacy_id=pharmacy_id,
        medicine_id=medicine_id,
        user=current_user,
        update_source=source_tag,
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
    )
