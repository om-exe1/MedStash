from datetime import datetime, timezone
from difflib import SequenceMatcher
import math
from typing import Any, Dict, List, Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import String, cast, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from ..config import CATALOG_CACHE_TTL_SECONDS, SEED_DEMO_DATA
from ..database import get_db
from ..models import Medicine, Pharmacy, User
from ..schemas import (
    ActiveIngredient,
    ExternalIds,
    MedicineBulkUpsertRequest,
    MedicineCreate,
    MedicineSchema,
    MedicineVerifyRequest,
)
from ..security import require_role
from ..services.cache import cache
from ..services.catalog_utils import (
    build_dedupe_key,
    display_dosage_form,
    normalize_category,
    normalize_dosage_form,
    normalize_text,
    parse_active_ingredients,
    slugify,
)
from ..services.envelope import build_meta, send_success, wants_envelope
from ..services.medicine_catalog_service import (
    CATALOG_SAFETY_DISCLAIMER,
    find_catalog_substitutes,
    local_autocomplete_matches,
    lookup_external_catalog,
    serialize_catalog_item,
)
from ..services.medicine_enrichment import (
    SUBSTITUTE_DISCLAIMER,
    enrich_medicine_query,
    normalize_query_text,
)
from ..services.pharmacy_helpers import lookup_barcode_with_fallback

router = APIRouter(prefix="/api/medicines", tags=["Medicines"])

CATEGORIES_CACHE_KEY = "catalog:categories:v1"


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return round(r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _relevance_score(med: Medicine, query_norm: str, salt_hint: Optional[str]) -> float:
    if not query_norm:
        return 1.0 if med.popular else 0.5
    name_n = med.normalized_name or normalize_query_text(med.name)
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
        "inStockNearbyCount": in_stock_stores,
        "lowestPrice": lowest_price,
        "nearestDistanceKm": nearest_km,
    }


def _to_schema(m: Medicine) -> MedicineSchema:
    norm_name = m.normalized_name or normalize_text(m.name)
    dform = normalize_dosage_form(m.form, m.name)
    raw_ings = m.active_ingredients if isinstance(m.active_ingredients, list) and m.active_ingredients else parse_active_ingredients(m.generic)
    ings = [
        ActiveIngredient(name=str(i.get("name", "")), strength=i.get("strength"))
        for i in raw_ings
        if isinstance(i, dict) and i.get("name")
    ]
    mrp = float(m.base_price) if m.base_price is not None else 0.0
    return MedicineSchema(
        id=m.id,
        name=m.name,
        brandName=m.name,
        normalizedName=norm_name,
        generic=m.generic,
        genericSalt=m.generic,
        activeIngredients=ings,
        form=m.form,
        dosageForm=dform,
        strength=m.strength,
        packSize=m.pack_size,
        category=m.category,
        manufacturer=m.manufacturer,
        prescriptionRequired=bool(m.prescription_required),
        rxRequired=bool(m.prescription_required),
        basePrice=mrp,
        mrpINR=mrp,
        externalIds=ExternalIds(rxcui=m.rxcui, openFdaNdc=m.open_fda_ndc, barcode=m.barcode),
        source=m.source or "starter_seed",
        verified=True if m.verified is None else bool(m.verified),
        usageCount=int(m.usage_count or 0),
        description=m.description,
        uses=m.uses or [],
        dosage=m.dosage,
        sideEffects=m.side_effects or [],
        storage=m.storage,
        popular=m.popular,
    )


