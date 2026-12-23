"""Memory-safe chunked bulk importer for large Indian medicine CSV / JSON / NDJSON datasets.

Streams CSV and NDJSON line-by-line (never loads multi-100MB CSVs entirely into RAM),
auto-maps common Indian dataset columns, skips discontinued rows by default, and performs
idempotent batch upserts keyed by `dedupe_key`.

Usage:
  python backend/scripts/import_medicines.py --file path/to/medicines.csv --dry-run
  python backend/scripts/import_medicines.py --file path/to/medicines.csv --batch-size 500
  python backend/scripts/import_medicines.py --file path/to/medicines.ndjson --limit 200
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
import signal
import sys
from typing import Any, Dict, Generator, Iterable, List, Optional, Tuple
import uuid

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.models import Medicine  # noqa: E402
from app.services.catalog_utils import (  # noqa: E402
    build_dedupe_key,
    extract_strength_from_text,
    normalize_boolean,
    normalize_category,
    normalize_dosage_form,
    normalize_text,
    parse_active_ingredients,
    parse_price_inr,
    slugify,
)

_STOP_REQUESTED = False


def _handle_sigint(_signum, _frame):
    global _STOP_REQUESTED
    _STOP_REQUESTED = True
    print("\n[import:medicines] Interrupt received — finishing current batch and exiting cleanly...", flush=True)


def _pick(row: Dict[str, Any], *keys: str) -> Any:
    lower_map = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
    for key in keys:
        val = lower_map.get(key.lower())
        if val is not None and str(val).strip() != "":
            return val
    return None


def map_raw_row(row: Dict[str, Any], *, include_discontinued: bool = False) -> Tuple[Optional[Dict[str, Any]], str]:
    """Map an arbitrary CSV/JSON medicine row into a normalized catalog dict.

    Returns (mapped_dict, status) where status is 'ok' | 'discontinued' | 'malformed'.
    """
    discontinued_raw = _pick(row, "is_discontinued", "discontinued", "isDiscontinued")
    if discontinued_raw is not None and not include_discontinued and normalize_boolean(discontinued_raw, False):
        return None, "discontinued"

    brand_raw = _pick(row, "brandName", "brand_name", "product_name", "name", "medicine_name", "title")
    if not brand_raw:
        return None, "malformed"
    brand = str(brand_raw).strip()
    if len(brand) < 2:
        return None, "malformed"

    salt1 = _pick(row, "short_composition1", "composition1", "active_ingredient")
    salt2 = _pick(row, "short_composition2", "composition2")
    if salt1:
        parts = [str(salt1).strip()]
        if salt2 and str(salt2).strip():
            parts.append(str(salt2).strip())
        generic_salt = " + ".join(parts)
    else:
        generic_salt = str(
            _pick(row, "genericSalt", "salt_composition", "generic_name", "generic", "composition", "salt") or ""
        ).strip()

    if not generic_salt:
        generic_salt = brand

    manufacturer_raw = _pick(row, "manufacturer_name", "manufacturer", "company", "marketer", "mfg")
    manufacturer = str(manufacturer_raw).strip()[:160] if manufacturer_raw else None

    pack_raw = _pick(row, "pack_size_label", "pack_size", "packSize", "packaging")
    pack_size = str(pack_raw).strip()[:80] if pack_raw else None

    strength_raw = _pick(row, "strength", "dose")
    strength = (
        str(strength_raw).strip()[:80]
        if strength_raw
        else (extract_strength_from_text(generic_salt) or extract_strength_from_text(brand) or "Standard")
    )

    form_raw = _pick(row, "dosageForm", "dosage_form", "form", "type")
    dosage_form = normalize_dosage_form(str(form_raw) if form_raw else None, f"{brand} {pack_size or ''}")

    category_raw = _pick(row, "category", "therapeutic_class", "class")
    category = normalize_category(str(category_raw) if category_raw else None, generic_salt)

    price_raw = _pick(row, "mrpINR", "mrp", "price(₹)", "price_inr", "price", "basePrice", "base_price")
    mrp = parse_price_inr(price_raw)
    if mrp is None or mrp <= 0:
        mrp = 0.0

    rx_raw = _pick(row, "rxRequired", "rx_required", "prescriptionRequired", "prescription_required", "schedule")
    rx_required = normalize_boolean(rx_raw, default=False)

    barcode_raw = _pick(row, "barcode", "ean", "gtin")
    barcode = str(barcode_raw).strip()[:80] if barcode_raw else None
    rxcui_raw = _pick(row, "rxcui")
    rxcui = str(rxcui_raw).strip()[:40] if rxcui_raw else None
    ndc_raw = _pick(row, "openFdaNdc", "ndc", "product_ndc")
    ndc = str(ndc_raw).strip()[:40] if ndc_raw else None

    dedupe_key = build_dedupe_key(brand, strength, pack_size, manufacturer)
    return (
        {
            "brandName": brand[:160],
            "normalizedName": normalize_text(brand)[:160],
            "genericSalt": generic_salt[:240],
            "activeIngredients": parse_active_ingredients(generic_salt),
            "dosageForm": dosage_form,
            "strength": strength,
            "packSize": pack_size,
            "category": category[:60],
            "manufacturer": manufacturer,
            "mrpINR": mrp,
            "rxRequired": rx_required,
            "barcode": barcode,
            "rxcui": rxcui,
            "openFdaNdc": ndc,
            "dedupeKey": dedupe_key,
        },
        "ok",
    )


def iter_dataset_rows(file_path: Path) -> Generator[Dict[str, Any], None, None]:
    suffix = file_path.suffix.lower()
    if suffix == ".csv":
        with file_path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                yield row
    elif suffix in (".ndjson", ".jsonl"):
        with file_path.open("r", encoding="utf-8-sig") as fh:
            for line in fh:
                s = line.strip()
                if not s:
                    continue
                obj = json.loads(s)
                if isinstance(obj, dict):
                    yield obj
    elif suffix == ".json":
        with file_path.open("r", encoding="utf-8-sig") as fh:
            data = json.load(fh)
        rows = data.get("medicines", data.get("items", [])) if isinstance(data, dict) else data
        if isinstance(rows, list):
            for row in rows:
                if isinstance(row, dict):
                    yield row
    else:
        raise ValueError(f"Unsupported file format '{suffix}'. Use .csv, .json, or .ndjson.")


def _upsert_batch(db, batch: List[Dict[str, Any]]) -> Tuple[int, int]:
    """Idempotently upsert a batch keyed by dedupe_key. Returns (inserted, updated)."""
    if not batch:
        return 0, 0
    # Deduplicate inside the batch first
    deduped: Dict[str, Dict[str, Any]] = {}
    for item in batch:
        deduped[item["dedupeKey"]] = item

    keys = list(deduped.keys())
    existing_rows = db.query(Medicine).filter(Medicine.dedupe_key.in_(keys)).all()
    existing_by_key = {row.dedupe_key: row for row in existing_rows}

    inserted = 0
    updated = 0
    for key, doc in deduped.items():
        if key in existing_by_key:
            row = existing_by_key[key]
            # Fill missing metadata only without resetting pharmacy usageCount or verified flags
            row.generic = doc["genericSalt"] or row.generic
            row.active_ingredients = doc["activeIngredients"] or row.active_ingredients
            if doc["mrpINR"] and doc["mrpINR"] > 0:
                row.base_price = doc["mrpINR"]
            if doc["packSize"] and not row.pack_size:
                row.pack_size = doc["packSize"]
            if doc["manufacturer"] and not row.manufacturer:
                row.manufacturer = doc["manufacturer"]
            updated += 1
        else:
            med_id = slugify(key, max_len=100)
            if db.query(Medicine.id).filter(Medicine.id == med_id).first():
                med_id = f"{med_id[:88]}-{uuid.uuid4().hex[:8]}"
            db.add(
                Medicine(
                    id=med_id,
                    name=doc["brandName"],
                    normalized_name=doc["normalizedName"],
                    generic=doc["genericSalt"],
                    active_ingredients=doc["activeIngredients"],
                    form=doc["dosageForm"].capitalize() if doc["dosageForm"] != "other" else "Other",
                    strength=doc["strength"],
                    pack_size=doc["packSize"],
                    category=doc["category"],
                    manufacturer=doc["manufacturer"],
                    barcode=doc["barcode"],
                    rxcui=doc["rxcui"],
                    open_fda_ndc=doc["openFdaNdc"],
                    dedupe_key=key,
                    source="dataset_import",
                    verified=True,
                    usage_count=0,
                    prescription_required=doc["rxRequired"],
                    base_price=doc["mrpINR"] if doc["mrpINR"] > 0 else 1.0,
                    description=f"{doc['brandName']} — {doc['genericSalt']} ({doc['strength']}). Reference catalog entry.",
                    uses=[],
                    dosage="Use only as directed by a licensed doctor or pharmacist.",
                    side_effects=[],
                    storage="Store below 25°C in a cool, dry place.",
                    popular=False,
                )
            )
            inserted += 1

    db.commit()
    return inserted, updated


def run_import(
    file_path: Path,
    *,
    dry_run: bool = False,
    batch_size: int = 500,
    limit: Optional[int] = None,
    include_discontinued: bool = False,
    rows_override: Optional[Iterable[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    stats: Dict[str, Any] = {
        "processed": 0,
        "inserted": 0,
        "updated": 0,
        "skippedDiscontinued": 0,
        "malformed": 0,
        "samples": [],
        "dryRun": dry_run,
    }
    batch: List[Dict[str, Any]] = []
    source_iter = rows_override if rows_override is not None else iter_dataset_rows(file_path)

    db = None
    try:
        if not dry_run:
            Base.metadata.create_all(bind=engine)
            ensure_schema_updates()
            db = SessionLocal()

        for raw_row in source_iter:
            if _STOP_REQUESTED:
                break
            if limit is not None and stats["processed"] >= limit:
                break
            stats["processed"] += 1
            try:
                mapped, row_status = map_raw_row(raw_row, include_discontinued=include_discontinued)
            except Exception:
                stats["malformed"] += 1
                continue

            if row_status == "discontinued":
                stats["skippedDiscontinued"] += 1
                continue
            if row_status != "ok" or mapped is None:
                stats["malformed"] += 1
                continue

            if len(stats["samples"]) < 3:
                stats["samples"].append(mapped)

            if dry_run:
                stats["inserted"] += 1
                continue

            batch.append(mapped)
            if len(batch) >= max(1, batch_size):
                ins, upd = _upsert_batch(db, batch)
                stats["inserted"] += ins
                stats["updated"] += upd
                batch.clear()
                print(
                    f"[import:medicines] progress processed={stats['processed']} "
                    f"inserted={stats['inserted']} updated={stats['updated']} "
                    f"skipped={stats['skippedDiscontinued']} malformed={stats['malformed']}",
                    flush=True,
                )

        if not dry_run and batch and db is not None:
            ins, upd = _upsert_batch(db, batch)
            stats["inserted"] += ins
            stats["updated"] += upd
            batch.clear()
    finally:
        if db is not None:
            db.close()

    return stats


def main() -> int:
    signal.signal(signal.SIGINT, _handle_sigint)
    parser = argparse.ArgumentParser(description="Chunked MedStash Master Medicine Catalog importer")
    parser.add_argument("--file", required=True, help="Path to .csv, .json, or .ndjson medicine dataset")
    parser.add_argument("--dry-run", action="store_true", help="Validate and print samples without writing to DB")
    parser.add_argument("--batch-size", type=int, default=500, help="Records per DB upsert batch (default: 500)")
    parser.add_argument("--limit", type=int, default=None, help="Optional max rows to process")
    parser.add_argument("--include-discontinued", action="store_true", help="Include rows flagged Is_discontinued=TRUE")
    args = parser.parse_args()

    target = Path(args.file)
    if not target.exists():
        print(f"[import:medicines] ERROR: file not found: {target}", file=sys.stderr)
        return 1

    res = run_import(
        target,
        dry_run=args.dry_run,
        batch_size=max(1, min(args.batch_size, 2000)),
        limit=args.limit,
        include_discontinued=args.include_discontinued,
    )
    mode_label = "DRY RUN" if res["dryRun"] else "IMPORT"
    print(
        f"[import:medicines] {mode_label} DONE | processed={res['processed']} "
        f"inserted={res['inserted']} updated={res['updated']} "
        f"skipped_discontinued={res['skippedDiscontinued']} malformed={res['malformed']}"
    )
    if res["samples"]:
        print("[import:medicines] Sample parsed records:")
        print(json.dumps(res["samples"], indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
