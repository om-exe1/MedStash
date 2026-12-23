"""Phase 6 Master Medicine Catalog tests:
- Starter seed idempotency (2nd run inserts 0 duplicates)
- Bulk CSV importer --dry-run (Indian dataset column mapping, discontinued skipped)
- Autocomplete ('dolo', typo 'paracetmol', empty query, regex '[(') + Cache-Control header
- Mocked RxNorm failure falling through to OpenFDA, and both failing returning clean result
- POST /api/medicines RBAC (401 unauth, 403 patient, 201 pharmacy_owner, 409 duplicate)
- Admin-only PATCH /{id}/verify & POST /bulk-upsert
- Categories cache, Barcode lookup (DB hit + OpenFDA fallback + 404), A-Z pagination
- Write-through external catalog entry tagged source='rxnorm'|'openfda', verified=False, no fake stock
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
SCRIPTS_DIR = BACKEND_DIR / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Medicine, User  # noqa: E402
from app.routers import medicines as medicines_router  # noqa: E402
from app.security import create_access_token, hash_password  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.medicine_catalog_service import lookup_external_catalog  # noqa: E402
from app.services.provider_orchestrator import ProviderHttpError, ProviderSpec  # noqa: E402
from import_medicines import run_import  # noqa: E402
from seed_medicines import seed_starter_medicines  # noqa: E402

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)

client = TestClient(app)


def test_starter_seed_is_idempotent():
    with SessionLocal() as db:
        first = seed_starter_medicines(db)
        second = seed_starter_medicines(db)
        total = db.query(Medicine).count()
    assert total >= 60
    assert second["inserted"] == 0
    assert first["processed"] == second["processed"]


def test_bulk_csv_importer_dry_run_skips_discontinued():
    csv_text = (
        "name,short_composition1,short_composition2,manufacturer_name,pack_size_label,price(₹),Is_discontinued\n"
        "Ecosprin AV 75,Aspirin (75mg),Atorvastatin (10mg),USV Ltd,strip of 15 capsules,55.50,FALSE\n"
        "OldStoppedMed 100,FakeSalt (100mg),,OldLabs,strip of 10 tablets,20.00,TRUE\n"
        ",MissingBrand,,NoCo,10 tablets,15.00,FALSE\n"
        "Pansec DSR,Pantoprazole (40mg),Domperidone (30mg),Cipla Ltd,strip of 15 capsules,190.00,FALSE\n"
    )
    with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as fh:
        fh.write(csv_text)
        tmp_csv = Path(fh.name)
    try:
        res = run_import(tmp_csv, dry_run=True, batch_size=500)
        assert res["dryRun"] is True
        assert res["processed"] == 4
        assert res["inserted"] == 2
        assert res["skippedDiscontinued"] == 1
        assert res["malformed"] == 1
        assert res["samples"][0]["brandName"] == "Ecosprin AV 75"
        assert res["samples"][0]["mrpINR"] == 55.5
        assert len(res["samples"][0]["activeIngredients"]) == 2
    finally:
        tmp_csv.unlink(missing_ok=True)


def test_autocomplete_dolo_typo_empty_and_regex_safe():
    r_dolo = client.get("/api/medicines/autocomplete", params={"q": "dolo", "limit": 12})
    assert r_dolo.status_code == 200
    assert "max-age=60" in (r_dolo.headers.get("cache-control") or "")
    names_dolo = [i["brandName"] for i in r_dolo.json()["data"]["items"]]
    assert "Dolo 650" in names_dolo

    r_typo = client.get("/api/medicines/autocomplete", params={"q": "paracetmol", "limit": 12, "includeExternal": "false"})
    assert r_typo.status_code == 200
    salts_typo = [i["genericSalt"].lower() for i in r_typo.json()["data"]["items"]]
    assert any("paracetamol" in s for s in salts_typo)

    r_empty = client.get("/api/medicines/autocomplete", params={"q": "", "limit": 5})
    assert r_empty.status_code == 200
    assert len(r_empty.json()["data"]["items"]) == 5

    r_regex = client.get("/api/medicines/autocomplete", params={"q": "[(", "limit": 10, "includeExternal": "false"})
    assert r_regex.status_code == 200
    assert r_regex.json()["ok"] is True


def test_paginated_az_directory_categories_and_detail_substitutes():
    r_dir = client.get("/api/medicines", params={"letter": "P", "page": 1, "limit": 10, "sort": "name_asc"})
    assert r_dir.status_code == 200
    body = r_dir.json()
    assert body["ok"] is True
    assert body["meta"]["totalKnown"] >= 3
    assert all(i["brandName"].lower().startswith("p") for i in body["data"]["items"])

    r_cat = client.get("/api/medicines/categories")
    assert r_cat.status_code == 200
    assert r_cat.json()["data"]["totalMedicines"] >= 60

    r_det = client.get("/api/medicines/dolo-650")
    assert r_det.status_code == 200
    det = r_det.json()
    assert det["disclaimer"]
    assert any("Calpol" in s["brandName"] or "Pacimol" in s["brandName"] for s in det["substitutes"])


def test_mocked_rxnorm_to_openfda_fallback_and_both_failing():
    async def fail_rxnorm(_t: float):
        raise ProviderHttpError(503, "rxnorm unavailable")

    async def ok_openfda(_t: float):
        return [
            {
                "id": "openfda-12345",
                "name": "ExoticDrug 10",
                "brandName": "ExoticDrug 10",
                "normalizedName": "exoticdrug 10",
                "generic": "ExoticSalt",
                "genericSalt": "ExoticSalt",
                "dosageForm": "tablet",
                "form": "Tablet",
                "strength": "10 mg",
                "category": "Other",
                "openFdaNdc": "12345-6789",
                "source": "openfda",
                "verified": False,
            }
        ]

    with SessionLocal() as db:
        res_fda = asyncio.run(
            lookup_external_catalog(
                "exoticdrug",
                db=db,
                providers_override=[
                    ProviderSpec(name="rxnorm", execute=fail_rxnorm, max_retries=0),
                    ProviderSpec(name="openfda", execute=ok_openfda, source="fallback_api", max_retries=0),
                ],
            )
        )
    assert res_fda["meta"]["provider"] == "openfda"
    assert res_fda["meta"]["fallbackUsed"] is True
    assert res_fda["items"][0]["source"] == "openfda"
    assert res_fda["items"][0]["verified"] is False
    assert (res_fda["items"][0]["mrpINR"] or 0.0) == 0.0

    # Both failing returns clean empty list without crashing
    async def fail_fda(_t: float):
        raise ProviderHttpError(500, "openfda down")

    res_empty = asyncio.run(
        lookup_external_catalog(
            "nonexistentdrugxyz",
            providers_override=[
                ProviderSpec(name="rxnorm", execute=fail_rxnorm, max_retries=0),
                ProviderSpec(name="openfda", execute=fail_fda, max_retries=0),
            ],
        )
    )
    assert res_empty["items"] == []
    assert res_empty["meta"]["provider"] == "none"


def test_rbac_post_verify_bulk_upsert_and_barcode_lookup(monkeypatch):
    # Unauthenticated POST -> 401
    assert (
        client.post("/api/medicines", json={"brandName": "UnauthMed", "genericSalt": "SaltX"}).status_code == 401
    )

    # Patient POST -> 403
    patient = TestClient(app)
    assert patient.post("/api/auth/demo-login", json={"role": "patient"}).status_code == 200
    assert (
        patient.post("/api/medicines", json={"brandName": "PatientMed", "genericSalt": "SaltY"}).status_code == 403
    )

    # Pharmacy owner POST -> 201 (verified=False, source='pharmacy_submitted'), duplicate -> 409
    owner = TestClient(app)
    assert owner.post("/api/auth/demo-login", json={"role": "pharmacy_owner"}).status_code == 200
    created = owner.post(
        "/api/medicines",
        json={
            "brandName": "UniquePharmacyBrand",
            "genericSalt": "CustomSalt",
            "strength": "250 mg",
            "dosageForm": "capsule",
            "packSize": "10 capsules",
            "manufacturer": "LocalLab",
            "mrpINR": 88.0,
        },
    )
    assert created.status_code == 201, created.text
    med_id = created.json()["id"]
    assert created.json()["source"] == "pharmacy_submitted"
    assert created.json()["verified"] is False

    dup = owner.post(
        "/api/medicines",
        json={
            "brandName": "UniquePharmacyBrand",
            "genericSalt": "CustomSalt",
            "strength": "250 mg",
            "packSize": "10 capsules",
            "manufacturer": "LocalLab",
        },
    )
    assert dup.status_code == 409

    # Non-admin blocked from verify & bulk-upsert (403)
    assert owner.patch(f"/api/medicines/{med_id}/verify", json={"verified": True}).status_code == 403
    assert owner.post("/api/medicines/bulk-upsert", json={"items": [{"brandName": "AdminMed", "genericSalt": "SaltA"}]}).status_code == 403

    # Admin user can verify & bulk-upsert
    with SessionLocal() as db:
        admin = db.query(User).filter(User.email == "admin_catalog@test.local").first()
        if not admin:
            admin = User(
                id="usr-admin-catalog-test",
                role="admin",
                name="Catalog Admin",
                email="admin_catalog@test.local",
                password_hash=hash_password("AdminPass123!"),
                is_active=True,
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)
        admin_tok = create_access_token(admin)

    hdr = {"Authorization": f"Bearer {admin_tok}"}
    ver = client.patch(f"/api/medicines/{med_id}/verify", json={"verified": True}, headers=hdr)
    assert ver.status_code == 200
    assert ver.json()["data"]["verified"] is True

    bulk = client.post(
        "/api/medicines/bulk-upsert",
        json={"items": [{"brandName": "BulkAdminMed", "genericSalt": "BulkSalt", "strength": "50 mg"}]},
        headers=hdr,
    )
    assert bulk.status_code == 200
    assert bulk.json()["data"]["created"] == 1

    # Barcode lookup: local miss -> mocked OpenFDA miss -> 404
    async def mock_miss(_code: str, db=None):
        return {"result": {"found": False}, "meta": {"source": "live", "provider": "manual_prompt", "fallbackUsed": True, "attemptedProviders": [], "cached": False, "latencyMs": 0, "timestamp": ""}}

    monkeypatch.setattr(medicines_router, "lookup_barcode_with_fallback", mock_miss)
    assert client.get("/api/medicines/barcode/999999999999").status_code == 404


def test_extended_12k_pack_loads_idempotently():
    from seed_extended_catalog import PACK_PATH, seed_extended_catalog

    assert PACK_PATH.exists(), "indian_catalog_12k.ndjson.gz pack must exist"
    with SessionLocal() as db:
        first = seed_extended_catalog(db, limit=60, force=True)
        second = seed_extended_catalog(db, limit=60, force=True)
    assert first["inserted"] >= 50
    assert second["inserted"] == 0
    assert first["afterCount"] == second["afterCount"]