def _create_or_upsert_medicine_row(
    db: Session,
    data: MedicineCreate,
    *,
    actor_role: str,
    allow_existing_update: bool = False,
) -> tuple[Medicine, str]:
    """Create or upsert a catalog record. Returns (row, 'created' | 'updated' | 'duplicate')."""
    brand = (data.brandName or data.name or "").strip()
    salt = (data.genericSalt or data.generic or "").strip()
    if len(brand) < 2 or len(salt) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Brand name and generic salt must each be at least 2 characters.",
        )

    strength = (data.strength or "Standard").strip() or "Standard"
    pack_size = (data.packSize or "").strip() or None
    manufacturer = (data.manufacturer or "").strip() or None
    dosage_form = normalize_dosage_form(data.dosageForm or data.form, brand)
    category = normalize_category(data.category, salt)
    rx_flag = (
        bool(data.rxRequired)
        if data.rxRequired is not None
        else (bool(data.prescriptionRequired) if data.prescriptionRequired is not None else False)
    )
    mrp_val = (
        float(data.mrpINR)
        if data.mrpINR is not None
        else (float(data.basePrice) if data.basePrice is not None else 0.0)
    )
    explicit_ings = [i.model_dump() for i in data.activeIngredients] if data.activeIngredients else None
    active_ings = parse_active_ingredients(salt, explicit_ings)
    dedupe_key = build_dedupe_key(brand, strength, pack_size, manufacturer)

    existing = db.query(Medicine).filter(Medicine.dedupe_key == dedupe_key).first()
    if existing:
        if allow_existing_update:
            existing.generic = salt
            existing.active_ingredients = active_ings
            existing.category = category
            existing.form = display_dosage_form(dosage_form)
            if pack_size:
                existing.pack_size = pack_size
            if manufacturer:
                existing.manufacturer = manufacturer
            if mrp_val > 0:
                existing.base_price = mrp_val
            if data.barcode:
                existing.barcode = data.barcode.strip()
            if data.rxcui:
                existing.rxcui = data.rxcui.strip()
            if data.openFdaNdc:
                existing.open_fda_ndc = data.openFdaNdc.strip()
            if actor_role == "admin":
                existing.verified = True
            return existing, "updated"
        return existing, "duplicate"

    base_slug = slugify(f"{brand}-{strength}", max_len=92)
    med_slug = base_slug
    if db.query(Medicine.id).filter(Medicine.id == med_slug).first():
        med_slug = f"{base_slug[:84]}-{uuid.uuid4().hex[:6]}"

    resolved_source = data.source if (actor_role == "admin" and data.source) else (
        "admin" if actor_role == "admin" else "pharmacy_submitted"
    )
    med = Medicine(
        id=med_slug,
        name=brand,
        normalized_name=normalize_text(brand),
        generic=salt,
        active_ingredients=active_ings,
        form=display_dosage_form(dosage_form),
        strength=strength,
        pack_size=pack_size,
        category=category,
        manufacturer=manufacturer,
        barcode=(data.barcode or "").strip() or None,
        rxcui=(data.rxcui or "").strip() or None,
        open_fda_ndc=(data.openFdaNdc or "").strip() or None,
        dedupe_key=dedupe_key,
        source=resolved_source,
        verified=(actor_role == "admin"),
        usage_count=0,
        prescription_required=rx_flag,
        base_price=mrp_val if mrp_val > 0 else 1.0,
        description=(data.description or "").strip() or f"{brand} ({strength}) — {salt}.",
        uses=data.uses if data.uses else [],
        dosage=(data.dosage or "").strip() or "Take as directed by a licensed healthcare professional.",
        side_effects=data.sideEffects if data.sideEffects else [],
        storage=(data.storage or "").strip() or "Store in a cool, dry place.",
        popular=bool(data.popular),
    )
    db.add(med)
    return med, "created"


# ---------------------------------------------------------------------------
# 1. GET /api/medicines — Legacy array OR Paginated Master Catalog Envelope
# ---------------------------------------------------------------------------

