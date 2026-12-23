"""Typo-tolerant medicine salt/synonym enrichment built on Phase 1's with_fallback().

Strictly separates salt/composition enrichment from live DB pharmacy stock & prices.
Never fabricates stock quantities, counter prices, or prescription guidance.
"""

from __future__ import annotations

from difflib import SequenceMatcher
import json
import logging
from pathlib import Path
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

import httpx
from sqlalchemy.orm import Session

from ..config import GEMINI_API_KEY, OPENAI_API_KEY, OPENFDA_API_KEY
from ..models import Medicine
from .provider_orchestrator import (
    AllProvidersFailedError,
    ProviderHttpError,
    ProviderSpec,
    with_fallback,
)

logger = logging.getLogger("medstash.enrichment")

SALT_MAP_PATH = Path(__file__).resolve().parent.parent / "data" / "indian_salt_map.json"
ENRICHMENT_CACHE_TTL_SECONDS = 86400  # 24 hours

SUBSTITUTE_DISCLAIMER = (
    "Active-ingredient match for reference only. Confirm exact formulation and dosage "
    "with a licensed pharmacist or doctor."
)

_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]+")
_MULTISPACE_RE = re.compile(r"\s+")

_SALT_ENTRIES_CACHE: Optional[List[Dict[str, Any]]] = None


def normalize_query_text(raw: str) -> str:
    """Safely strip regex metacharacters/punctuation for ReDoS-free substring & fuzzy search."""
    cleaned = _NON_ALNUM_RE.sub(" ", (raw or "").lower())
    return _MULTISPACE_RE.sub(" ", cleaned).strip()


def load_indian_salt_map() -> List[Dict[str, Any]]:
    global _SALT_ENTRIES_CACHE
    if _SALT_ENTRIES_CACHE is not None:
        return _SALT_ENTRIES_CACHE
    try:
        data = json.loads(SALT_MAP_PATH.read_text(encoding="utf-8"))
        entries = data.get("entries", [])
        if isinstance(entries, list):
            _SALT_ENTRIES_CACHE = entries
            return entries
    except Exception as exc:
        logger.warning("Failed to load indian_salt_map.json: %s", type(exc).__name__)
    _SALT_ENTRIES_CACHE = []
    return []


class AiNormalizedQuery(BaseModel):
    normalizedQuery: str = Field(..., min_length=1, max_length=120)
    genericSalt: Optional[str] = Field(default=None, max_length=160)


def _best_fuzzy_score(query_norm: str, target_raw: str) -> float:
    target_norm = normalize_query_text(target_raw)
    if not query_norm or not target_norm:
        return 0.0
    if query_norm == target_norm:
        return 1.0
    if query_norm in target_norm:
        return 0.92
    if target_norm in query_norm and len(target_norm) >= 4:
        return 0.85
    # Compare full string and individual tokens (catches typos like "paracetmol" -> "paracetamol")
    best = SequenceMatcher(None, query_norm, target_norm).ratio()
    for token in target_norm.split():
        if len(token) >= 4:
            score = SequenceMatcher(None, query_norm, token).ratio()
            if score > best:
                best = score
    return best


def match_local_salt_map(raw_query: str) -> Optional[Dict[str, Any]]:
    query_norm = normalize_query_text(raw_query)
    if len(query_norm) < 2:
        return None

    best_entry: Optional[Dict[str, Any]] = None
    best_score = 0.0
    for entry in load_indian_salt_map():
        candidates = [
            entry.get("canonicalName", ""),
            entry.get("genericSalt", ""),
            *entry.get("aliases", []),
        ]
        for cand in candidates:
            sc = _best_fuzzy_score(query_norm, str(cand))
            if sc > best_score:
                best_score = sc
                best_entry = entry

    if best_entry is None or best_score < 0.72:
        return None

    return {
        "normalizedQuery": best_entry.get("canonicalName"),
        "genericSalt": best_entry.get("genericSalt"),
        "strength": best_entry.get("strength"),
        "category": best_entry.get("category"),
        "confidence": round(best_score, 3),
        "enrichmentSource": "local_salt_map",
    }


