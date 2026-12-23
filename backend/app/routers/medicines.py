from difflib import SequenceMatcher
import math
import re
import uuid
from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import String, cast, or_
from sqlalchemy.orm import Session, joinedload

from ..config import SEED_DEMO_DATA
from ..database import get_db
from ..models import Medicine, Pharmacy, PharmacyStock, User
from ..schemas import MedicineCreate, MedicineSchema
from ..security import require_pharmacy_owner
from ..services.medicine_enrichment import (
    SUBSTITUTE_DISCLAIMER,
    enrich_medicine_query,
    normalize_query_text,
)

router = APIRouter(prefix="/api/medicines", tags=["Medicines"])


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return round(r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _relevance_score(med: Medicine, query_norm: str, salt_hint: Optional[str]) -> float:
    if not query_norm:
        return 1.0 if med.popular else 0.5
    name_n = normalize_query_text(med.name)
    gen_n = normalize_query_text(med.generic)
    cat_n = normalize_query_text(med.category)
    best = 0.0
    if query_norm in name_n:
        best = max(best, 1.0 if name_n.startswith(query_norm) else 0.92)
    if query_norm in gen_n:
        best = max(best, 0.9)
    if query_norm in cat_n:
        best = max(best, 0.72)
    if salt_hint:
        hint_n = normalize_query_text(salt_hint)
        if hint_n and (hint_n in gen_n or gen_n in hint_n):
            best = max(best, 0.88)
    for token in (name_n + " " + gen_n).split():
        if len(token) >= 4:
            sim = SequenceMatcher(None, query_norm, token).ratio()
            if sim >= 0.74:
                best = max(best, sim * 0.86)
    return round(best, 4)


def _summarize_stock(
    med_id: str,
    pharmacies: List[Pharmacy],
    *,
    lat: Optional[float],
    lng: Optional[float],
    in_stock_only: bool,
    open_24x7_only: bool,
    verified_only: bool,
    max_price: Optional[float],
) -> Dict[str, Any]:
    in_stock_stores = 0
    lowest_price: Optional[float] = None
    nearest_km: Optional[float] = None
    for p in pharmacies:
        if open_24x7_only and (not p.open_status or "24" not in p.open_status):
            continue
        st = next((s for s in p.stock_items if s.medicine_id == med_id), None)
        if not st:
            continue
        if verified_only and (not st.inventory_verified or p.is_demo):
            continue
        qty = st.quantity or 0
        is_avail = st.status not in ("Out of stock", "Unknown") and qty > 0 and st.price is not None
        if in_stock_only and not is_avail:
            continue
        if max_price is not None and (st.price is None or st.price > max_price):
            continue
        if is_avail:
            in_stock_stores += 1
            if lowest_price is None or (st.price is not None and st.price < lowest_price):
                lowest_price = st.price
            if lat is not None and lng is not None and p.lat is not None and p.lng is not None:
                d = _haversine_km(lat, lng, p.lat, p.lng)
                if nearest_km is None or d < nearest_km:
                    nearest_km = d
    return {
        "inStockStoreCount": in_stock_stores,
        "lowestPrice": lowest_price,
        "nearestDistanceKm": nearest_km,
    }


def _to_schema(m: Medicine) -> MedicineSchema:
    return MedicineSchema(
        id=m.id,
        name=m.name,
        generic=m.generic,
        form=m.form,
        strength=m.strength,
        category=m.category,
        prescriptionRequired=m.prescription_required,
        basePrice=m.base_price,
        description=m.description,
        uses=m.uses or [],
        dosage=m.dosage,
        sideEffects=m.side_effects or [],
        storage=m.storage,
        popular=m.popular,
    )


@router.get("", response_model=List[MedicineSchema])
def get_medicines(
    q: Optional[str] = Query(None, description="Search term for name, generic, description, or uses"),
    category: Optional[str] = Query(None, description="Filter by category"),
    popular: Optional[bool] = Query(None, description="Filter popular medicines"),
    db: Session = Depends(get_db),
):
    query = db.query(Medicine)
    if q and q.strip():
        search_pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Medicine.name.ilike(search_pattern),
                Medicine.generic.ilike(search_pattern),
                Medicine.category.ilike(search_pattern),
                Medicine.description.ilike(search_pattern),
                cast(Medicine.uses, String).ilike(search_pattern),
            )
        )
    if category and category != "All":
        query = query.filter(Medicine.category == category)
    if popular is not None:
        query = query.filter(Medicine.popular == popular)

    return [_to_schema(m) for m in query.all()]