@router.get("")
def get_medicines(
    request: Request,
    q: Optional[str] = Query(None, description="Search term for name, generic, description, or uses"),
    category: Optional[str] = Query(None, description="Filter by category"),
    popular: Optional[bool] = Query(None, description="Filter popular medicines"),
    dosageForm: Optional[str] = Query(None, description="Filter by dosage form (tablet, capsule, syrup, ...)"),
    rxRequired: Optional[bool] = Query(None, description="Filter prescription-only vs OTC"),
    letter: Optional[str] = Query(None, max_length=2, description="A-Z starting letter browse filter"),
    verifiedOnly: Optional[bool] = Query(None, description="Filter verified catalog entries only"),
    source: Optional[str] = Query(None, description="Filter by catalog source"),
    sort: Optional[Literal["popular", "name_asc", "name_desc", "mrp_asc"]] = Query(None),
    page: Optional[int] = Query(None, ge=1),
    limit: Optional[int] = Query(None, ge=1, le=50),
    afterId: Optional[str] = Query(None, description="Cursor ID for deep pagination"),
    db: Session = Depends(get_db),
):
    """Master Medicine Catalog list. Returns legacy JSON array when no pagination/envelope flag is passed."""
    use_envelope = (
        wants_envelope(request)
        or page is not None
        or limit is not None
        or afterId is not None
        or dosageForm is not None
        or rxRequired is not None
        or letter is not None
        or verifiedOnly is not None
        or source is not None
        or sort is not None
    )

    query = db.query(Medicine)
    if q and q.strip():
        clean_q = normalize_text(q)
        like_pat = f"%{clean_q or q.strip()}%"
        query = query.filter(
            or_(
                Medicine.normalized_name.ilike(like_pat),
                Medicine.name.ilike(f"%{q.strip()}%"),
                Medicine.generic.ilike(f"%{q.strip()}%"),
                Medicine.category.ilike(f"%{q.strip()}%"),
                Medicine.manufacturer.ilike(f"%{q.strip()}%"),
                Medicine.description.ilike(f"%{q.strip()}%"),
                cast(Medicine.uses, String).ilike(f"%{q.strip()}%"),
            )
        )
    if category and category != "All":
        query = query.filter(func.lower(Medicine.category) == category.strip().lower())
    if popular is not None:
        query = query.filter(Medicine.popular == popular)
    if dosageForm and dosageForm.strip().lower() != "all":
        df = normalize_dosage_form(dosageForm)
        query = query.filter(func.lower(Medicine.form).ilike(f"%{df}%"))
    if rxRequired is not None:
        query = query.filter(Medicine.prescription_required == rxRequired)
    if letter and letter.strip():
        ch = normalize_text(letter)[:1]
        if ch:
            query = query.filter(or_(Medicine.normalized_name.ilike(f"{ch}%"), Medicine.name.ilike(f"{ch}%")))
    if verifiedOnly:
        query = query.filter(Medicine.verified == True)  # noqa: E712
    if source and source.strip():
        query = query.filter(Medicine.source == source.strip())

    # Legacy backwards-compatible array response (capped at 120 popular/matching rows so large catalogs stay fast)
    if not use_envelope:
        legacy_rows = (
            query.order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.verified.desc(), Medicine.name.asc())
            .limit(120)
            .all()
        )
        return [_to_schema(m).model_dump() for m in legacy_rows]

    total_known = query.count()
    eff_limit = min(50, max(1, limit or 20))
    eff_sort = sort or "popular"

    if eff_sort == "name_asc":
        query = query.order_by(Medicine.name.asc(), Medicine.id.asc())
    elif eff_sort == "name_desc":
        query = query.order_by(Medicine.name.desc(), Medicine.id.desc())
    elif eff_sort == "mrp_asc":
        query = query.order_by(Medicine.base_price.asc(), Medicine.name.asc())
    else:
        query = query.order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())

    if afterId:
        rows = query.filter(Medicine.id > afterId).limit(eff_limit).all()
        eff_page = 1
    else:
        eff_page = max(1, page or 1)
        offset = (eff_page - 1) * eff_limit
        rows = query.offset(offset).limit(eff_limit).all()

    items = [serialize_catalog_item(m) for m in rows]
    total_pages = max(1, math.ceil(total_known / eff_limit)) if total_known > 0 else 1
    next_cursor = rows[-1].id if len(rows) == eff_limit else None

    meta = build_meta(source="live", provider="medstash_db")
    meta["totalKnown"] = total_known
    return send_success(
        {
            "items": items,
            "pagination": {
                "page": eff_page,
                "limit": eff_limit,
                "total": total_known,
                "totalPages": total_pages,
                "hasMore": (eff_page * eff_limit) < total_known if not afterId else bool(next_cursor),
                "nextCursor": next_cursor,
            },
        },
        meta,
        status_code=200,
    )


