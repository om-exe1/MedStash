"""Master Medicine Catalog multi-API lookup & write-through enrichment service.

Built on Phase 1's `with_fallback()` orchestrator and `LayeredCache`:
  Provider 1: Local DB `medicines` catalog (prefix + salt + fuzzy)
  Provider 2: Curated Indian brand-to-salt alias JSON (`indian_salt_map.json`)
  Provider 3: NLM RxNorm / RxNav REST API (`rxnav.nlm.nih.gov`)
  Provider 4: OpenFDA Drug NDC / Label API (`api.fda.gov`, respects `OPENFDA_API_KEY`)

Strictly reference metadata only — NEVER fabricates live pharmacy stock or selling prices.
"""

from __future__ import annotations

from datetime import datetime, timezone
from difflib import SequenceMatcher
import logging
from typing import Any, Dict, List, Optional, Sequence
import uuid

import httpx
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import CATALOG_EXTERNAL_ENRICH, CATALOG_EXTERNAL_WRITE_THROUGH, OPENFDA_API_KEY
from ..models import Medicine
from .catalog_utils import (
    build_dedupe_key,
    display_dosage_form,
    extract_strength_from_text,
    normalize_category,
    normalize_dosage_form,
    normalize_text,
    parse_active_ingredients,
    parse_ingredients_keyset,
    slugify,
)
from .medicine_enrichment import load_indian_salt_map, match_local_salt_map
from .provider_orchestrator import (
    AllProvidersFailedError,
    ProviderHttpError,
    ProviderSpec,
    with_fallback,
)

logger = logging.getLogger("medstash.catalog")

CATALOG_SAFETY_DISCLAIMER = (
    "Active-ingredient reference only. Always verify exact formulation, strength, and dosage "
    "with a licensed pharmacist or doctor."
)
EXTERNAL_CACHE_TTL_SECONDS = 86400  # 24 hours


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def serialize_catalog_item(m: Medicine, *, lightweight: bool = False) -> Dict[str, Any]:
    """Serialize a Medicine ORM row with both legacy MedStash fields and Master Catalog fields."""
    norm_name = m.normalized_name or normalize_text(m.name)
    dosage_form = normalize_dosage_form(m.form, m.name)
    active_ings = m.active_ingredients if isinstance(m.active_ingredients, list) and m.active_ingredients else parse_active_ingredients(m.generic)
    source = m.source or "starter_seed"
    verified = True if m.verified is None else bool(m.verified)
    mrp = float(m.base_price) if m.base_price is not None else 0.0

    item: Dict[str, Any] = {
        "id": m.id,
        "_id": m.id,
        "name": m.name,
        "brandName": m.name,
        "normalizedName": norm_name,
        "generic": m.generic,
        "genericSalt": m.generic,
        "dosageForm": dosage_form,
        "form": m.form or display_dosage_form(dosage_form),
        "strength": m.strength or "",
        "packSize": m.pack_size,
        "category": m.category,
        "manufacturer": m.manufacturer,
        "mrpINR": mrp,
        "basePrice": mrp,
        "rxRequired": bool(m.prescription_required),
        "prescriptionRequired": bool(m.prescription_required),
        "source": source,
        "verified": verified,
        "usageCount": int(m.usage_count or 0),
    }
    if not lightweight:
        item.update(
            {
                "activeIngredients": active_ings,
                "externalIds": {
                    "rxcui": m.rxcui,
                    "openFdaNdc": m.open_fda_ndc,
                    "barcode": m.barcode,
                },
                "description": m.description or "",
                "uses": m.uses or [],
                "dosage": m.dosage or "",
                "sideEffects": m.side_effects or [],
                "storage": m.storage or "",
                "popular": bool(m.popular),
            }
        )
    return item


