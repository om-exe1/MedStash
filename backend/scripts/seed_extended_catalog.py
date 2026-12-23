"""Fast, idempotent loader for the 12,000-medicine Indian reference catalog pack.

Loads `backend/app/data/indian_catalog_12k.ndjson.gz` (curated from the public
junioralive/Indian-Medicine-Dataset CSV; active/non-discontinued rows only, zero
fabricated stock counts) using bulk dialect-native INSERT ... ON CONFLICT DO NOTHING
so 12,000 rows load in ~1–2 seconds and repeated runs insert 0 duplicates.

Usage:
  python backend/scripts/seed_extended_catalog.py
  python backend/scripts/seed_extended_catalog.py --force
"""

from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path
import sys
import time
from typing import Any, Dict, List

from sqlalchemy import func
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.models import Medicine  # noqa: E402
from app.services.catalog_utils import (  # noqa: E402
    build_dedupe_key,
    display_dosage_form,
    normalize_text,
    parse_active_ingredients,
    slugify,
)

PACK_PATH = BACKEND_DIR / "app" / "data" / "indian_catalog_12k.ndjson.gz"
DEFAULT_MIN_THRESHOLD = 10000
BATCH_SIZE = 1000


def _bulk_insert_ignore(db: Session, rows: List[Dict[str, Any]]) -> int:
    if not rows:
        return 0
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect_name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        stmt = pg_insert(Medicine.__table__).values(rows).on_conflict_do_nothing()
    else:
        from sqlalchemy.dialects.sqlite import insert as sqlite_insert

        stmt = sqlite_insert(Medicine.__table__).values(rows).on_conflict_do_nothing()
    res = db.execute(stmt)
    return int(res.rowcount or 0) if (res.rowcount is not None and res.rowcount >= 0) else 0


def seed_extended_catalog(
    db: Session,
    *,
    pack_path: Path = PACK_PATH,
    min_threshold: int = DEFAULT_MIN_THRESHOLD,
    limit: int | None = None,
    force: bool = False,
) -> Dict[str, Any]:
    """Load the 12,000-medicine reference pack idempotently if total count is below threshold."""
    started = time.perf_counter()
    before_count = int(db.query(func.count(Medicine.id)).scalar() or 0)
    if not force and limit is None and before_count >= min_threshold:
        return {
            "skipped": True,
            "reason": "already_populated",
            "beforeCount": before_count,
            "afterCount": before_count,
            "inserted": 0,
            "elapsedMs": int((time.perf_counter() - started) * 1000),
        }

    if not pack_path.exists():
        return {
            "skipped": True,
            "reason": "pack_missing",
            "beforeCount": before_count,
            "afterCount": before_count,
            "inserted": 0,
            "elapsedMs": int((time.perf_counter() - started) * 1000),
        }

    existing_keys = {
        r[0]
        for r in db.query(Medicine.dedupe_key).filter(Medicine.dedupe_key.isnot(None)).all()
    }
    existing_ids = {r[0] for r in db.query(Medicine.id).all()}

    processed = 0
    batch: List[Dict[str, Any]] = []
    inserted_total = 0

    with gzip.open(pack_path, "rt", encoding="utf-8") as gz:
        for line in gz:
            line = line.strip()
            if not line:
                continue
            if limit is not None and processed >= limit:
                break
            raw = json.loads(line)
            brand = str(raw.get("b") or "").strip()[:160]
            salt = str(raw.get("s") or brand).strip()[:240]
            if len(brand) < 2:
                continue
            strength = str(raw.get("st") or "Standard").strip()[:80]
            pack_size = str(raw.get("p") or "").strip()[:80] or None
            manufacturer = str(raw.get("m") or "").strip()[:160] or None
            dform = str(raw.get("f") or "other").strip().lower()
            category = str(raw.get("c") or "Other").strip()[:64]
            mrp = float(raw.get("mrp") or 0.0)
            dedupe_key = build_dedupe_key(brand, strength, pack_size, manufacturer)

            processed += 1
            if dedupe_key in existing_keys:
                continue

            base_slug = slugify(f"in-{brand}-{strength}", max_len=86)
            med_id = base_slug
            suffix = 1
            while med_id in existing_ids:
                suffix += 1
                med_id = f"{base_slug[:78]}-{suffix}"
            existing_ids.add(med_id)
            existing_keys.add(dedupe_key)

            batch.append(
                {
                    "id": med_id,
                    "name": brand,
                    "normalized_name": normalize_text(brand),
                    "generic": salt,
                    "active_ingredients": parse_active_ingredients(salt),
                    "form": display_dosage_form(dform),
                    "strength": strength,
                    "pack_size": pack_size,
                    "category": category,
                    "manufacturer": manufacturer,
                    "barcode": None,
                    "rxcui": None,
                    "open_fda_ndc": None,
                    "dedupe_key": dedupe_key,
                    "source": "dataset_import",
                    "verified": False,
                    "usage_count": 0,
                    "prescription_required": False,
                    "base_price": mrp if mrp > 0 else 0.0,
                    "description": f"{brand} ({strength}) — {salt}. Reference catalog entry; verify exact formulation with a licensed pharmacist.",
                    "uses": [],
                    "dosage": "Confirm formulation, strength, and dosage with a licensed pharmacist or doctor.",
                    "side_effects": [],
                    "storage": "Follow manufacturer label instructions.",
                    "popular": False,
                }
            )

            if len(batch) >= BATCH_SIZE:
                inserted_total += _bulk_insert_ignore(db, batch)
                db.commit()
                batch.clear()

    if batch:
        inserted_total += _bulk_insert_ignore(db, batch)
        db.commit()
        batch.clear()

    after_count = int(db.query(func.count(Medicine.id)).scalar() or 0)
    try:
        from app.services.cache import cache

        cache.delete("catalog:categories:v1")
    except Exception:
        pass

    return {
        "skipped": False,
        "processed": processed,
        "beforeCount": before_count,
        "afterCount": after_count,
        "inserted": max(inserted_total, after_count - before_count),
        "elapsedMs": int((time.perf_counter() - started) * 1000),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed 12,000+ Indian reference medicines idempotently.")
    parser.add_argument("--force", action="store_true", help="Scan pack even if catalog already has 10,000+ rows.")
    parser.add_argument("--limit", type=int, default=None, help="Limit number of rows to process.")
    args = parser.parse_args()

    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()
    db = SessionLocal()
    try:
        result = seed_extended_catalog(db, limit=args.limit, force=args.force)
        print(f"[seed:catalog-12k] {json.dumps(result)}", flush=True)
    finally:
        db.close()


if __name__ == "__main__":
    main()
