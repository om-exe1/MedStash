"""Idempotent starter seed CLI for the Master Medicine Catalog (~64 common Indian reference medicines).

Usage:
  python backend/scripts/seed_medicines.py
"""

from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Dict

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy.orm import Session  # noqa: E402

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.models import Medicine  # noqa: E402
from app.services.catalog_utils import (  # noqa: E402
    build_dedupe_key,
    normalize_category,
    normalize_dosage_form,
    normalize_text,
    parse_active_ingredients,
    slugify,
)

STARTER_PATH = BACKEND_DIR / "app" / "data" / "starter_medicines.json"


def seed_starter_medicines(db: Session, *, json_path: Path = STARTER_PATH) -> Dict[str, int]:
    """Idempotently seed starter medicines into `medicines` without duplicating existing IDs or dedupeKeys."""
    payload = json.loads(json_path.read_text(encoding="utf-8"))
    rows = payload.get("medicines", []) if isinstance(payload, dict) else payload
    stats = {"processed": 0, "inserted": 0, "skipped": 0}

    existing_ids = {r[0] for r in db.query(Medicine.id).all()}
    existing_keys = {r[0] for r in db.query(Medicine.dedupe_key).filter(Medicine.dedupe_key.isnot(None)).all()}

    for item in rows:
        stats["processed"] += 1
        brand = str(item.get("brandName") or item.get("name") or "").strip()
        salt = str(item.get("genericSalt") or item.get("generic") or "").strip()
        if not brand or not salt:
            stats["skipped"] += 1
            continue

        strength = str(item.get("strength") or "").strip()
        pack_size = str(item.get("packSize") or "").strip() or None
        manufacturer = str(item.get("manufacturer") or "").strip() or None
        dedupe_key = build_dedupe_key(brand, strength, pack_size, manufacturer)
        med_id = str(item.get("id") or slugify(f"{brand}-{strength}")).strip()

        if med_id in existing_ids or dedupe_key in existing_keys:
            # Backfill missing catalog metadata on legacy seeded rows without overwriting stock/user edits
            if med_id in existing_ids:
                existing = db.query(Medicine).filter(Medicine.id == med_id).first()
                if existing:
                    changed = False
                    if not existing.normalized_name:
                        existing.normalized_name = normalize_text(existing.name)
                        changed = True
                    if not existing.dedupe_key and dedupe_key not in existing_keys:
                        existing.dedupe_key = dedupe_key
                        existing_keys.add(dedupe_key)
                        changed = True
                    if not existing.active_ingredients:
                        existing.active_ingredients = parse_active_ingredients(existing.generic)
                        changed = True
                    if not existing.pack_size and pack_size:
                        existing.pack_size = pack_size
                        changed = True
                    if not existing.manufacturer and manufacturer:
                        existing.manufacturer = manufacturer
                        changed = True
                    if changed:
                        db.flush()
            stats["skipped"] += 1
            continue

        dosage_form = normalize_dosage_form(item.get("dosageForm") or item.get("form"), brand)
        category = normalize_category(item.get("category"), salt)
        mrp = float(item.get("mrpINR") or item.get("basePrice") or 0.0)
        med = Medicine(
            id=med_id,
            name=brand,
            normalized_name=normalize_text(brand),
            generic=salt,
            active_ingredients=parse_active_ingredients(salt, item.get("activeIngredients")),
            form=dosage_form.capitalize() if dosage_form != "other" else "Other",
            strength=strength or "Standard",
            pack_size=pack_size,
            category=category,
            manufacturer=manufacturer,
            barcode=item.get("barcode"),
            rxcui=item.get("rxcui"),
            open_fda_ndc=item.get("openFdaNdc"),
            dedupe_key=dedupe_key,
            source="starter_seed",
            verified=True,
            usage_count=0,
            prescription_required=bool(item.get("rxRequired", False)),
            base_price=mrp if mrp > 0 else 1.0,
            description=str(item.get("description") or f"{brand} — {salt} ({strength or 'Standard'}). Reference catalog entry."),
            uses=item.get("uses") or [],
            dosage=str(item.get("dosage") or "Use only as directed by a licensed doctor or pharmacist."),
            side_effects=item.get("sideEffects") or [],
            storage=str(item.get("storage") or "Store below 25°C in a cool, dry place."),
            popular=bool(item.get("popular", False)),
        )
        db.add(med)
        existing_ids.add(med_id)
        existing_keys.add(dedupe_key)
        stats["inserted"] += 1

    db.commit()
    return stats


def main() -> int:
    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()
    with SessionLocal() as db:
        result = seed_starter_medicines(db)
    print(f"[seed:medicines] processed={result['processed']} inserted={result['inserted']} skipped={result['skipped']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