def upsert_external_reference(db: Session, entry: Dict[str, Any]) -> Optional[Medicine]:
    """Optionally persist clearly tagged unverified external reference metadata (NO fake stock/price)."""
    if not CATALOG_EXTERNAL_WRITE_THROUGH:
        return None
    brand = str(entry.get("brandName") or entry.get("name") or "").strip()[:160]
    salt = str(entry.get("genericSalt") or entry.get("generic") or brand).strip()[:240]
    if len(brand) < 2:
        return None
    strength = str(entry.get("strength") or extract_strength_from_text(salt) or "Standard").strip()[:80]
    pack_size = str(entry.get("packSize") or "").strip()[:80] or None
    manufacturer = str(entry.get("manufacturer") or "").strip()[:160] or None
    source = str(entry.get("source") or "rxnorm")
    if source not in ("rxnorm", "openfda"):
        source = "rxnorm"
    dedupe_key = build_dedupe_key(brand, strength, pack_size, manufacturer)

    existing = db.query(Medicine).filter(Medicine.dedupe_key == dedupe_key).first()
    if existing:
        return existing

    med_id = slugify(f"{source}-{brand}-{strength}", max_len=96)
    if db.query(Medicine.id).filter(Medicine.id == med_id).first():
        med_id = f"{med_id[:84]}-{uuid.uuid4().hex[:8]}"

    dosage_form = normalize_dosage_form(entry.get("dosageForm"), brand)
    category = normalize_category(entry.get("category"), salt)
    record = Medicine(
        id=med_id,
        name=brand,
        normalized_name=normalize_text(brand),
        generic=salt,
        active_ingredients=parse_active_ingredients(salt, entry.get("activeIngredients")),
        form=display_dosage_form(dosage_form),
        strength=strength,
        pack_size=pack_size,
        category=category,
        manufacturer=manufacturer,
        barcode=entry.get("barcode"),
        rxcui=entry.get("rxcui"),
        open_fda_ndc=entry.get("openFdaNdc"),
        dedupe_key=dedupe_key,
        source=source,
        verified=False,
        usage_count=0,
        prescription_required=False,
        base_price=0.0,  # Never fabricate selling price or MRP for external API metadata
        description=f"{brand} — {salt}. External reference imported from {source.upper()}; no live stock or price attached.",
        uses=[],
        dosage="Verify formulation, strength, and dosage with a licensed pharmacist or doctor.",
        side_effects=[],
        storage="Follow manufacturer label instructions.",
        popular=False,
    )
    try:
        db.add(record)
        db.commit()
        db.refresh(record)
        return record
    except IntegrityError:
        db.rollback()
        return db.query(Medicine).filter(Medicine.dedupe_key == dedupe_key).first()
    except Exception:
        db.rollback()
        return None


def find_catalog_substitutes(db: Session, base_med: Medicine, *, limit: int = 12) -> List[Dict[str, Any]]:
    """Find other Master Catalog records sharing active ingredients / generic salt (NOT claiming live stock)."""
    base_keys = parse_ingredients_keyset(
        base_med.active_ingredients if isinstance(base_med.active_ingredients, list) else None,
        base_med.generic,
    )
    if not base_keys:
        return []

    # SQL prefilter on first active ingredient token so 10k-250k row catalogs never scan the whole table
    primary_token = sorted(base_keys, key=len, reverse=True)[0]
    prefilter_tok = primary_token.split()[0] if primary_token else ""
    q = db.query(Medicine).filter(Medicine.id != base_med.id)
    if len(prefilter_tok) >= 3:
        q = q.filter(Medicine.generic.ilike(f"%{prefilter_tok}%"))
    pool = (
        q.order_by(Medicine.usage_count.desc(), Medicine.verified.desc(), Medicine.name.asc())
        .limit(200)
        .all()
    )

    candidates: List[Medicine] = []
    for m in pool:
        m_keys = parse_ingredients_keyset(
            m.active_ingredients if isinstance(m.active_ingredients, list) else None,
            m.generic,
        )
        if m_keys and (base_keys == m_keys or base_keys.issubset(m_keys)):
            candidates.append(m)

    candidates.sort(key=lambda x: (-(int(x.usage_count or 0)), not bool(x.verified), x.name.lower()))
    return [serialize_catalog_item(c, lightweight=True) for c in candidates[:limit]]


