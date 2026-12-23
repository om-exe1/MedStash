"""Phase 5 tests: atomic stock mutations, negative stock & version guards, idempotent walk-in sales,
RBAC/IDOR isolation, live KPI aggregation, immutable audit actions, media & barcode helpers."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase5_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase5.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Medicine  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.pharmacy_helpers import lookup_barcode_with_fallback, upload_image_with_fallback  # noqa: E402
from app.services.provider_orchestrator import ProviderHttpError, ProviderSpec  # noqa: E402

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)
    dolo = _db.query(Medicine).filter(Medicine.id == "dolo-650").first()
    if dolo:
        dolo.barcode = "8901234567890"
        _db.commit()


def _register_owner(email: str, store_name: str, lat: float, lng: float):
    c = TestClient(app)
    r = c.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": f"Owner {store_name}",
            "email": email,
            "password": "Password123",
            "pharmacyName": store_name,
            "pharmacyAddress": f"Main Road {store_name}",
            "pharmacyArea": "Muradnagar",
            "lat": lat,
            "lng": lng,
        },
    )
    assert r.status_code == 201, r.text
    return c, r.json()["user"]["pharmacyId"]


def test_phase5_atomic_inventory_walkin_idempotency_idor_kpi_and_audit():
    owner_a, pharm_a = _register_owner("owner_a@phase5.test", "Alpha Chemist", 28.7848, 77.5036)
    owner_b, pharm_b = _register_owner("owner_b@phase5.test", "Beta Chemist", 28.7852, 77.5040)
    patient = TestClient(app)
    assert patient.post("/api/auth/demo-login", json={"role": "patient"}).status_code == 200

    # 1. ADD_MEDICINE (initial publish) sets isDemo=False on real pharmacy
    add = owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"quantity": 10, "price": 32.0, "status": "Available"},
    )
    assert add.status_code == 200
    assert add.json()["isDemo"] is False
    v1 = add.json()["version"]

    # 2. Negative stock, negative price, and over-decrement rejected
    assert (
        owner_a.put(
            f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
            json={"quantity": -5, "price": 32.0},
        ).status_code
        == 422
    )
    assert (
        owner_a.put(
            f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
            json={"quantity": 10, "price": -10.0},
        ).status_code
        == 422
    )
    assert (
        owner_a.put(
            f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
            json={"delta": -50},
        ).status_code
        == 409
    )

    # 3. Price change & optimistic concurrency version check
    price_upd = owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"price": 35.0, "expectedVersion": v1},
    )
    assert price_upd.status_code == 200
    v2 = price_upd.json()["version"]
    assert v2 == v1 + 1

    stale = owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"delta": 2, "expectedVersion": v1},
    )
    assert stale.status_code == 409

    # 4. Atomic negative delta (-3) -> 7 remaining
    dec = owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"delta": -3},
    )
    assert dec.status_code == 200
    assert dec.json()["quantity"] == 7

    # 5. Pharmacy B attempting to mutate Pharmacy A -> 403 (IDOR protection)
    assert (
        owner_b.put(
            f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
            json={"quantity": 99, "price": 1.0},
        ).status_code
        == 403
    )
    assert (
        owner_b.post(
            f"/api/pharmacies/{pharm_a}/walk-in-sales",
            headers={"Idempotency-Key": "idor-key-1"},
            json={"medicineId": "dolo-650", "quantity": 1},
        ).status_code
        == 403
    )
    assert owner_b.get(f"/api/pharmacies/{pharm_a}/audit-history").status_code == 403

    # 6. Walk-in sale requires Idempotency-Key header
    assert (
        owner_a.post(
            f"/api/pharmacies/{pharm_a}/walk-in-sales",
            json={"medicineId": "dolo-650", "quantity": 2},
        ).status_code
        == 400
    )

    # 7. Duplicate Idempotency-Key walk-in sale MUST deduct stock ONCE (7 -> 5)
    s1 = owner_a.post(
        f"/api/pharmacies/{pharm_a}/walk-in-sales",
        headers={"Idempotency-Key": "wks-idem-abc123"},
        json={"medicineId": "dolo-650", "quantity": 2, "paymentMethod": "upi"},
    )
    assert s1.status_code == 201
    assert s1.json()["totalPrice"] == 70.0
    assert s1.json()["idempotentReplay"] is False

    s2 = owner_a.post(
        f"/api/pharmacies/{pharm_a}/walk-in-sales",
        headers={"Idempotency-Key": "wks-idem-abc123"},
        json={"medicineId": "dolo-650", "quantity": 2, "paymentMethod": "upi"},
    )
    assert s2.status_code == 201
    assert s2.json()["receiptCode"] == s1.json()["receiptCode"]
    assert s2.json()["idempotentReplay"] is True

    after_sale = owner_a.get(f"/api/pharmacies/{pharm_a}").json()
    assert after_sale["inventory"]["dolo-650"]["quantity"] == 5

    # 8. Patient creates a hold of 2 units (2 * 35 = INR 70 receivable); stock drops to 3 (<= lowStockThreshold 5)
    hold = patient.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": pharm_a,
            "quantity": 2,
            "patientName": "KPI Patient",
        },
    )
    assert hold.status_code == 201

    kpi = owner_a.get("/api/analytics/summary").json()
    assert kpi["inventoryCount"] == 1
    assert kpi["activeHoldsCount"] == 1
    assert kpi["receivableValueINR"] == 70.0
    assert kpi["lowStockAlertsCount"] == 1
    assert kpi["lowStockThreshold"] == 5

    # 9. Immutable audit ledger tracks canonical actions & requestId
    audit_all = owner_a.get(f"/api/pharmacies/{pharm_a}/audit-history").json()
    actions = {row["action"] for row in audit_all}
    assert {"ADD_MEDICINE", "PRICE_CHANGE", "STOCK_ADJUST", "WALK_IN_SALE"}.issubset(actions)
    assert all(row.get("requestId") for row in audit_all if row["action"] != "HOLD_CREATED")

    audit_sales = owner_a.get(
        f"/api/pharmacies/{pharm_a}/audit-history",
        params={"action": "WALK_IN_SALE", "page": 1, "limit": 10},
    ).json()
    assert len(audit_sales) == 1

    # 10. Mark out sets quantity to 0 and records MARK_OUT
    mark_out = owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"markOut": True},
    )
    assert mark_out.status_code == 200
    assert mark_out.json()["quantity"] == 0
    assert mark_out.json()["status"] == "Out of stock"

    # 11. Barcode helper hits local DB index & falls back cleanly on missing
    with SessionLocal() as _db:
        dolo = _db.query(Medicine).filter(Medicine.id == "dolo-650").first()
        assert dolo is not None
        dolo.barcode = "8901234567890"
        _db.commit()
    bc_hit = owner_a.get(f"/api/pharmacies/barcode/8901234567890")
    assert bc_hit.status_code == 200
    assert bc_hit.json()["data"]["medicineId"] == "dolo-650"

    async def fail_ndc(_t: float):
        raise ProviderHttpError(503, "openfda down")

    bc_miss = asyncio.run(
        lookup_barcode_with_fallback(
            "0000000000000",
            providers_override=[ProviderSpec(name="openfda_ndc", execute=fail_ndc, max_retries=0)],
        )
    )
    assert bc_miss["result"]["found"] is False
    assert bc_miss["result"]["manualEntryRequired"] is True

    # 12. Media upload helper rejects cleanly (503) when unconfigured (no ephemeral disk writes)
    up_res = asyncio.run(
        upload_image_with_fallback(
            b"\x89PNG\r\n\x1a\nfake",
            filename="logo.png",
            content_type="image/png",
            providers_override=[],
        )
    )
    assert up_res["uploaded"] is False
