"""Optional Phase 5 helpers: cloud image upload failover & barcode lookup chain.

Never writes permanent user uploads to ephemeral local/Render disk.
"""

from __future__ import annotations

import base64
import hashlib
import logging
import re
import time
from typing import Any, Dict, List, Optional, Sequence
import uuid

import httpx
from sqlalchemy.orm import Session

from ..config import (
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
    CLOUDINARY_CLOUD_NAME,
    OPENFDA_API_KEY,
    S3_ACCESS_KEY_ID,
    S3_BUCKET,
    S3_ENDPOINT_URL,
    S3_PUBLIC_BASE_URL,
    S3_SECRET_ACCESS_KEY,
)
from ..models import Medicine
from .provider_orchestrator import (
    AllProvidersFailedError,
    ProviderHttpError,
    ProviderSpec,
    with_fallback,
)

logger = logging.getLogger("medstash.pharmacy_helpers")

ALLOWED_IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
_BARCODE_CLEAN_RE = re.compile(r"[^0-9A-Za-z-]+")


async def _upload_cloudinary(
    content_bytes: bytes,
    filename: str,
    content_type: str,
    timeout_s: float,
) -> Dict[str, Any]:
    ts = str(int(time.time()))
    folder = "medstash/stores"
    sig_payload = f"folder={folder}&timestamp={ts}{CLOUDINARY_API_SECRET}"
    signature = hashlib.sha1(sig_payload.encode("utf-8")).hexdigest()
    b64 = base64.b64encode(content_bytes).decode("ascii")
    data_uri = f"data:{content_type};base64,{b64}"

    url = f"https://api.cloudinary.com/v1_1/{CLOUDINARY_CLOUD_NAME}/image/upload"
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            url,
            data={
                "file": data_uri,
                "folder": folder,
                "timestamp": ts,
                "api_key": CLOUDINARY_API_KEY,
                "signature": signature,
            },
        )
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"Cloudinary HTTP {resp.status_code}")
    payload = resp.json() or {}
    return {
        "url": payload.get("secure_url") or payload.get("url"),
        "publicId": payload.get("public_id"),
        "provider": "cloudinary",
        "filename": filename,
    }


async def _upload_s3_compatible(
    content_bytes: bytes,
    filename: str,
    content_type: str,
    timeout_s: float,
) -> Dict[str, Any]:
    # Lightweight presigned-free endpoint check: requires pre-configured HTTP PUT gateway or R2 worker.
    # For production SigV4 S3/R2 buckets without boto3 installed, fail cleanly rather than corrupting disk.
    if not (S3_ENDPOINT_URL and S3_BUCKET and S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY):
        raise ProviderHttpError(503, "S3/R2 storage not configured")
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    object_key = f"medstash/{uuid.uuid4().hex}.{ext}"
    if S3_PUBLIC_BASE_URL:
        target_url = f"{S3_ENDPOINT_URL.rstrip('/')}/{S3_BUCKET}/{object_key}"
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.put(
                target_url,
                content=content_bytes,
                headers={"Content-Type": content_type},
            )
        if resp.status_code >= 400:
            raise ProviderHttpError(resp.status_code, f"S3/R2 HTTP {resp.status_code}")
        return {
            "url": f"{S3_PUBLIC_BASE_URL.rstrip('/')}/{object_key}",
            "publicId": object_key,
            "provider": "s3_r2",
            "filename": filename,
        }
    raise ProviderHttpError(503, "S3_PUBLIC_BASE_URL not configured for direct upload")