def local_autocomplete_matches(db: Session, raw_query: str, *, limit: int = 12) -> List[Dict[str, Any]]:
    """ReDoS-safe local catalog prefix + salt + fuzzy autocomplete ordered by prefix relevance & usageCount."""
    clean = normalize_text(raw_query)
    if not clean:
        rows = (
            db.query(Medicine)
            .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())
            .limit(limit)
            .all()
        )
        return [serialize_catalog_item(m, lightweight=True) for m in rows]

    like_prefix = f"{clean}%"
    like_sub = f"%{clean}%"
    direct_rows = (
        db.query(Medicine)
        .filter(
            or_(
                Medicine.normalized_name.ilike(like_prefix),
                Medicine.name.ilike(like_sub),
                Medicine.generic.ilike(like_sub),
                Medicine.manufacturer.ilike(like_sub),
            )
        )
        .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())
        .limit(max(limit * 3, 30))
        .all()
    )

    scored: List[tuple[float, int, str, Medicine]] = []
    seen_ids: set[str] = set()
    for m in direct_rows:
        seen_ids.add(m.id)
        norm_name = m.normalized_name or normalize_text(m.name)
        norm_gen = normalize_text(m.generic)
        if norm_name.startswith(clean):
            sc = 1.0
        elif clean in norm_name:
            sc = 0.92
        elif clean in norm_gen:
            sc = 0.86
        else:
            sc = 0.78
        scored.append((sc, int(m.usage_count or 0), m.name.lower(), m))

    # If local direct hits are sparse and query is >= 3 chars, run fast alias + bounded fuzzy pass for typos like "paracetmol"
    if len(scored) < limit and len(clean) >= 3:
        alias_hit = match_local_salt_map(clean)
        alias_salt = normalize_text(alias_hit.get("genericSalt") or "") if alias_hit else ""
        filters = [
            Medicine.normalized_name.ilike(f"{clean[:3]}%"),
            Medicine.generic.ilike(f"{clean[:3]}%"),
            Medicine.normalized_name.ilike(f"%{clean[:4]}%") if len(clean) >= 4 else Medicine.normalized_name.ilike(f"%{clean}%"),
        ]
        if alias_salt:
            salt_root = alias_salt.split()[0]
            if len(salt_root) >= 3:
                filters.append(Medicine.generic.ilike(f"%{salt_root}%"))
        pool = (
            db.query(Medicine)
            .filter(or_(*filters))
            .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())
            .limit(180)
            .all()
        )
        for m in pool:
            if m.id in seen_ids:
                continue
            norm_name = m.normalized_name or normalize_text(m.name)
            norm_gen = normalize_text(m.generic)
            best = 0.0
            if alias_salt and (alias_salt in norm_gen or norm_gen in alias_salt):
                best = 0.82
            for token in (f"{norm_name} {norm_gen}").split():
                if len(token) >= 4:
                    sim = SequenceMatcher(None, clean, token).ratio()
                    if sim >= 0.74:
                        best = max(best, sim * 0.85)
            if best >= 0.72:
                seen_ids.add(m.id)
                scored.append((best, int(m.usage_count or 0), m.name.lower(), m))

    scored.sort(key=lambda t: (-t[0], -t[1], t[2]))
    return [serialize_catalog_item(t[3], lightweight=True) for t in scored[:limit]]


def _alias_suggestions(raw_query: str, *, limit: int = 5) -> List[Dict[str, Any]]:
    clean = normalize_text(raw_query)
    if len(clean) < 2:
        return []
    out: List[Dict[str, Any]] = []
    for entry in load_indian_salt_map():
        names = [entry.get("canonicalName", ""), entry.get("genericSalt", ""), *entry.get("aliases", [])]
        matched = False
        for cand in names:
            c_norm = normalize_text(str(cand))
            if not c_norm:
                continue
            if clean in c_norm or c_norm in clean:
                matched = True
                break
            for tok in c_norm.split():
                if len(tok) >= 4 and SequenceMatcher(None, clean, tok).ratio() >= 0.74:
                    matched = True
                    break
            if matched:
                break
        if matched:
            salt = str(entry.get("genericSalt") or entry.get("canonicalName") or "")
            strength = str(entry.get("strength") or "")
            cat = normalize_category(entry.get("category"), salt)
            out.append(
                {
                    "id": f"alias-{slugify(salt)}-{slugify(strength)}",
                    "_id": f"alias-{slugify(salt)}-{slugify(strength)}",
                    "name": entry.get("canonicalName") or salt,
                    "brandName": entry.get("canonicalName") or salt,
                    "normalizedName": normalize_text(str(entry.get("canonicalName") or salt)),
                    "generic": salt,
                    "genericSalt": salt,
                    "dosageForm": "other",
                    "form": "Other",
                    "strength": strength,
                    "packSize": None,
                    "category": cat,
                    "manufacturer": None,
                    "mrpINR": None,
                    "basePrice": 0.0,
                    "rxRequired": False,
                    "prescriptionRequired": False,
                    "source": "starter_seed",
                    "verified": False,
                    "usageCount": 0,
                }
            )
            if len(out) >= limit:
                break
    return out


# ---------------------------------------------------------------------------
# External Providers: RxNorm (NLM) & OpenFDA NDC/Label
# ---------------------------------------------------------------------------