@router.post("", response_model=MedicineSchema, status_code=status.HTTP_201_CREATED)
def create_medicine(
    data: MedicineCreate,
    _current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Create a new medicine entry in the catalog (requires pharmacy owner role)."""
    base_slug = re.sub(r"[^a-z0-9]+", "-", data.name.strip().lower()).strip("-") or "medicine"
    med_slug = base_slug
    if db.query(Medicine.id).filter(Medicine.id == med_slug).first():
        med_slug = f"{base_slug}-{uuid.uuid4().hex[:6]}"

    med = Medicine(
        id=med_slug,
        name=data.name.strip(),
        generic=data.generic.strip(),
        form=data.form.strip(),
        strength=data.strength.strip(),
        category=data.category.strip(),
        prescription_required=data.prescriptionRequired,
        base_price=data.basePrice,
        description=(data.description or "").strip() or f"{data.name.strip()} ({data.strength.strip()}) — {data.category.strip()}.",
        uses=data.uses if data.uses else ["General therapeutic treatment"],
        dosage=(data.dosage or "").strip() or "Take as directed by a licensed healthcare professional.",
        side_effects=data.sideEffects if data.sideEffects else [],
        storage=(data.storage or "").strip() or "Store in a cool, dry place.",
        popular=bool(data.popular),
    )
    db.add(med)
    db.commit()
    db.refresh(med)
    return _to_schema(med)


@router.get("/enrich")
async def enrich_medicine_term(
    q: str = Query("", max_length=120, description="Medicine brand or salt term to normalize"),
    db: Session = Depends(get_db),
):
    """Normalize typos and resolve generic salt via multi-API failover chain (no stock fabricated)."""
    result = await enrich_medicine_query(q, db=db)
    return {"ok": True, "data": result["enrichment"], "meta": result["meta"]}


@router.get("/search")
async def search_medicines(
    q: str = Query("", max_length=120, description="Brand, generic salt, or typo query"),
    category: Optional[str] = Query(None),
    inStock: bool = Query(False),
    open24x7: bool = Query(False),
    verifiedOnly: bool = Query(False),
    maxPrice: Optional[float] = Query(None, gt=0),
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    sort: Literal["relevance", "distance", "price_asc", "price_desc"] = Query("relevance"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    include_demo: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
):
    """Typo-tolerant, regex-safe medicine availability search paired with salt enrichment metadata."""
    clean_q = normalize_query_text(q)
    enrich_res = (
        await enrich_medicine_query(clean_q, db=db)
        if len(clean_q) >= 2
        else {
            "enrichment": {
                "normalizedQuery": clean_q,
                "genericSalt": None,
                "confidence": 0.0,
                "enrichmentSource": "none",
            },
            "meta": {
                "source": "live",
                "provider": "medstash_db",
                "fallbackUsed": False,
                "attemptedProviders": [],
                "cached": False,
                "latencyMs": 0,
                "timestamp": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
            },
        }
    )
    salt_hint = (enrich_res.get("enrichment") or {}).get("genericSalt")

    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    pharm_q = db.query(Pharmacy).options(joinedload(Pharmacy.stock_items))
    if not show_demo:
        pharm_q = pharm_q.filter(Pharmacy.is_demo == False)  # noqa: E712
    pharmacies = pharm_q.all()

    med_query = db.query(Medicine)
    if category and category != "All":
        med_query = med_query.filter(Medicine.category == category)
    all_meds = med_query.all()

    scored: List[Dict[str, Any]] = []
    for med in all_meds:
        score = _relevance_score(med, clean_q, salt_hint)
        if len(clean_q) >= 2 and score < 0.72:
            continue
        if len(clean_q) == 1:
            if clean_q not in normalize_query_text(med.name) and clean_q not in normalize_query_text(med.generic):
                continue

        avail = _summarize_stock(
            med.id,
            pharmacies,
            lat=lat,
            lng=lng,
            in_stock_only=inStock,
            open_24x7_only=open24x7,
            verified_only=verifiedOnly,
            max_price=maxPrice,
        )
        if (inStock or open24x7 or verifiedOnly or maxPrice is not None) and avail["inStockStoreCount"] == 0:
            continue

        item = _to_schema(med).model_dump()
        item["availability"] = avail
        item["relevanceScore"] = score
        scored.append(item)

    if sort == "price_asc":
        scored.sort(key=lambda x: (x["availability"]["lowestPrice"] is None, x["availability"]["lowestPrice"] or x["basePrice"]))
    elif sort == "price_desc":
        scored.sort(key=lambda x: (x["availability"]["lowestPrice"] is None, -(x["availability"]["lowestPrice"] or 0.0)))
    elif sort == "distance":
        scored.sort(key=lambda x: (x["availability"]["nearestDistanceKm"] is None, x["availability"]["nearestDistanceKm"] or 1e9))
    else:
        scored.sort(key=lambda x: (-x["relevanceScore"], -x["availability"]["inStockStoreCount"], x["name"]))

    total = len(scored)
    offset = (page - 1) * limit
    page_items = scored[offset : offset + limit]
    return {
        "ok": True,
        "data": {
            "query": q,
            "normalizedQuery": (enrich_res.get("enrichment") or {}).get("normalizedQuery"),
            "enrichment": enrich_res.get("enrichment"),
            "page": page,
            "limit": limit,
            "total": total,
            "items": page_items,
        },
        "meta": enrich_res.get("meta"),
    }


@router.get("/{medicine_id}/substitutes")
def get_medicine_substitutes(
    medicine_id: str,
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    sort: Literal["distance", "price_asc"] = Query("price_asc"),
    include_demo: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
):
    """Return stocked same-salt generic/alternative medicines with mandatory clinical disclaimer."""
    base_med = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not base_med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    base_salt_norm = normalize_query_text(base_med.generic)
    candidates = [
        m
        for m in db.query(Medicine).filter(Medicine.id != medicine_id).all()
        if base_salt_norm and (
            normalize_query_text(m.generic) == base_salt_norm
            or base_salt_norm in normalize_query_text(m.generic)
            or normalize_query_text(m.generic) in base_salt_norm
        )
    ]

    show_demo = SEED_DEMO_DATA if include_demo is None else include_demo
    pharm_q = db.query(Pharmacy).options(joinedload(Pharmacy.stock_items))
    if not show_demo:
        pharm_q = pharm_q.filter(Pharmacy.is_demo == False)  # noqa: E712
    pharmacies = pharm_q.all()

    substitutes: List[Dict[str, Any]] = []
    for cand in candidates:
        for p in pharmacies:
            st = next((s for s in p.stock_items if s.medicine_id == cand.id), None)
            if not st or st.status in ("Out of stock", "Unknown") or (st.quantity or 0) <= 0 or st.price is None:
                continue
            dist = (
                _haversine_km(lat, lng, p.lat, p.lng)
                if (lat is not None and lng is not None and p.lat is not None and p.lng is not None)
                else p.distance
            )
            substitutes.append(
                {
                    "medicineId": cand.id,
                    "name": cand.name,
                    "generic": cand.generic,
                    "strength": cand.strength,
                    "form": cand.form,
                    "prescriptionRequired": bool(cand.prescription_required),
                    "pharmacyId": p.id,
                    "pharmacyName": p.name,
                    "area": p.area,
                    "price": st.price,
                    "quantity": st.quantity,
                    "status": st.status,
                    "distanceKm": dist,
                    "isDemo": bool(st.is_demo or p.is_demo),
                }
            )

    if sort == "distance":
        substitutes.sort(key=lambda x: (x["distanceKm"] is None, x["distanceKm"] or 1e9, x["price"]))
    else:
        substitutes.sort(key=lambda x: (x["price"], x["distanceKm"] is None, x["distanceKm"] or 1e9))

    return {
        "ok": True,
        "data": {
            "medicineId": base_med.id,
            "medicineName": base_med.name,
            "genericSalt": base_med.generic,
            "disclaimer": SUBSTITUTE_DISCLAIMER,
            "substitutes": substitutes,
        },
        "meta": {
            "source": "live",
            "provider": "medstash_db",
            "fallbackUsed": False,
            "attemptedProviders": [{"name": "medstash_db", "status": "ok"}],
            "cached": False,
            "latencyMs": 0,
            "timestamp": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        },
    }


@router.get("/{medicine_id}", response_model=MedicineSchema)
def get_medicine_by_id(medicine_id: str, db: Session = Depends(get_db)):
    m = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not m:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")
    return _to_schema(m)