def match_catalog_db(raw_query: str, db: Optional[Session]) -> Optional[Dict[str, Any]]:
    if db is None:
        return None
    query_norm = normalize_query_text(raw_query)
    if len(query_norm) < 2:
        return None

    from sqlalchemy import or_

    prefix = query_norm[: min(len(query_norm), 4)]
    candidates = (
        db.query(Medicine)
        .filter(
            or_(
                Medicine.normalized_name.ilike(f"{prefix}%"),
                Medicine.name.ilike(f"%{query_norm}%"),
                Medicine.generic.ilike(f"%{prefix}%"),
            )
        )
        .order_by(Medicine.usage_count.desc(), Medicine.popular.desc(), Medicine.name.asc())
        .limit(80)
        .all()
    )

    best_med: Optional[Medicine] = None
    best_score = 0.0
    for med in candidates:
        for field in (med.name, med.generic):
            sc = _best_fuzzy_score(query_norm, field)
            if sc > best_score:
                best_score = sc
                best_med = med

    if best_med is None or best_score < 0.76:
        return None

    return {
        "normalizedQuery": best_med.name,
        "genericSalt": best_med.generic,
        "strength": best_med.strength,
        "category": best_med.category,
        "confidence": round(best_score, 3),
        "enrichmentSource": "medstash_db",
    }


async def _query_rxnorm(raw_query: str, timeout_s: float) -> Dict[str, Any]:
    clean = normalize_query_text(raw_query)
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get(
            "https://rxnav.nlm.nih.gov/REST/approximateTerm.json",
            params={"term": clean, "maxEntries": 3},
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"RxNorm HTTP {resp.status_code}")
    candidates = ((resp.json() or {}).get("approximateGroup") or {}).get("candidate") or []
    if not candidates:
        raise ProviderHttpError(404, "No RxNorm match found")
    rxcui = candidates[0].get("rxcui")
    name = candidates[0].get("name") or clean
    if rxcui:
        try:
            async with httpx.AsyncClient(timeout=timeout_s) as client:
                prop_resp = await client.get(f"https://rxnav.nlm.nih.gov/REST/rxcui/{rxcui}/properties.json")
                if prop_resp.status_code == 200:
                    props = (prop_resp.json() or {}).get("properties") or {}
                    name = props.get("name") or name
        except Exception:
            pass
    return {
        "normalizedQuery": name,
        "genericSalt": name,
        "rxcui": rxcui,
        "confidence": 0.8,
        "enrichmentSource": "rxnorm",
    }


async def _query_openfda(raw_query: str, timeout_s: float) -> Dict[str, Any]:
    clean = normalize_query_text(raw_query)
    params: Dict[str, Any] = {
        "search": f'openfda.brand_name:"{clean}" OR openfda.generic_name:"{clean}"',
        "limit": 1,
    }
    if OPENFDA_API_KEY:
        params["api_key"] = OPENFDA_API_KEY
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.fda.gov/drug/label.json", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"OpenFDA HTTP {resp.status_code}")
    results = (resp.json() or {}).get("results") or []
    if not results:
        raise ProviderHttpError(404, "No OpenFDA match found")
    openfda = results[0].get("openfda") or {}
    generic_list = openfda.get("generic_name") or openfda.get("substance_name") or []
    brand_list = openfda.get("brand_name") or []
    generic_name = generic_list[0] if generic_list else (brand_list[0] if brand_list else clean)
    return {
        "normalizedQuery": brand_list[0] if brand_list else generic_name,
        "genericSalt": generic_name,
        "confidence": 0.78,
        "enrichmentSource": "openfda",
    }