async def upload_image_with_fallback(
    content_bytes: bytes,
    *,
    filename: str,
    content_type: str,
    providers_override: Optional[Sequence[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Validate and upload image via Cloudinary -> S3/R2; reject cleanly if no cloud store succeeds."""
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise ValueError("Unsupported image type. Allowed: image/jpeg, image/png, image/webp.")
    if not content_bytes or len(content_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image must be non-empty and at most 5 MB.")

    def _default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        return [
            ProviderSpec(
                name="cloudinary",
                is_configured=lambda: bool(CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET),
                execute=lambda t: _upload_cloudinary(content_bytes, filename, content_type, t),
                source="live",
                timeout_seconds=8.0,
                max_retries=1,
            ),
            ProviderSpec(
                name="s3_r2",
                is_configured=lambda: bool(S3_ENDPOINT_URL and S3_BUCKET and S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY),
                execute=lambda t: _upload_s3_compatible(content_bytes, filename, content_type, t),
                source="fallback_api",
                timeout_seconds=8.0,
                max_retries=0,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    try:
        res = await with_fallback(providers, fallback_on_not_found=False)
        return {"uploaded": True, "asset": res.value, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "uploaded": False,
            "asset": None,
            "message": "No cloud media storage is currently configured or available. Please use a placeholder or retry later.",
            "meta": {
                "source": "live",
                "provider": "none",
                "fallbackUsed": True,
                "attemptedProviders": exc.attempted_providers,
                "cached": False,
                "latencyMs": 0,
            },
        }


async def _lookup_openfda_ndc(barcode: str, timeout_s: float) -> Dict[str, Any]:
    params: Dict[str, Any] = {"search": f'product_ndc:"{barcode}" OR package_ndc:"{barcode}"', "limit": 1}
    if OPENFDA_API_KEY:
        params["api_key"] = OPENFDA_API_KEY
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.get("https://api.fda.gov/drug/ndc.json", params=params)
    if resp.status_code >= 400:
        raise ProviderHttpError(resp.status_code, f"OpenFDA NDC HTTP {resp.status_code}")
    results = (resp.json() or {}).get("results") or []
    if not results:
        raise ProviderHttpError(404, "Barcode not found in OpenFDA NDC")
    r0 = results[0]
    ingredients = r0.get("active_ingredients") or []
    generic = ingredients[0].get("name") if ingredients else r0.get("generic_name")
    strength = ingredients[0].get("strength") if ingredients else ""
    return {
        "found": True,
        "barcode": barcode,
        "name": r0.get("brand_name") or generic or barcode,
        "generic": generic or "",
        "strength": strength or "",
        "form": r0.get("dosage_form") or "Tablet",
        "source": "openfda_ndc",
    }


async def lookup_barcode_with_fallback(
    raw_barcode: str,
    *,
    db: Optional[Session] = None,
    providers_override: Optional[Sequence[ProviderSpec[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Lookup barcode via local DB index -> OpenFDA NDC -> manual entry prompt."""
    clean = _BARCODE_CLEAN_RE.sub("", (raw_barcode or "").strip())
    if not clean:
        raise ValueError("Barcode cannot be empty.")

    def _default_providers() -> List[ProviderSpec[Dict[str, Any]]]:
        async def _db_exec(_t: float) -> Dict[str, Any]:
            if db is None:
                raise ProviderHttpError(404, "No DB session")
            med = db.query(Medicine).filter(Medicine.barcode == clean).first()
            if not med:
                raise ProviderHttpError(404, "Barcode not found in local catalog")
            return {
                "found": True,
                "barcode": clean,
                "medicineId": med.id,
                "name": med.name,
                "generic": med.generic,
                "strength": med.strength,
                "form": med.form,
                "source": "medstash_db",
            }

        return [
            ProviderSpec(
                name="medstash_barcode_db",
                is_configured=lambda: db is not None,
                execute=_db_exec,
                source="live",
                max_retries=0,
                fallback_on_not_found=True,
            ),
            ProviderSpec(
                name="openfda_ndc",
                is_configured=lambda: True,
                execute=lambda t: _lookup_openfda_ndc(clean, t),
                source="fallback_api",
                timeout_seconds=3.5,
                max_retries=0,
                fallback_on_not_found=True,
            ),
        ]

    providers = providers_override if providers_override is not None else _default_providers()
    try:
        res = await with_fallback(providers, fallback_on_not_found=True)
        return {"result": res.value, "meta": res.meta}
    except AllProvidersFailedError as exc:
        return {
            "result": {
                "found": False,
                "barcode": clean,
                "manualEntryRequired": True,
                "message": "Barcode not found in catalog or OpenFDA NDC. Please enter medicine details manually.",
            },
            "meta": {
                "source": "live",
                "provider": "manual_prompt",
                "fallbackUsed": True,
                "attemptedProviders": exc.attempted_providers,
                "cached": False,
                "latencyMs": 0,
            },
        }