# ---------------------------------------------------------------------------
# 2. GET /api/medicines/autocomplete — Fast prefix + alias/RxNorm fallback
# ---------------------------------------------------------------------------

@router.get("/autocomplete")
async def autocomplete_medicines(
    q: str = Query("", max_length=120, description="Prefix, salt, or brand alias"),
    limit: int = Query(12, ge=1, le=25),
    includeExternal: bool = Query(True),
    db: Session = Depends(get_db),
):
    """Lightweight autocomplete with Cache-Control: public, max-age=60 and RxNorm/OpenFDA fallback."""
    clean_q = normalize_text(q)
    items = local_autocomplete_matches(db, clean_q, limit=limit)
    meta = build_meta(source="live", provider="medstash_db")
    meta["totalKnown"] = len(items)

    # Trigger external fallback when local matches < 3 and query has >= 3 chars
    if includeExternal and len(clean_q) >= 3 and len(items) < 3:
        ext = await lookup_external_catalog(clean_q, db=db, limit=max(4, limit - len(items)))
        ext_items = ext.get("items") or []
        seen = {str(x.get("normalizedName") or "").lower() for x in items}
        for ei in ext_items:
            key = str(ei.get("normalizedName") or "").lower()
            if key and key not in seen:
                seen.add(key)
                items.append(ei)
                if len(items) >= limit:
                    break
        if ext_items:
            meta = ext["meta"]
            meta["totalKnown"] = len(items)

    resp = send_success(
        {
            "query": q,
            "items": items[:limit],
            "disclaimer": CATALOG_SAFETY_DISCLAIMER,
        },
        meta,
        status_code=200,
    )
    resp.headers["Cache-Control"] = "public, max-age=60"
    return resp


# ---------------------------------------------------------------------------
# 3. GET /api/medicines/categories — Cached 10 min aggregation
# ---------------------------------------------------------------------------

@router.get("/categories")
def get_medicine_categories(db: Session = Depends(get_db)):
    cached = cache.get(CATEGORIES_CACHE_KEY)
    if cached is not None:
        meta = build_meta(source="cache", provider=f"cache:{cache.backend_name}", cached=True)
        resp = send_success(cached, meta, status_code=200)
        resp.headers["Cache-Control"] = "public, max-age=300"
        return resp

    rows = (
        db.query(Medicine.category, func.count(Medicine.id).label("cnt"))
        .group_by(Medicine.category)
        .order_by(func.count(Medicine.id).desc(), Medicine.category.asc())
        .all()
    )
    payload = {
        "categories": [{"category": str(r[0]), "count": int(r[1])} for r in rows if r[0]],
        "totalMedicines": sum(int(r[1]) for r in rows),
    }
    cache.set(CATEGORIES_CACHE_KEY, payload, ttl_seconds=CATALOG_CACHE_TTL_SECONDS)
    resp = send_success(payload, build_meta(source="live", provider="medstash_db"), status_code=200)
    resp.headers["Cache-Control"] = "public, max-age=300"
    return resp


# ---------------------------------------------------------------------------
# 4. GET /api/medicines/barcode/{code} — DB barcode/NDC -> OpenFDA NDC -> 404
# ---------------------------------------------------------------------------

