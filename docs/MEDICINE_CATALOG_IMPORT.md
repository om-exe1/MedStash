# Master Medicine Catalog — Bulk Import Guide

MedStash keeps a **strict separation** between:
- **Master Reference Catalog (`medicines` table):** Brand name, normalized lookup key, generic salt, active ingredients, dosage form, strength, pack size, category, manufacturer, MRP reference, Rx flag, external IDs (`rxcui`, `open_fda_ndc`, `barcode`), source, and verification status. **No live pharmacy stock counts are stored here.**
- **Store Inventory (`pharmacy_stock` table):** Actual pharmacy-level units, counter selling price (₹), freshness timestamp, and availability status linked by `medicine_id`.

> **Stack Note:** MedStash uses **Python 3 / FastAPI / SQLAlchemy 2.0** (SQLite locally, PostgreSQL on Render/Supabase) rather than Node/Mongoose. All importer scripts use Python streaming I/O so multi-100 MB CSVs never load fully into memory.

---

## 1. Quick Starter Seed (64 Common Indian Reference Medicines)

Runs idempotently (safe to execute repeatedly — second run inserts `0` duplicates):

```bash
# Windows PowerShell (from repo root)
npm run seed:medicines

# Or directly with Python (Linux/macOS/Render shell)
python backend/scripts/seed_medicines.py
```

*(Note: `starter_medicines.json` is tagged `source: "starter_seed"` and is a starter reference set — not the entire Indian medicine market.)*

---

## 2. Import a Full Indian Medicine CSV / JSON / NDJSON Dataset

### Step A — Always Dry-Run First
```bash
npm run import:medicines -- --file ./data/A_Z_medicines_dataset_of_India.csv --dry-run --limit 20
```
Or directly with Python:
```bash
python backend/scripts/import_medicines.py --file ./data/medicines.csv --dry-run --limit 20
```

### Step B — Run Chunked Full Import
```bash
python backend/scripts/import_medicines.py --file ./data/medicines.csv --batch-size 500
```

### Supported CLI Flags
| Flag | Default | Description |
|---|---|---|
| `--file <path>` | *(required)* | Path to `.csv`, `.json`, or `.ndjson` / `.jsonl` dataset |
| `--dry-run` | `false` | Validates & prints 3 sample parsed records + counts without writing to DB |
| `--batch-size <n>` | `500` | Records committed per upsert batch (max `2000`) |
| `--limit <n>` | unlimited | Process at most `n` rows (great for smoke tests) |
| `--include-discontinued` | `false` | Include rows flagged `Is_discontinued=TRUE` (skipped by default) |

### Auto-Mapped Columns
The importer automatically accepts common Indian dataset column names:
- **Brand Name:** `name`, `product_name`, `brand_name`, `brandName`, `medicine_name`
- **Composition / Salt:** `short_composition1` + `short_composition2`, `salt_composition`, `generic_name`, `genericSalt`
- **Manufacturer:** `manufacturer_name`, `manufacturer`, `company`, `marketer`
- **Pack Size:** `pack_size_label`, `pack_size`, `packSize`, `packaging`
- **Reference Price (₹):** `price(₹)`, `mrp`, `mrpINR`, `price_inr`, `price`
- **Dosage Form:** `type`, `dosage_form`, `dosageForm`, `form`
- **Discontinued Flag:** `Is_discontinued`, `discontinued`
- **Rx Flag:** `rx_required`, `prescription_required`, `rxRequired` (defaults safely to `false` when absent)
- **External IDs:** `barcode`, `ean`, `gtin`, `rxcui`, `ndc`, `openFdaNdc`

---

## 3. Importing into Production PostgreSQL (Render / Supabase)

Set `DATABASE_URL` in your shell before running the command (never commit the URL):
```bash
DATABASE_URL="postgresql+psycopg://USER:PASS@HOST:5432/DBNAME?sslmode=require" \
  python backend/scripts/import_medicines.py --file ./data/medicines.csv --batch-size 500
```

Repeated runs are **idempotent** thanks to the unique `dedupe_key` (`normalizedName | strength | packSize | manufacturer`).
