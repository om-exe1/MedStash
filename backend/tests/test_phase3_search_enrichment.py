"""Phase 3 tests: typo-tolerant search, regex-safe escaping, substitutes disclaimer, and RxNorm/OpenFDA fallback."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase3_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase3.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Medicine, PharmacyStock  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.medicine_enrichment import (  # noqa: E402
    SUBSTITUTE_DISCLAIMER,
    enrich_medicine_query,
    match_local_salt_map,
    normalize_query_text,
)
from app.services.provider_orchestrator import ProviderHttpError, ProviderSpec  # noqa: E402

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
def _ensure_phase3_seed() -> None:
    with SessionLocal() as _db:
        seed_database(_db, include_demo=True)
        # Add a same-salt stocked alternative for substitutes testing
        if not _db.query(Medicine).filter(Medicine.id == "calpol-650").first():
            _db.add(
                Medicine(
                    id="calpol-650",
                    name="Calpol 650",
                    generic="Paracetamol",
                    form="Tablet",
                    strength="650 mg",
                    category="Pain relief",
                    prescription_required=False,
                    base_price=29.0,
                    description="Paracetamol 650 mg tablet for fever and pain.",
                    uses=["Fever reduction"],
                    dosage="As directed by doctor.",
                    side_effects=[],
                    storage="Cool dry place.",
                    popular=False,
                )
            )
            _db.flush()
        existing_stock = (
            _db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "calpol-650")
            .first()
        )
        if not existing_stock:
            _db.add(
                PharmacyStock(
                    pharmacy_id="xyz-pharmacy",
                    medicine_id="calpol-650",
                    status="Available",
                    quantity=30,
                    price=28.0,
                    last_updated="Just now",
                    inventory_verified=False,
                    inventory_verification_status="demo",
                    data_source="demo_seed",
                    update_source="demo_seed",
                    is_demo=True,
                )
            )
            _db.commit()
        elif existing_stock.price != 28.0 or existing_stock.quantity != 30:
            existing_stock.price = 28.0
            existing_stock.quantity = 30
            existing_stock.status = "Available"
            _db.commit()


_ensure_phase3_seed()

client = TestClient(app)


def test_search_dolo_and_typo_paracetmol():
    r1 = client.get("/api/medicines/search", params={"q": "dolo"})
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["ok"] is True
    names1 = [item["name"] for item in body1["data"]["items"]]
    assert "Dolo 650" in names1
    assert "source" in body1["meta"] and "provider" in body1["meta"] and "fallbackUsed" in body1["meta"]

    r2 = client.get("/api/medicines/search", params={"q": "paracetmol"})
    assert r2.status_code == 200
    body2 = r2.json()
    names2 = [item["name"] for item in body2["data"]["items"]]
    assert "Dolo 650" in names2
    assert (body2["data"]["enrichment"]["genericSalt"] or "").lower() == "paracetamol"


def test_search_handles_empty_one_char_and_regex_metachars():
    r_empty = client.get("/api/medicines/search", params={"q": ""})
    assert r_empty.status_code == 200
    assert r_empty.json()["data"]["total"] >= 8

    r_one = client.get("/api/medicines/search", params={"q": "d"})
    assert r_one.status_code == 200
    assert r_one.json()["ok"] is True

    r_regex = client.get("/api/medicines/search", params={"q": "[("})
    assert r_regex.status_code == 200
    assert normalize_query_text("[(*+?\\d") == "d"


def test_search_filters_sorting_and_pagination():
    r = client.get(
        "/api/medicines/search",
        params={"q": "", "inStock": "true", "maxPrice": 100, "sort": "price_asc", "page": 1, "limit": 3},
    )
    assert r.status_code == 200
    items = r.json()["data"]["items"]
    assert 1 <= len(items) <= 3
    prices = [x["availability"]["lowestPrice"] for x in items]
    assert all(p is not None and p <= 100 for p in prices)
    assert prices == sorted(prices)


def test_mocked_rxnorm_and_openfda_failure_falls_back_to_local_salt_map():
    async def fail_rxnorm(_t: float):
        raise ProviderHttpError(503, "rxnorm unavailable")

    async def fail_openfda(_t: float):
        raise ProviderHttpError(500, "openfda down")

    async def map_exec(_t: float):
        hit = match_local_salt_map("crocin")
        assert hit is not None
        return hit

    res = asyncio.run(
        enrich_medicine_query(
            "crocin",
            providers_override=[
                ProviderSpec(name="rxnorm", execute=fail_rxnorm, max_retries=0),
                ProviderSpec(name="openfda", execute=fail_openfda, max_retries=0),
                ProviderSpec(name="local_salt_map", execute=map_exec, source="fallback_api", max_retries=0),
            ],
        )
    )
    assert res["enrichment"]["enrichmentSource"] == "local_salt_map"
    assert res["enrichment"]["genericSalt"] == "Paracetamol"
    assert res["meta"]["provider"] == "local_salt_map"
    assert res["meta"]["fallbackUsed"] is True


def test_substitutes_returns_stocked_same_salt_with_mandatory_disclaimer():
    _ensure_phase3_seed()
    r = client.get("/api/medicines/dolo-650/substitutes", params={"sort": "price_asc"})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["data"]["disclaimer"] == SUBSTITUTE_DISCLAIMER
    subs = body["data"]["substitutes"]
    assert any(s["medicineId"] == "calpol-650" and s["price"] == 28.0 for s in subs)