async def _query_ai_normalizer(raw_query: str, timeout_s: float) -> Dict[str, Any]:
    clean = normalize_query_text(raw_query)
    prompt = (
        "Fix spelling typos and identify ONLY the generic chemical salt name for this medicine query. "
        "Do NOT provide dosage, stock, prices, or prescriptions. "
        f'Return strict JSON: {{"normalizedQuery": "...", "genericSalt": "..."}}. Query: "{clean}"'
    )
    if GEMINI_API_KEY:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.post(
                "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent",
                params={"key": GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}]},
            )
        if resp.status_code >= 400:
            raise ProviderHttpError(resp.status_code, f"Gemini HTTP {resp.status_code}")
        text = (
            ((resp.json().get("candidates") or [{}])[0].get("content") or {}).get("parts") or [{}]
        )[0].get("text", "{}")
    elif OPENAI_API_KEY:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {OPENAI_API_KEY}"},
                json={
                    "model": "gpt-4o-mini",
                    "response_format": {"type": "json_object"},
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
        if resp.status_code >= 400:
            raise ProviderHttpError(resp.status_code, f"OpenAI HTTP {resp.status_code}")
        text = ((resp.json().get("choices") or [{}])[0].get("message") or {}).get("content", "{}")
    else:
        raise ProviderHttpError(404, "AI normalizer unconfigured")

    json_match = re.search(r"\{.*\}", text, flags=re.DOTALL)
    parsed = AiNormalizedQuery.model_validate_json(json_match.group(0) if json_match else text)
    return {
        "normalizedQuery": parsed.normalizedQuery,
        "genericSalt": parsed.genericSalt,
        "confidence": 0.7,
        "enrichmentSource": "ai_normalizer",
    }


async def enrich_medicine_query(
    raw_query: str,
    *,
    db: Optional[Session] = None,
    providers_override: Optional[List[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Run the 5-tier salt/synonym enrichment chain with 24h caching via with_fallback()."""
    clean = normalize_query_text(raw_query)
    if len(clean) < 2:
        return {
            "enrichment": {
                "normalizedQuery": clean,
                "genericSalt": None,
                "confidence": 0.0,
                "enrichmentSource": "none",
            },
            "meta": {
                "source": "live",
                "provider": "query_passthrough",
                "fallbackUsed": False,
                "attemptedProviders": [],
                "cached": False,
                "latencyMs": 0,
                "timestamp": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
            },
        }

    def _build_default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        async def _db_exec(_t: float) -> Dict[str, Any]:
            hit = match_catalog_db(clean, db)
            if not hit:
                raise ProviderHttpError(404, "No catalog match")
            return hit

        async def _map_exec(_t: float) -> Dict[str, Any]:
            hit = match_local_salt_map(clean)
            if not hit:
                raise ProviderHttpError(404, "No local salt map match")
            return hit

        return [
            ProviderSpec(
                name="medstash_db",
                is_configured=lambda: db is not None,
                execute=_db_exec,
                source="live",
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="local_salt_map",
                is_configured=lambda: True,
                execute=_map_exec,
                source="fallback_api",
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="rxnorm",
                is_configured=lambda: True,
                execute=lambda t: _query_rxnorm(clean, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=1,
                fallback_on_not_found=True,
                max_concurrency=4,
            ),
            ProviderSpec(
                name="openfda",
                is_configured=lambda: True,
                execute=lambda t: _query_openfda(clean, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=1,
                fallback_on_not_found=True,
                max_concurrency=4,
            ),
            ProviderSpec(
                name="ai_normalizer",
                is_configured=lambda: bool(GEMINI_API_KEY or OPENAI_API_KEY),
                execute=lambda t: _query_ai_normalizer(clean, t),
                source="fallback_api",
                timeout_seconds=4.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
        ]

    providers = providers_override if providers_override is not None else _build_default_providers()
    cache_key = None if providers_override is not None else f"enrich:med:{clean}"

    try:
        res = await with_fallback(
            providers,
            cache_key=cache_key,
            cache_ttl_seconds=ENRICHMENT_CACHE_TTL_SECONDS,
            fallback_on_not_found=True,
        )
        return {"enrichment": res.value, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "enrichment": {
                "normalizedQuery": clean,
                "genericSalt": None,
                "confidence": 0.0,
                "enrichmentSource": "none",
            },
            "meta": {
                "source": "live",
                "provider": "none",
                "fallbackUsed": True,
                "attemptedProviders": exc.attempted_providers,
                "cached": False,
                "latencyMs": 0,
                "timestamp": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
            },
        }