@router.get("/barcode/{code}")
async def lookup_medicine_barcode(code: str, db: Session = Depends(get_db)):
    clean = (code or "").strip()
    if not clean:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Barcode cannot be empty.")

    local = (
        db.query(Medicine)
        .filter(or_(Medicine.barcode == clean, Medicine.open_fda_ndc == clean))
        .first()
    )
    if local:
        return send_success(
            serialize_catalog_item(local),
            build_meta(source="live", provider="medstash_db"),
            status_code=200,
        )

    res = await lookup_barcode_with_fallback(clean, db=db)
    data = res.get("result") or {}
    if not data.get("found"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No medicine found matching barcode or NDC '{clean}'.",
        )
    data["disclaimer"] = CATALOG_SAFETY_DISCLAIMER
    return send_success(data, res.get("meta"), status_code=200)


# ---------------------------------------------------------------------------
# 5. GET /api/medicines/enrich & /search (Phase 3 + External Catalog Fallback)
# ---------------------------------------------------------------------------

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
    includeExternal: bool = Query(True),
    maxPrice: Optional[float] = Query(None, gt=0),
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    sort: Literal["relevance", "distance", "price_asc", "price_desc"] = Query("relevance"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    include_demo: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
):
    """Typo-tolerant, regex-safe medicine availability search + external RxNorm/OpenFDA fallback."""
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
            "meta": build_meta(source="live", provider="medstash_db"),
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

    # SQL prefilter to avoid loading 10k-250k ORM rows into Python memory on every search
    if len(clean_q) >= 2:
        search_filters = [
            Medicine.normalized_name.ilike(f"%{clean_q}%"),
            Medicine.name.ilike(f"%{clean_q}%"),
            Medicine.generic.ilike(f"%{clean_q}%"),
            Medicine.manufacturer.ilike(f"%{clean_q}%"),
            Medicine.category.ilike(f"%{clean_q}%"),
        ]
        if len(clean_q) >= 4:
            search_filters.append(Medicine.normalized_name.ilike(f"{clean_q[:4]}%"))
            search_filters.append(Medicine.generic.ilike(f"%{clean_q[:4]}%"))
        if salt_hint:
            hint_tok = normalize_query_text(salt_hint).split()[0] if normalize_query_text(salt_hint) else ""
            if len(hint_tok) >= 3:
                search_filters.append(Medicine.generic.ilike(f"%{hint_tok}%"))
        all_meds = (
            med_query.filter(or_(*search_filters))
            .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.verified.desc(), Medicine.name.asc())
            .limit(250)
            .all()
        )
    elif len(clean_q) == 1:
        all_meds = (
            med_query.filter(or_(Medicine.normalized_name.ilike(f"{clean_q}%"), Medicine.generic.ilike(f"{clean_q}%")))
            .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())
            .limit(250)
            .all()
        )
    else:
        all_meds = (
            med_query.order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.verified.desc(), Medicine.name.asc())
            .limit(250)
            .all()
        )

    scored: List[Dict[str, Any]] = []
    for med in all_meds:
        score = _relevance_score(med, clean_q, salt_hint)
        if len(clean_q) >= 2 and score < 0.72:
            continue
        if len(clean_q) == 1:
            if clean_q not in (med.normalized_name or normalize_query_text(med.name)) and clean_q not in normalize_query_text(med.generic):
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
        item["inStockNearbyCount"] = avail["inStockStoreCount"]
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

    response_meta = enrich_res.get("meta")
    external_matches: List[Dict[str, Any]] = []
    if not scored and includeExternal and len(clean_q) >= 2 and not inStock:
        ext = await lookup_external_catalog(clean_q, db=db, limit=min(6, limit))
        external_matches = ext.get("items") or []
        if external_matches:
            response_meta = ext.get("meta")

    total = len(scored)
    offset = (page - 1) * limit
    page_items = scored[offset : offset + limit]
    return {
        "ok": True,
        "data": {
            "query": q,
            "normalizedQuery": (enrich_res.get("enrichment") or {}).get("normalizedQuery"),
            "enrichment": enrich_res.get("enrichment"),
            "disclaimer": CATALOG_SAFETY_DISCLAIMER,
            "page": page,
            "limit": limit,
            "total": total,
            "items": page_items,
            "externalMatches": external_matches,
        },
        "meta": response_meta,
    }