async def _fetch_rxnorm_items(raw_query: str, timeout_s: float, *, limit: int = 6) -> List[Dict[str, Any]]:
    clean = normalize_text(raw_query)
    if len(clean) < 2:
        raise ProviderHttpError(404, "Query too short for RxNorm")

    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(
            "https://rxnav.nlm.nih.gov/REST/drugs.json",
            params={"name": clean},
        )
        items: List[Dict[str, Any]] = []
        if resp.status_code == 200:
            groups = ((resp.json() or {}).get("drugGroup") or {}).get("conceptGroup") or []
            for grp in groups:
                for cp in grp.get("conceptProperties") or []:
                    cp_name = str(cp.get("name") or "").strip()
                    rxcui = str(cp.get("rxcui") or "").strip() or None
                    if not cp_name:
                        continue
                    strength = extract_strength_from_text(cp_name) or "Standard"
                    dform = normalize_dosage_form(None, cp_name)
                    salt = cp.get("synonym") or cp_name
                    items.append(
                        {
                            "id": f"rxnorm-{rxcui or slugify(cp_name)}",
                            "_id": f"rxnorm-{rxcui or slugify(cp_name)}",
                            "name": cp_name[:140],
                            "brandName": cp_name[:140],
                            "normalizedName": normalize_text(cp_name)[:140],
                            "generic": str(salt)[:220],
                            "genericSalt": str(salt)[:220],
                            "dosageForm": dform,
                            "form": display_dosage_form(dform),
                            "strength": strength,
                            "packSize": None,
                            "category": normalize_category(None, str(salt)),
                            "manufacturer": None,
                            "mrpINR": None,
                            "basePrice": 0.0,
                            "rxRequired": False,
                            "prescriptionRequired": False,
                            "rxcui": rxcui,
                            "source": "rxnorm",
                            "verified": False,
                            "usageCount": 0,
                        }
                    )
                    if len(items) >= limit:
                        break
                if len(items) >= limit:
                    break

        if not items:
            # Fallback to approximateTerm endpoint for spelling typos
            approx = await client.get(
                "https://rxnav.nlm.nih.gov/REST/approximateTerm.json",
                params={"term": clean, "maxEntries": limit},
            )
            if approx.status_code >= 400:
                raise ProviderHttpError(approx.status_code, f"RxNorm HTTP {approx.status_code}")
            candidates = ((approx.json() or {}).get("approximateGroup") or {}).get("candidate") or []
            for cand in candidates:
                rxcui = str(cand.get("rxcui") or "").strip() or None
                cname = str(cand.get("name") or "").strip()
                if not rxcui and not cname:
                    continue
                if rxcui and not cname:
                    try:
                        pr = await client.get(f"https://rxnav.nlm.nih.gov/REST/rxcui/{rxcui}/properties.json")
                        if pr.status_code == 200:
                            cname = str(((pr.json() or {}).get("properties") or {}).get("name") or "").strip()
                    except Exception:
                        pass
                if not cname:
                    continue
                dform = normalize_dosage_form(None, cname)
                items.append(
                    {
                        "id": f"rxnorm-{rxcui or slugify(cname)}",
                        "_id": f"rxnorm-{rxcui or slugify(cname)}",
                        "name": cname[:140],
                        "brandName": cname[:140],
                        "normalizedName": normalize_text(cname)[:140],
                        "generic": cname[:220],
                        "genericSalt": cname[:220],
                        "dosageForm": dform,
                        "form": display_dosage_form(dform),
                        "strength": extract_strength_from_text(cname) or "Standard",
                        "packSize": None,
                        "category": normalize_category(None, cname),
                        "manufacturer": None,
                        "mrpINR": None,
                        "basePrice": 0.0,
                        "rxRequired": False,
                        "prescriptionRequired": False,
                        "rxcui": rxcui,
                        "source": "rxnorm",
                        "verified": False,
                        "usageCount": 0,
                    }
                )
                if len(items) >= limit:
                    break

    if not items:
        raise ProviderHttpError(404, "No RxNorm matches")
    return items


