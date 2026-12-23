"""Phase 6 tests: race condition on last 1 unit, double-cancel, HMAC QR tamper rejection,
invalid transitions, Layer 1 lazy expiry & Layer 3 cron webhook, ETag/304 polling, and SSE ticket auth."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
import tempfile

from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase6_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["HOLD_SWEEPER_ENABLED"] = "false"
os.environ["CRON_SECRET"] = "test-cron-secret-phase6"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase6.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Reservation  # noqa: E402
from app.routers import holds as holds_router  # noqa: E402
from app.seed import seed_database  # noqa: E402

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)


def _register_owner(email: str, store_name: str):
    c = TestClient(app)
    r = c.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": f"Owner {store_name}",
            "email": email,
            "password": "Password123",
            "pharmacyName": store_name,
            "pharmacyAddress": f"Sector 10, {store_name}",
            "pharmacyArea": "Muradnagar",
            "lat": 28.7848,
            "lng": 77.5036,
        },
    )
    assert r.status_code == 201, r.text
    return c, r.json()["user"]["pharmacyId"]


def _register_patient(email: str, name: str):
    c = TestClient(app)
    r = c.post(
        "/api/auth/register",
        json={"role": "patient", "name": name, "email": email, "password": "Password123"},
    )
    assert r.status_code == 201, r.text
    return c


def test_phase6_race_condition_last_unit_and_double_cancel(monkeypatch):
    owner, pharm_id = _register_owner("owner_race@phase6.test", "Race Chemist")
    p1 = _register_patient("p1_race@phase6.test", "Patient One")
    p2 = _register_patient("p2_race@phase6.test", "Patient Two")

    # Reject OSM unverified & demo stores
    assert (
        p1.post("/api/holds", json={"medicineId": "dolo-650", "pharmacyId": "osm-node-123", "quantity": 1}).status_code
        == 400
    )
    assert (
        p1.post("/api/holds", json={"medicineId": "dolo-650", "pharmacyId": "xyz-pharmacy", "quantity": 1}).status_code
        == 400
    )

    # Stock EXACTLY 1 unit
    upd = owner.put(
        f"/api/pharmacies/{pharm_id}/inventory/dolo-650",
        json={"quantity": 1, "price": 30.0, "status": "Available"},
    )
    assert upd.status_code == 200

    # Force email notification failure to verify holds NEVER fail when notification providers are down
    async def broken_email(*_args, **_kwargs):
        raise RuntimeError("SMTP down")

    monkeypatch.setattr(holds_router, "send_email_with_fallback", broken_email)

    # Two parallel holds competing for the LAST 1 unit -> exactly ONE 201, ONE 409!
    def place_hold(client: TestClient, key: str):
        return client.post(
            "/api/holds",
            headers={"Idempotency-Key": key},
            json={"medicineId": "dolo-650", "pharmacyId": pharm_id, "quantity": 1},
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(place_hold, p1, "race-k1")
        f2 = pool.submit(place_hold, p2, "race-k2")
        r1, r2 = f1.result(), f2.result()

    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [201, 409], f"Expected [201, 409], got {statuses} ({r1.text} | {r2.text})"

    winner_client, winner_hold = (p1, r1.json()["data"]) if r1.status_code == 201 else (p2, r2.json()["data"])
    hold_id = winner_hold["id"]

    # Double-cancel -> first returns 200, second returns 409, stock restored ONCE (back to 1, NOT 2!)
    c1 = winner_client.post(f"/api/holds/{hold_id}/cancel")
    assert c1.status_code == 200
    assert c1.json()["data"]["status"] == "CANCELLED"

    c2 = winner_client.post(f"/api/holds/{hold_id}/cancel")
    assert c2.status_code == 409

    stock_after = owner.get(f"/api/pharmacies/{pharm_id}").json()["inventory"]["dolo-650"]["quantity"]
    assert stock_after == 1


def test_phase6_qr_hmac_handover_expiry_layers_etag_and_stream_ticket(monkeypatch):
    monkeypatch.setattr(holds_router, "CRON_SECRET", "test-cron-secret-phase6")
    monkeypatch.setattr(holds_router, "HOLD_MAX_ACTIVE_PER_PATIENT", 2)

    owner, pharm_id = _register_owner("owner_qr@phase6.test", "QR Chemist")
    patient = _register_patient("p_qr@phase6.test", "QR Patient")

    assert (
        owner.put(
            f"/api/pharmacies/{pharm_id}/inventory/dolo-650",
            json={"quantity": 10, "price": 40.0, "status": "Available"},
        ).status_code
        == 200
    )

    # Create Hold #1
    h1 = patient.post(
        "/api/holds",
        headers={"Idempotency-Key": "qr-hold-1"},
        json={"medicineId": "dolo-650", "pharmacyId": pharm_id, "quantity": 2},
    )
    assert h1.status_code == 201
    hold1 = h1.json()["data"]
    assert hold1["totalReceivableINR"] == 80.0
    assert hold1["qrPayload"].startswith("MSHOLD:")

    # Idempotent replay returns same hold without double deduction
    h1_replay = patient.post(
        "/api/holds",
        headers={"Idempotency-Key": "qr-hold-1"},
        json={"medicineId": "dolo-650", "pharmacyId": pharm_id, "quantity": 2},
    )
    assert h1_replay.status_code == 201
    assert h1_replay.json()["data"]["id"] == hold1["id"]
    assert h1_replay.json()["data"]["idempotentReplay"] is True

    # Tampered HMAC QR signature rejected with 400
    bad_qr = hold1["qrPayload"][:-4] + "0000"
    bad_ho = owner.post(f"/api/holds/{hold1['id']}/handover", json={"codeOrQrPayload": bad_qr})
    assert bad_ho.status_code == 400

    # Valid polling fallback returns ETag & supports 304 Not Modified
    poll1 = owner.get("/api/pharmacy/holds", params={"status": "PENDING"})
    assert poll1.status_code == 200
    etag = poll1.headers.get("etag")
    assert etag
    poll2 = owner.get("/api/pharmacy/holds", params={"status": "PENDING"}, headers={"If-None-Match": etag})
    assert poll2.status_code == 304

    # Stream ticket issued cleanly; tampered ticket rejected with 401
    ticket_resp = owner.post("/api/pharmacy/holds/stream-ticket")
    assert ticket_resp.status_code == 200
    assert ticket_resp.json()["data"]["ticket"]
    assert owner.get("/api/pharmacy/holds/stream", params={"ticket": "bad|ticket|1|abc"}).status_code == 401

    # Valid signed QR hands over cleanly -> cancelling HANDED_OVER returns 409
    good_ho = owner.post(f"/api/holds/{hold1['id']}/handover", json={"codeOrQrPayload": hold1["qrPayload"]})
    assert good_ho.status_code == 200
    assert good_ho.json()["data"]["status"] == "HANDED_OVER"
    assert patient.post(f"/api/holds/{hold1['id']}/cancel").status_code == 409

    # Create Hold #2 (2 units -> stock goes 8 -> 6), force expiry, verify Layer 1 lazy reconcile restores to 8
    h2 = patient.post("/api/holds", json={"medicineId": "dolo-650", "pharmacyId": pharm_id, "quantity": 2})
    assert h2.status_code == 201
    h2_id = h2.json()["data"]["id"]
    with SessionLocal() as db:
        row = db.query(Reservation).filter(Reservation.id == h2_id).first()
        row.expires_at_dt = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()

    kpi = owner.get("/api/analytics/summary").json()
    assert kpi["activeHoldsCount"] == 0
    assert owner.get(f"/api/pharmacies/{pharm_id}").json()["inventory"]["dolo-650"]["quantity"] == 8

    # Create Hold #3 (3 units -> stock 8 -> 5), force expiry, verify Layer 3 cron webhook
    h3 = patient.post("/api/holds", json={"medicineId": "dolo-650", "pharmacyId": pharm_id, "quantity": 3})
    assert h3.status_code == 201
    h3_id = h3.json()["data"]["id"]
    with SessionLocal() as db:
        row = db.query(Reservation).filter(Reservation.id == h3_id).first()
        row.expires_at_dt = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()

    # Wrong/missing CRON_SECRET rejected with 401
    assert owner.post("/api/internal/sweep-expired-holds").status_code == 401
    assert owner.post("/api/internal/sweep-expired-holds", headers={"X-Cron-Secret": "wrong"}).status_code == 401

    sweep = owner.post(
        "/api/internal/sweep-expired-holds",
        headers={"X-Cron-Secret": "test-cron-secret-phase6"},
    )
    assert sweep.status_code == 200
    assert sweep.json()["data"]["expiredHolds"] >= 1
    assert owner.get(f"/api/pharmacies/{pharm_id}").json()["inventory"]["dolo-650"]["quantity"] == 8