# ---------------------------------------------------------------------------
# 6. Write / Admin Endpoints (RBAC Protected)
# ---------------------------------------------------------------------------

@router.post("", response_model=MedicineSchema, status_code=status.HTTP_201_CREATED)
def create_medicine(
    data: MedicineCreate,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
):
    """Create a medicine in the Master Catalog (pharmacy_owner or admin only; patients get 403)."""
    med, outcome = _create_or_upsert_medicine_row(db, data, actor_role=current_user.role)
    if outcome == "duplicate":
        if data.returnExisting:
            return _to_schema(med)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A matching medicine already exists in the catalog ('{med.name}').",
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A matching medicine already exists in the catalog.",
        )
    db.refresh(med)
    cache.delete(CATEGORIES_CACHE_KEY)
    return _to_schema(med)


@router.post("/bulk-upsert")
def bulk_upsert_medicines(
    payload: MedicineBulkUpsertRequest,
    current_user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only batch upsert (max 500 medicines per request)."""
    created = 0
    updated = 0
    errors: List[str] = []
    for idx, item in enumerate(payload.items):
        try:
            _med, outcome = _create_or_upsert_medicine_row(
                db,
                item,
                actor_role=current_user.role,
                allow_existing_update=True,
            )
            if outcome == "created":
                created += 1
            else:
                updated += 1
        except HTTPException as exc:
            errors.append(f"row {idx}: {exc.detail}")
    db.commit()
    cache.delete(CATEGORIES_CACHE_KEY)
    return send_success(
        {"processed": len(payload.items), "created": created, "updated": updated, "errors": errors},
        build_meta(source="live", provider="medstash_db"),
        status_code=200,
    )


@router.patch("/{medicine_id}/verify")
def verify_medicine(
    medicine_id: str,
    body: MedicineVerifyRequest,
    _current_user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only verification toggle for submitted or external-reference catalog entries."""
    med = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")
    med.verified = bool(body.verified)
    db.commit()
    db.refresh(med)
    return send_success(serialize_catalog_item(med), build_meta(source="live", provider="medstash_db"))


# ---------------------------------------------------------------------------
# 7. Substitutes & Detail Endpoints
# ---------------------------------------------------------------------------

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
    salt_tok = base_salt_norm.split()[0] if base_salt_norm else ""
    cand_q = db.query(Medicine).filter(Medicine.id != medicine_id)
    if len(salt_tok) >= 3:
        cand_q = cand_q.filter(Medicine.generic.ilike(f"%{salt_tok}%"))
    cand_pool = (
        cand_q.order_by(Medicine.usage_count.desc(), Medicine.verified.desc(), Medicine.name.asc())
        .limit(180)
        .all()
    )
    candidates = [
        m
        for m in cand_pool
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
            "catalogSubstitutes": find_catalog_substitutes(db, base_med, limit=10),
        },
        "meta": {
            "source": "live",
            "provider": "medstash_db",
            "fallbackUsed": False,
            "attemptedProviders": [{"name": "medstash_db", "status": "ok"}],
            "cached": False,
            "latencyMs": 0,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    }


@router.get("/{medicine_id}")
def get_medicine_by_id(medicine_id: str, db: Session = Depends(get_db)):
    """Return full Master Catalog record + same-salt catalog substitutes (does NOT fabricate stock)."""
    m = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not m:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")
    payload = _to_schema(m).model_dump()
    payload["substitutes"] = find_catalog_substitutes(db, m, limit=12)
    payload["disclaimer"] = CATALOG_SAFETY_DISCLAIMER
    return payload