async def _fetch_openfda_items(raw_query: str, timeout_s: float, *, limit: int = 6) -> List[Dict[str, Any]]:
    clean = normalize_text(raw_query)
    if len(clean) < 2:
        raise ProviderHttpError(404, "Query too short for OpenFDA")

    params: Dict[str, Any] = {
        "search": f'brand_name:"{clean}" OR generic_name:"{clean}"',
        "limit": limit,
    }
    if OPENFDA_API_KEY:
        params["api_key"] = OPENFDA_API_KEY

    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.fda.gov/drug/ndc.json", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"OpenFDA NDC HTTP {resp.status_code}")

    results = (resp.json() or {}).get("results") or []
    items: List[Dict[str, Any]] = []
    for r0 in results:
        brand = str(r0.get("brand_name") or r0.get("generic_name") or "").strip()
        if not brand:
            continue
        ingredients = r0.get("active_ingredients") or []
        ing_parts: List[Dict[str, Any]] = []
        salt_labels: List[str] = []
        for ing in ingredients:
            iname = str(ing.get("name") or "").strip()
            istren = str(ing.get("strength") or "").strip()
            if iname:
                entry: Dict[str, Any] = {"name": iname}
                if istren:
                    entry["strength"] = istren
                ing_parts.append(entry)
                salt_labels.append(f"{iname} ({istren})" if istren else iname)
        salt = " + ".join(salt_labels) if salt_labels else str(r0.get("generic_name") or brand)
        ndc = str(r0.get("product_ndc") or "").strip() or None
        dform = normalize_dosage_form(r0.get("dosage_form"), brand)
        mfg = str(r0.get("labeler_name") or "").strip()[:160] or None
        strength = ing_parts[0].get("strength", "Standard") if ing_parts else extract_strength_from_text(brand) or "Standard"
        items.append(
            {
                "id": f"openfda-{slugify(ndc or brand)}",
                "_id": f"openfda-{slugify(ndc or brand)}",
                "name": brand[:140],
                "brandName": brand[:140],
                "normalizedName": normalize_text(brand)[:140],
                "generic": salt[:220],
                "genericSalt": salt[:220],
                "activeIngredients": ing_parts,
                "dosageForm": dform,
                "form": display_dosage_form(dform),
                "strength": strength,
                "packSize": None,
                "category": normalize_category(None, salt),
                "manufacturer": mfg,
                "mrpINR": None,
                "basePrice": 0.0,
                "rxRequired": False,
                "prescriptionRequired": False,
                "openFdaNdc": ndc,
                "source": "openfda",
                "verified": False,
                "usageCount": 0,
            }
        )
    if not items:
        raise ProviderHttpError(404, "No OpenFDA matches")
    return items


async def lookup_external_catalog(
    raw_query: str,
    *,
    db: Optional[Session] = None,
    limit: int = 6,
    providers_override: Optional[Sequence[ProviderSpec[List[Dict[str, Any]]]]] = None,
) -> Dict[str, Any]:
    """Multi-API fallback chain: RxNorm -> OpenFDA -> local alias map (24h cached, write-through optional)."""
    clean = normalize_text(raw_query)
    if len(clean) < 2 or (not CATALOG_EXTERNAL_ENRICH and providers_override is None):
        return {
            "items": [],
            "meta": {
                "source": "live",
                "provider": "medstash_db",
                "fallbackUsed": False,
                "attemptedProviders": [],
                "cached": False,
                "latencyMs": 0,
                "timestamp": _utc_now_iso(),
            },
        }

    def _default_providers() -> List[ProviderSpec[List[Dict[str, Any]]]]:
        async def _alias_exec(_t: float) -> List[Dict[str, Any]]:
            hits = _alias_suggestions(clean, limit=limit)
            if not hits:
                raise ProviderHttpError(404, "No alias hits")
            return hits

        return [
            ProviderSpec(
                name="rxnorm",
                is_configured=lambda: True,
                execute=lambda t: _fetch_rxnorm_items(clean, t, limit=limit),
                source="fallback_api",
                timeout_seconds=3.8,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=3,
            ),
            ProviderSpec(
                name="openfda",
                is_configured=lambda: True,
                execute=lambda t: _fetch_openfda_items(clean, t, limit=limit),
                source="fallback_api",
                timeout_seconds=3.8,
                max_retries=0,
                fallback_on_not_found=True,
                max_concurrency=3,
            ),
            ProviderSpec(
                name="local_salt_map",
                is_configured=lambda: True,
                execute=_alias_exec,
                source="fallback_api",
                timeout_seconds=0.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    cache_key = None if providers_override is not None else f"catalog:ext:{clean}:{limit}"
    try:
        res = await with_fallback(
            providers,
            cache_key=cache_key,
            cache_ttl_seconds=EXTERNAL_CACHE_TTL_SECONDS,
            fallback_on_not_found=True,
        )
        items = res.value or []
        if db is not None and res.meta.get("provider") in ("rxnorm", "openfda") and not res.meta.get("cached"):
            persisted: List[Dict[str, Any]] = []
            for item in items:
                saved = upsert_external_reference(db, item)
                persisted.append(serialize_catalog_item(saved, lightweight=True) if saved else item)
            items = persisted
        return {"items": items, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "items": [],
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
