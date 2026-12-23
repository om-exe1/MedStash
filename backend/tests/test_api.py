import os
import sys
import tempfile
from datetime import timedelta
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

# Isolate tests from the workspace medstash.db before importing app modules
_TEST_TMP_DIR = tempfile.mkdtemp(prefix="medstash_test_")
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TEST_TMP_DIR, "test_medstash.db")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import COOKIE_NAME  # noqa: E402
from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Pharmacy, PharmacyStock, User  # noqa: E402
from app.security import create_access_token, hash_password  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()

    with SessionLocal() as db:
        seed_database(db, include_demo=True)

    with TestClient(app) as test_client:
        yield test_client, SessionLocal


def _new_client() -> TestClient:
    return TestClient(app)


def test_successful_login_cookie_and_invalid_password(client):
    test_client, SessionFactory = client

    # Create a real patient account via /register
    reg = test_client.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Real Patient",
            "email": "realpatient@example.com",
            "password": "Password123",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["tokenType"] == "cookie"
    assert "accessToken" not in reg.json()
    assert COOKIE_NAME in reg.cookies

    # Verify bcrypt password hash stored in DB (not plaintext)
    with SessionFactory() as db:
        db_user = db.query(User).filter(User.email == "realpatient@example.com").first()
        assert db_user is not None
        assert db_user.password_hash != "Password123"
        assert db_user.password_hash.startswith("$2")

    # Wrong password returns 401
    bad_pw = test_client.post(
        "/api/auth/login",
        json={"email": "realpatient@example.com", "password": "WrongPassword1"},
    )
    assert bad_pw.status_code == 401

    # Arbitrary email does not fall back to any existing role/user
    unknown = test_client.post(
        "/api/auth/login",
        json={"email": "unknown@example.com", "password": "Password123"},
    )
    assert unknown.status_code == 401

    # Successful login sets HttpOnly cookie and authenticates /api/auth/me
    fresh = _new_client()
    ok = fresh.post(
        "/api/auth/login",
        json={"email": "realpatient@example.com", "password": "Password123"},
    )
    assert ok.status_code == 200
    assert "httponly" in ok.headers.get("set-cookie", "").lower()
    me = fresh.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "realpatient@example.com"
    assert me.json()["role"] == "patient"


def test_expired_invalid_and_revoked_tokens(client):
    test_client, SessionFactory = client

    with SessionFactory() as db:
        user = db.query(User).filter(User.email == "rajesh@xyzpharmacy.com").first()
        expired_token = create_access_token(user, expires_delta=timedelta(minutes=-5))
        valid_token = create_access_token(user)

    # Expired token rejected with 401
    expired_res = test_client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert expired_res.status_code == 401
    assert "expired" in expired_res.json()["detail"].lower()

    # Invalid/tampered token rejected with 401
    invalid_res = test_client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer not.a.valid.jwt"},
    )
    assert invalid_res.status_code == 401

    # Valid token works before logout
    ok_res = test_client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {valid_token}"},
    )
    assert ok_res.status_code == 200

    # Logout revokes jti server-side so token cannot be reused
    logout_res = test_client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {valid_token}"},
    )
    assert logout_res.status_code == 200

    reused_res = test_client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {valid_token}"},
    )
    assert reused_res.status_code == 401


def test_patient_vs_pharmacy_owner_access_and_isolation(client):
    test_client, SessionFactory = client

    # Unauthenticated requests rejected with 401
    assert test_client.get("/api/reservations").status_code == 401
    assert test_client.get("/api/reservations/verify/RES-19782").status_code == 401
    assert test_client.get("/api/analytics/summary").status_code == 401
    assert test_client.get("/api/notifications").status_code == 401
    assert (
        test_client.put(
            "/api/pharmacies/xyz-pharmacy/inventory/dolo-650",
            json={"quantity": 10, "price": 30},
        ).status_code
        == 401
    )

    # Patient session
    patient_client = _new_client()
    p_reg = patient_client.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Alice Patient",
            "email": "alice@example.com",
            "password": "Password123",
        },
    )
    assert p_reg.status_code == 201

    # Patient blocked from pharmacy-owner operations (403)
    assert patient_client.get("/api/reservations/verify/RES-19782").status_code == 403
    assert patient_client.get("/api/analytics/summary").status_code == 403
    assert (
        patient_client.put(
            "/api/pharmacies/xyz-pharmacy/inventory/dolo-650",
            json={"quantity": 10, "price": 30},
        ).status_code
        == 403
    )
    assert (
        patient_client.post(
            "/api/medicines",
            json={"name": "TestMed", "generic": "TestSalt", "basePrice": 20},
        ).status_code
        == 403
    )
    # Patient sees only their own reservations (initially empty)
    assert patient_client.get("/api/reservations").json() == []

    # Pharmacy owner session linked to their own newly created pharmacy
    owner_client = _new_client()
    o_reg = owner_client.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Owner One",
            "email": "owner1@example.com",
            "password": "Password123",
            "pharmacyName": "City Care Pharmacy",
            "pharmacyAddress": "10 MG Road",
            "pharmacyArea": "MG Road",
            "pharmacyPhone": "+91 80 1111 2222",
            "lat": 12.975,
            "lng": 77.606,
        },
    )
    assert o_reg.status_code == 201
    owner_pharm_id = o_reg.json()["user"]["pharmacyId"]
    assert owner_pharm_id is not None

    # Owner cannot modify another pharmacy's inventory
    assert (
        owner_client.put(
            "/api/pharmacies/xyz-pharmacy/inventory/dolo-650",
            json={"quantity": 99, "price": 10},
        ).status_code
        == 403
    )

    # Owner can update their own pharmacy's inventory
    own_stock = owner_client.put(
        f"/api/pharmacies/{owner_pharm_id}/inventory/dolo-650",
        json={"quantity": 10, "price": 32.0},
    )
    assert own_stock.status_code == 200
    assert own_stock.json()["quantity"] == 10

    # Patient reserves 3 units from City Care Pharmacy
    hold = patient_client.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": owner_pharm_id,
            "quantity": 3,
            "patientName": "Alice Patient",
            "timeSlot": "Today within 2 hours",
        },
    )
    assert hold.status_code == 201
    hold_id = hold.json()["id"]
    hold_code = hold.json()["code"]

    # Owner verifies exact pickup code and dispenses
    assert owner_client.get("/api/reservations/verify/RES").status_code == 404
    verified = owner_client.get(f"/api/reservations/verify/{hold_code}")
    assert verified.status_code == 200
    assert verified.json()["id"] == hold_id

    # Patient cannot mark Picked Up (403)
    assert (
        patient_client.patch(
            f"/api/reservations/{hold_id}/status",
            json={"status": "Picked Up"},
        ).status_code
        == 403
    )

    # Owner marks Picked Up -> succeeds; post-pickup cancel fails (400)
    assert (
        owner_client.patch(
            f"/api/reservations/{hold_id}/status",
            json={"status": "Picked Up"},
        ).status_code
        == 200
    )
    assert (
        owner_client.patch(
            f"/api/reservations/{hold_id}/status",
            json={"status": "Cancelled"},
        ).status_code
        == 400
    )


def test_demo_login_disabled_in_production(client, monkeypatch):
    test_client, _ = client
    from app.routers import auth as auth_router

    # In dev, demo login works and sets a real HttpOnly cookie
    dev_client = _new_client()
    dev_res = dev_client.post("/api/auth/demo-login", json={"role": "patient"})
    assert dev_res.status_code == 200
    assert dev_res.json()["user"]["email"] == "patient@medstash.local"
    assert dev_client.get("/api/auth/me").status_code == 200

    # In production, demo login must be strictly blocked (403)
    monkeypatch.setattr(auth_router, "IS_PRODUCTION", True)
    prod_res = test_client.post("/api/auth/demo-login", json={"role": "pharmacy_owner"})
    assert prod_res.status_code == 403


def test_nearby_pharmacies_is_read_only_and_osm_accuracy(client, monkeypatch):
    test_client, SessionFactory = client

    with SessionFactory() as db:
        before_count = db.query(Pharmacy).count()
        before_stock_count = db.query(PharmacyStock).count()

    # Empty remote coordinates return [] with zero DB writes
    res = test_client.get("/api/pharmacies/nearby?lat=0.0&lng=0.0&radius=5.0&include_osm=false")
    assert res.status_code == 200
    assert res.json() == []

    # Indiranagar with include_osm=false returns the 5 demo stores
    res_near = test_client.get("/api/pharmacies/nearby?lat=12.9735&lng=77.6420&radius=5.0&include_osm=false")
    assert res_near.status_code == 200
    stores = res_near.json()
    assert len(stores) == 5
    for p in stores:
        assert p["isDemo"] is True
        assert p["verified"] is False
        assert p["verificationStatus"] == "demo"
        assert p["rating"] is None
        assert p["phone"] is None

    # Genuine OSM discovery preserves unverified locations with empty inventory and 0 DB writes
    from app.routers import pharmacies as pharmacies_router
    from app.schemas import Coordinates, PharmacySchema

    async def fake_osm_fetch(lat: float, lng: float, radius_km: float):
        return [
            PharmacySchema(
                id="osm-node-999999",
                name="Neighborhood Chemist",
                address="12 Station Road",
                area="Central",
                distance=0.4,
                distanceText="0.4 km away",
                rating=None,
                reviewsCount=None,
                ratingSource=None,
                verified=False,
                verificationStatus="unverified",
                inventoryVerified=False,
                openStatus=None,
                phone=None,
                coordinates=Coordinates(x=50.0, y=50.0),
                lat=lat + 0.001,
                lng=lng + 0.001,
                dataSource="openstreetmap",
                isDemo=False,
                lastUpdatedAt=None,
                inventory={},
            )
        ]

    monkeypatch.setattr(pharmacies_router, "_fetch_osm_pharmacies", fake_osm_fetch)
    osm_res = test_client.get("/api/pharmacies/nearby?lat=28.6139&lng=77.2090&radius=5.0&include_demo=false&include_osm=true")
    assert osm_res.status_code == 200
    nearby_list = osm_res.json()
    assert len(nearby_list) == 1
    assert nearby_list[0]["verified"] is False
    assert nearby_list[0]["inventory"] == {}

    with SessionFactory() as db:
        assert db.query(Pharmacy).count() == before_count
        assert db.query(PharmacyStock).count() == before_stock_count


def test_reservation_transactional_integrity_idempotency_and_concurrency(client):
    from concurrent.futures import ThreadPoolExecutor

    _test_client, SessionFactory = client
    patient_client = _new_client()
    patient_client.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Bob Patient",
            "email": "bob@example.com",
            "password": "Password123",
        },
    )

    # 1. Invalid quantities (0, -1, >10) rejected with 422
    for bad_qty in (0, -2, 11):
        bad = patient_client.post(
            "/api/reservations",
            json={
                "medicineId": "volini-gel",
                "pharmacyId": "xyz-pharmacy",
                "quantity": bad_qty,
                "patientName": "Bob Patient",
                "timeSlot": "Today within 2 hours",
            },
        )
        assert bad.status_code == 422

    # 2. Missing inventory (remove stock row for pan-40 at lifecare-meds) returns 404
    with SessionFactory() as db:
        db.query(PharmacyStock).filter(
            PharmacyStock.pharmacy_id == "lifecare-meds",
            PharmacyStock.medicine_id == "pan-40",
        ).delete()
        db.commit()

    missing_inv = patient_client.post(
        "/api/reservations",
        json={
            "medicineId": "pan-40",
            "pharmacyId": "lifecare-meds",
            "quantity": 1,
            "patientName": "Bob Patient",
            "timeSlot": "Today within 2 hours",
        },
    )
    assert missing_inv.status_code == 404
    assert "not stocked" in missing_inv.json()["detail"].lower()

    # 3. Insufficient stock (volini-gel at xyz-pharmacy has quantity=3) returns 409 with exact message
    over_res = patient_client.post(
        "/api/reservations",
        json={
            "medicineId": "volini-gel",
            "pharmacyId": "xyz-pharmacy",
            "quantity": 5,
            "patientName": "Bob Patient",
            "timeSlot": "Today within 2 hours",
        },
    )
    assert over_res.status_code == 409
    assert "3 unit" in over_res.json()["detail"]

    # 4. Duplicate submission with same Idempotency-Key creates only 1 reservation and decrements stock once
    idem_key = "idem-test-duplicate-12345678"
    payload = {
        "medicineId": "volini-gel",
        "pharmacyId": "xyz-pharmacy",
        "quantity": 2,
        "unitPrice": 1.0,  # tampered field must be ignored
        "patientName": "Bob Patient",
        "timeSlot": "Today within 2 hours",
    }
    first_res = patient_client.post("/api/reservations", json=payload, headers={"Idempotency-Key": idem_key})
    dup_res = patient_client.post("/api/reservations", json=payload, headers={"Idempotency-Key": idem_key})
    assert first_res.status_code == 201
    assert dup_res.status_code == 201
    created = first_res.json()
    assert dup_res.json()["id"] == created["id"]
    assert dup_res.json()["code"] == created["code"]
    assert created["unitPrice"] == 140.0
    assert created["totalPrice"] == 280.0

    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "volini-gel")
            .first()
        )
        assert st.quantity == 1  # decremented once from 3 -> 1

    # 5. Cancellation restores stock once; repeated cancellation fails (400) and never double-restores
    cancel = patient_client.patch(
        f"/api/reservations/{created['id']}/status",
        json={"status": "Cancelled"},
    )
    assert cancel.status_code == 200
    assert cancel.json()["status"] == "Cancelled"

    repeated_cancel = patient_client.patch(
        f"/api/reservations/{created['id']}/status",
        json={"status": "Cancelled"},
    )
    assert repeated_cancel.status_code == 400

    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "volini-gel")
            .first()
        )
        assert st.quantity == 3  # restored back to 3 exactly once

    # 6. Concurrent reservation attempts: 5 threads race for 2 units (quantity=2 each -> only 1 can succeed)
    # Set volini-gel quantity at xyz-pharmacy to 2
    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "volini-gel")
            .first()
        )
        st.quantity = 2
        st.status = "Low stock"
        db.commit()

    def attempt_concurrent_reserve(idx: int):
        c = _new_client()
        c.post(
            "/api/auth/login",
            json={"email": "bob@example.com", "password": "Password123"},
        )
        return c.post(
            "/api/reservations",
            json={
                "medicineId": "volini-gel",
                "pharmacyId": "xyz-pharmacy",
                "quantity": 2,
                "patientName": f"Concurrent {idx}",
                "timeSlot": "Today within 2 hours",
            },
            headers={"Idempotency-Key": f"concurrent-key-{idx}-abcdef"},
        )

    with ThreadPoolExecutor(max_workers=5) as pool:
        responses = list(pool.map(attempt_concurrent_reserve, range(5)))

    successes = [r for r in responses if r.status_code == 201]
    conflicts = [r for r in responses if r.status_code == 409]
    assert len(successes) == 1
    assert len(conflicts) == 4

    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "volini-gel")
            .first()
        )
        assert st.quantity == 0
        assert st.status == "Out of stock"

    # 7. Concurrent repeated cancellation on the winning reservation restores stock exactly once
    winner_id = successes[0].json()["id"]

    def attempt_concurrent_cancel(_idx: int):
        c = _new_client()
        c.post(
            "/api/auth/login",
            json={"email": "bob@example.com", "password": "Password123"},
        )
        return c.patch(
            f"/api/reservations/{winner_id}/status",
            json={"status": "Cancelled"},
        )

    with ThreadPoolExecutor(max_workers=4) as pool:
        cancel_responses = list(pool.map(attempt_concurrent_cancel, range(4)))

    cancel_ok = [r for r in cancel_responses if r.status_code == 200]
    cancel_rejected = [r for r in cancel_responses if r.status_code in (400, 409)]
    assert len(cancel_ok) == 1
    assert len(cancel_rejected) == 3

    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == "xyz-pharmacy", PharmacyStock.medicine_id == "volini-gel")
            .first()
        )
        assert st.quantity == 2
        assert st.status == "Low stock"


def test_api_health_and_error_contracts(client):
    test_client, _ = client

    # Health endpoint reports demo flags cleanly
    health = test_client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "online"
    assert body["demoMode"] is True
    assert body["demoLoginEnabled"] is True

    # 401 when accessing protected route without auth cookie
    unauth = test_client.get("/api/reservations")
    assert unauth.status_code == 401
    assert isinstance(unauth.json()["detail"], str)

    # 403 when patient attempts pharmacy-owner endpoint
    test_client.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Contract Patient",
            "email": "contractpatient@example.com",
            "password": "Password123",
        },
    )
    forbidden = test_client.get("/api/analytics/summary")
    assert forbidden.status_code == 403
    assert isinstance(forbidden.json()["detail"], str)

    # 404 returns structured JSON detail
    not_found = test_client.get("/api/pharmacies/nonexistent-pharmacy-id")
    assert not_found.status_code == 404
    assert isinstance(not_found.json()["detail"], str)

    # 422 returns structured Pydantic validation list with loc + msg
    invalid = test_client.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": "xyz-pharmacy",
            "quantity": 0,
            "patientName": "Contract Patient",
        },
    )
    assert invalid.status_code == 422
    assert isinstance(invalid.json()["detail"], list)
    assert any("quantity" in str(err.get("loc")) for err in invalid.json()["detail"])


def test_unhandled_500_returns_structured_json(client):
    @app.get("/api/__test-boom")
    def _boom():
        raise RuntimeError("Simulated unhandled failure")

    try:
        with TestClient(app, raise_server_exceptions=False) as err_client:
            resp = err_client.get("/api/__test-boom")
            assert resp.status_code == 500
            assert resp.headers.get("content-type", "").startswith("application/json")
            assert "detail" in resp.json()
    finally:
        app.router.routes = [r for r in app.router.routes if getattr(r, "path", None) != "/api/__test-boom"]


def test_stock_freshness_system(client):
    from datetime import datetime, timedelta, timezone

    test_client, SessionFactory = client

    # 1. Register a real pharmacy owner and publish a fresh stock update
    owner = _new_client()
    reg = owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Freshness Owner",
            "email": "freshness@example.com",
            "password": "Password123",
            "pharmacyName": "FreshMed Pharmacy",
            "pharmacyAddress": "10 Fresh Street",
            "pharmacyArea": "HSR Layout",
            "pharmacyPhone": "+91 80 4444 5555",
            "lat": 12.9121,
            "lng": 77.6446,
        },
    )
    assert reg.status_code == 201
    pharmacy_id = reg.json()["user"]["pharmacyId"]

    put_res = owner.put(
        f"/api/pharmacies/{pharmacy_id}/inventory/dolo-650",
        json={"quantity": 18, "price": 34.0, "status": "Available"},
    )
    assert put_res.status_code == 200
    body = put_res.json()
    assert body["inventoryVerified"] is True
    assert body["updateSource"] == "owner_manual_update"
    assert body["freshnessTier"] == "fresh"
    assert body["isLive"] is True

    # 2. Age the record beyond 24h in DB and verify it is NEVER labeled live
    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == pharmacy_id, PharmacyStock.medicine_id == "dolo-650")
            .first()
        )
        st.last_updated_at = datetime.now(timezone.utc) - timedelta(hours=36)
        db.commit()

    stale_pharm = test_client.get(f"/api/pharmacies/{pharmacy_id}").json()
    stale_stock = stale_pharm["inventory"]["dolo-650"]
    assert stale_stock["freshnessTier"] == "stale"
    assert stale_stock["isLive"] is False
    assert "Stale" in stale_stock["freshnessLabel"]

    # 3. Demo pharmacy stock is never labeled live
    demo_pharm = test_client.get("/api/pharmacies/xyz-pharmacy").json()
    demo_stock = demo_pharm["inventory"]["dolo-650"]
    assert demo_stock["freshnessTier"] == "demo"
    assert demo_stock["isLive"] is False

    # 4. Freshness report separates verified vs unverified counts
    report = test_client.get(f"/api/pharmacies/{pharmacy_id}/freshness")
    assert report.status_code == 200
    rep_json = report.json()
    assert rep_json["verifiedCount"] == 1
    assert rep_json["staleCount"] == 1
    assert rep_json["liveCount"] == 0


def test_reservation_qr_verification(client):
    _test_client, _ = client

    # Register pharmacy owner + stock dolo-650
    owner = _new_client()
    reg_owner = owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "QR Owner",
            "email": "qrowner@example.com",
            "password": "Password123",
            "pharmacyName": "QR Pharmacy",
            "pharmacyAddress": "22 QR Street",
            "pharmacyArea": "Koramangala",
            "pharmacyPhone": "+91 80 5555 6666",
            "lat": 12.9352,
            "lng": 77.6245,
        },
    )
    assert reg_owner.status_code == 201
    pharmacy_id = reg_owner.json()["user"]["pharmacyId"]

    owner.put(
        f"/api/pharmacies/{pharmacy_id}/inventory/dolo-650",
        json={"quantity": 10, "price": 35.0, "status": "Available"},
    )

    # Register another pharmacy owner (for cross-store isolation check)
    other_owner = _new_client()
    other_owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Other QR Owner",
            "email": "otherqrowner@example.com",
            "password": "Password123",
            "pharmacyName": "Other Store",
            "pharmacyAddress": "99 Other Street",
            "pharmacyArea": "BTM",
            "pharmacyPhone": "+91 80 7777 8888",
            "lat": 12.9166,
            "lng": 77.6101,
        },
    )

    # Patient creates reservation and receives unique QR token + payload
    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "QR Patient",
            "email": "qrpatient@example.com",
            "password": "Password123",
        },
    )
    res_resp = patient.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": pharmacy_id,
            "quantity": 2,
            "patientName": "QR Patient",
        },
    )
    assert res_resp.status_code == 201
    created = res_resp.json()
    assert created["qrToken"].startswith("MSQR-")
    assert created["qrPayload"] == f"MEDSTASH:{created['code']}:{created['qrToken']}"

    # Unauthenticated or patient user cannot verify QR
    assert patient.post("/api/reservations/verify-qr", json={"codeOrQrPayload": created["qrPayload"]}).status_code == 403

    # Other pharmacy owner cannot verify QR for another store
    assert (
        other_owner.post(
            "/api/reservations/verify-qr",
            json={"codeOrQrPayload": created["qrPayload"]},
        ).status_code
        == 403
    )

    # Authorized owner inspects QR -> valid, not yet verified, ready to dispense
    inspect = owner.post(
        "/api/reservations/verify-qr",
        json={"codeOrQrPayload": created["qrPayload"], "completePickup": False},
    )
    assert inspect.status_code == 200
    assert inspect.json()["valid"] is True
    assert inspect.json()["alreadyVerified"] is False
    assert inspect.json()["canDispense"] is True

    # Authorized owner completes pickup via QR
    dispense = owner.post(
        "/api/reservations/verify-qr",
        json={"codeOrQrPayload": created["qrPayload"], "completePickup": True},
    )
    assert dispense.status_code == 200
    assert dispense.json()["reservation"]["status"] == "Picked Up"
    assert dispense.json()["reservation"]["verifiedAt"] is not None

    # Duplicate pickup verification is blocked cleanly (200 inspect shows alreadyVerified; 409 on completePickup)
    dup_inspect = owner.post(
        "/api/reservations/verify-qr",
        json={"codeOrQrPayload": created["qrPayload"], "completePickup": False},
    )
    assert dup_inspect.status_code == 200
    assert dup_inspect.json()["alreadyVerified"] is True
    assert dup_inspect.json()["canDispense"] is False

    dup_complete = owner.post(
        "/api/reservations/verify-qr",
        json={"codeOrQrPayload": created["qrPayload"], "completePickup": True},
    )
    assert dup_complete.status_code == 409


def test_smart_pharmacy_comparison(client):
    from datetime import datetime, timedelta, timezone

    test_client, SessionFactory = client

    # Create two real pharmacy owners at different distances, prices, and freshness ages
    near_owner = _new_client()
    r1 = near_owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Near Expensive Owner",
            "email": "near@example.com",
            "password": "Password123",
            "pharmacyName": "NearCare Pharmacy",
            "pharmacyAddress": "1 Close Rd",
            "pharmacyArea": "Indiranagar",
            "pharmacyPhone": "+91 80 1111 2222",
            "lat": 12.9716,
            "lng": 77.6412,
        },
    )
    near_id = r1.json()["user"]["pharmacyId"]
    near_owner.put(
        f"/api/pharmacies/{near_id}/inventory/dolo-650",
        json={"quantity": 4, "price": 45.0, "status": "Low stock"},
    )

    far_owner = _new_client()
    r2 = far_owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Far Cheap Owner",
            "email": "far@example.com",
            "password": "Password123",
            "pharmacyName": "ValueMed Pharmacy",
            "pharmacyAddress": "88 Far Ave",
            "pharmacyArea": "Whitefield",
            "pharmacyPhone": "+91 80 3333 4444",
            "lat": 12.9698,
            "lng": 77.7500,
        },
    )
    far_id = r2.json()["user"]["pharmacyId"]
    far_owner.put(
        f"/api/pharmacies/{far_id}/inventory/dolo-650",
        json={"quantity": 50, "price": 28.0, "status": "Available"},
    )

    # Age near_id stock to 6 hours ago so far_id wins freshness
    with SessionFactory() as db:
        st = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == near_id, PharmacyStock.medicine_id == "dolo-650")
            .first()
        )
        st.last_updated_at = datetime.now(timezone.utc) - timedelta(hours=6)
        db.commit()

    # Sort by price -> far_id (₹28) first
    by_price = test_client.get(
        "/api/pharmacies/compare?medicine_id=dolo-650&lat=12.9716&lng=77.6412&sort_by=price&verified_only=true"
    )
    assert by_price.status_code == 200
    assert by_price.json()["lowestPrice"] == 28.0
    assert by_price.json()["items"][0]["pharmacyId"] == far_id
    assert "Lowest Price" in by_price.json()["items"][0]["highlights"]

    # Sort by distance -> near_id first
    by_dist = test_client.get(
        "/api/pharmacies/compare?medicine_id=dolo-650&lat=12.9716&lng=77.6412&sort_by=distance&verified_only=true"
    )
    assert by_dist.status_code == 200
    assert by_dist.json()["items"][0]["pharmacyId"] == near_id
    assert "Nearest" in by_dist.json()["items"][0]["highlights"]

    # Sort by freshness -> far_id (fresh / live) first
    by_fresh = test_client.get(
        "/api/pharmacies/compare?medicine_id=dolo-650&lat=12.9716&lng=77.6412&sort_by=freshness&verified_only=true"
    )
    assert by_fresh.status_code == 200
    assert by_fresh.json()["items"][0]["pharmacyId"] == far_id
    assert by_fresh.json()["items"][0]["freshnessTier"] == "fresh"

    # Sort by availability -> far_id (50 qty) first
    by_avail = test_client.get(
        "/api/pharmacies/compare?medicine_id=dolo-650&sort_by=availability&verified_only=true"
    )
    assert by_avail.status_code == 200
    assert by_avail.json()["items"][0]["pharmacyId"] == far_id

    # Unknown medicine returns 404
    assert test_client.get("/api/pharmacies/compare?medicine_id=does-not-exist").status_code == 404


def test_inventory_audit_history(client):
    _test_client, _ = client

    owner = _new_client()
    r1 = owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Audit Owner",
            "email": "auditowner@example.com",
            "password": "Password123",
            "pharmacyName": "Audit Pharmacy",
            "pharmacyAddress": "12 Audit St",
            "pharmacyArea": "Indiranagar",
            "pharmacyPhone": "+91 80 1212 3434",
            "lat": 12.971,
            "lng": 77.641,
        },
    )
    pharmacy_id = r1.json()["user"]["pharmacyId"]

    # Initial owner update
    owner.put(
        f"/api/pharmacies/{pharmacy_id}/inventory/dolo-650",
        json={"quantity": 10, "price": 32.0, "status": "Available"},
    )
    # Second owner update
    owner.put(
        f"/api/pharmacies/{pharmacy_id}/inventory/dolo-650",
        json={"quantity": 15, "price": 34.0, "status": "Available"},
    )

    # Patient places a hold (3 units) then cancels
    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Audit Patient",
            "email": "auditpatient@example.com",
            "password": "Password123",
        },
    )
    res_created = patient.post(
        "/api/reservations",
        json={"medicineId": "dolo-650", "pharmacyId": pharmacy_id, "quantity": 3, "patientName": "Audit Patient"},
    ).json()
    patient.patch(f"/api/reservations/{res_created['id']}/status", json={"status": "Cancelled"})

    # Patient and other owner cannot inspect audit history
    assert patient.get(f"/api/pharmacies/{pharmacy_id}/audit-history").status_code == 403
    assert owner.get("/api/pharmacies/xyz-pharmacy/audit-history").status_code == 403

    # Owner gets 4 chronological audit logs (latest first: cancel restore -> hold -> 15 -> 10)
    logs_resp = owner.get(f"/api/pharmacies/{pharmacy_id}/audit-history?medicine_id=dolo-650")
    assert logs_resp.status_code == 200
    logs = logs_resp.json()
    assert len(logs) == 4
    assert logs[0]["updateSource"] == "reservation_cancel_restore"
    assert logs[0]["oldQuantity"] == 12
    assert logs[0]["newQuantity"] == 15
    assert logs[1]["updateSource"] == "reservation_hold"
    assert logs[1]["oldQuantity"] == 15
    assert logs[1]["newQuantity"] == 12
    assert logs[2]["updateSource"] == "owner_manual_update"
    assert logs[2]["changedByName"] == "Audit Owner"
    assert logs[2]["oldQuantity"] == 10
    assert logs[2]["newQuantity"] == 15
    assert logs[2]["oldPrice"] == 32.0
    assert logs[2]["newPrice"] == 34.0


def test_medicine_availability_alerts(client):
    _test_client, _ = client

    # 1. Patient signs in, saves azithral-500, and configures preferences
    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Alert Patient",
            "email": "alertpatient@example.com",
            "password": "Password123",
        },
    )

    save_resp = patient.put("/api/alerts/saved/azithral-500", json={"alertEnabled": True})
    assert save_resp.status_code == 200
    assert save_resp.json()["medicineId"] == "azithral-500"

    saved_list = patient.get("/api/alerts/saved").json()
    assert len(saved_list) == 1

    pref_resp = patient.put(
        "/api/alerts/preferences",
        json={
            "inAppAlertsEnabled": True,
            "notifyRestock": True,
            "notifyLowStock": True,
            "notifyPriceDrop": True,
            "verifiedStoresOnly": True,
        },
    )
    assert pref_resp.status_code == 200
    assert pref_resp.json()["verifiedStoresOnly"] is True

    # 2. Demo Pharmacy A (unverified demo) updates azithral-500 -> skipped because verifiedStoresOnly=True
    demo_owner = _new_client()
    demo_owner.post("/api/auth/demo-login", json={"role": "pharmacy_owner"})
    demo_owner.put(
        "/api/pharmacies/xyz-pharmacy/inventory/azithral-500",
        json={"quantity": 20, "price": 100.0, "status": "Available"},
    )
    assert len(patient.get("/api/notifications").json()) == 0

    # 3. Real verified pharmacy publishes azithral-500 -> triggers real availability alert
    real_owner = _new_client()
    reg_real = real_owner.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Alert Store Owner",
            "email": "alertowner@example.com",
            "password": "Password123",
            "pharmacyName": "Trusted Alert Pharmacy",
            "pharmacyAddress": "5 Alert Blvd",
            "pharmacyArea": "Indiranagar",
            "pharmacyPhone": "+91 80 2222 1111",
            "lat": 12.9716,
            "lng": 77.6412,
        },
    )
    real_pharm_id = reg_real.json()["user"]["pharmacyId"]

    # First publish out-of-stock (no restock alert yet), then restock Available
    real_owner.put(
        f"/api/pharmacies/{real_pharm_id}/inventory/azithral-500",
        json={"quantity": 0, "price": 120.0, "status": "Out of stock"},
    )
    assert len(patient.get("/api/notifications").json()) == 0

    real_owner.put(
        f"/api/pharmacies/{real_pharm_id}/inventory/azithral-500",
        json={"quantity": 12, "price": 120.0, "status": "Available"},
    )
    notifs = patient.get("/api/notifications").json()
    assert len(notifs) == 1
    assert notifs[0]["category"] == "availability_alert"
    assert "Azithral 500" in notifs[0]["title"]
    assert notifs[0]["read"] is False

    # Price drop while still in stock also emits an alert when notifyPriceDrop=True
    real_owner.put(
        f"/api/pharmacies/{real_pharm_id}/inventory/azithral-500",
        json={"quantity": 12, "price": 105.0, "status": "Available"},
    )
    notifs_after_drop = patient.get("/api/notifications").json()
    assert len(notifs_after_drop) == 2
    assert "Price Drop" in notifs_after_drop[0]["title"]

    # Mark single notification read
    patient.patch(f"/api/notifications/{notifs_after_drop[0]['id']}/read")
    assert patient.get("/api/notifications").json()[0]["read"] is True

    # Delete saved medicine stops future alerts
    assert patient.delete("/api/alerts/saved/azithral-500").status_code == 200
    assert patient.get("/api/alerts/saved").json() == []


def test_security_price_manipulation_and_invalid_quantities_rejected(client):
    _test_client, SessionFactory = client
    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Tamper Tester",
            "email": "tamper@example.com",
            "password": "Password123",
        },
    )

    # Attempt client-side price manipulation in reservation payload
    tamper_res = patient.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": "xyz-pharmacy",
            "quantity": 2,
            "patientName": "Tamper Tester",
            "unitPrice": 0.01,
            "totalPrice": 0.02,
        },
    )
    assert tamper_res.status_code == 201
    body = tamper_res.json()
    assert body["unitPrice"] == 34.0
    assert body["totalPrice"] == 68.0

    # Invalid quantities must be rejected cleanly with 422
    for bad_qty in (0, -2, 11, 500):
        bad_res = patient.post(
            "/api/reservations",
            json={
                "medicineId": "dolo-650",
                "pharmacyId": "xyz-pharmacy",
                "quantity": bad_qty,
                "patientName": "Tamper Tester",
            },
        )
        assert bad_res.status_code == 422

    # Verify stock only deducted for the valid 2-unit reservation (45 -> 43)
    with SessionFactory() as db:
        stock = (
            db.query(PharmacyStock)
            .filter(
                PharmacyStock.pharmacy_id == "xyz-pharmacy",
                PharmacyStock.medicine_id == "dolo-650",
            )
            .first()
        )
        assert stock is not None
        assert stock.quantity == 43


def test_security_unauthorized_cross_role_and_cross_pharmacy_matrix(client):
    _test_client, _ = client
    anon = _new_client()

    # 1. Anonymous requests to protected routes -> 401
    protected_requests = [
        ("GET", "/api/reservations"),
        ("POST", "/api/reservations"),
        ("GET", "/api/notifications"),
        ("GET", "/api/alerts/saved"),
        ("GET", "/api/alerts/preferences"),
        ("GET", "/api/analytics/summary"),
        ("GET", "/api/pharmacies/xyz-pharmacy/audit-history"),
        ("PUT", "/api/pharmacies/xyz-pharmacy/inventory/dolo-650"),
        ("POST", "/api/reservations/verify-qr"),
    ]
    for method, path in protected_requests:
        resp = anon.request(method, path, json={})
        assert resp.status_code == 401, f"{method} {path} returned {resp.status_code}"

    # Invalid/forged token -> 401
    bad_token_client = _new_client()
    bad_token_client.headers.update({"Authorization": "Bearer forged.jwt.token"})
    assert bad_token_client.get("/api/auth/me").status_code == 401

    # 2. Patient blocked from all owner endpoints -> 403
    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Patient Role",
            "email": "patientrole@example.com",
            "password": "Password123",
        },
    )
    assert patient.get("/api/analytics/summary").status_code == 403
    assert patient.get("/api/pharmacies/xyz-pharmacy/audit-history").status_code == 403
    assert (
        patient.put(
            "/api/pharmacies/xyz-pharmacy/inventory/dolo-650",
            json={"quantity": 10, "price": 30.0, "status": "Available"},
        ).status_code
        == 403
    )
    assert patient.get("/api/reservations/verify/RES-19782").status_code == 403
    assert patient.post("/api/reservations/verify-qr", json={"codeOrQrPayload": "RES-19782"}).status_code == 403

    # 3. Cross-pharmacy isolation between Owner A and Owner B
    owner_a = _new_client()
    reg_a = owner_a.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Owner A",
            "email": "ownera_sec@example.com",
            "password": "Password123",
            "pharmacyName": "Store A",
            "pharmacyAddress": "10 A Street",
            "pharmacyArea": "Indiranagar",
            "lat": 12.9716,
            "lng": 77.6412,
        },
    )
    pharm_a = reg_a.json()["user"]["pharmacyId"]
    owner_a.put(
        f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
        json={"quantity": 10, "price": 35.0, "status": "Available"},
    )
    res_a = patient.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": pharm_a,
            "quantity": 1,
            "patientName": "Patient Role",
        },
    ).json()

    owner_b = _new_client()
    owner_b.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Owner B",
            "email": "ownerb_sec@example.com",
            "password": "Password123",
            "pharmacyName": "Store B",
            "pharmacyAddress": "20 B Street",
            "pharmacyArea": "Indiranagar",
            "lat": 12.9720,
            "lng": 77.6420,
        },
    )
    assert owner_b.get(f"/api/pharmacies/{pharm_a}/audit-history").status_code == 403
    assert (
        owner_b.put(
            f"/api/pharmacies/{pharm_a}/inventory/dolo-650",
            json={"quantity": 99, "price": 1.0, "status": "Available"},
        ).status_code
        == 403
    )
    assert owner_b.post("/api/reservations/verify-qr", json={"codeOrQrPayload": res_a["qrPayload"]}).status_code == 403
    assert owner_b.get(f"/api/reservations/verify/{res_a['code']}").status_code == 404
    assert owner_b.patch(f"/api/reservations/{res_a['id']}/status", json={"status": "Picked Up"}).status_code == 403


def test_security_invalid_status_transitions_and_legacy_qr_backfill(client):
    _test_client, SessionFactory = client

    patient = _new_client()
    patient.post(
        "/api/auth/register",
        json={
            "role": "patient",
            "name": "Transition Patient",
            "email": "transition@example.com",
            "password": "Password123",
        },
    )

    owner = _new_client()
    owner.post("/api/auth/demo-login", json={"role": "pharmacy_owner"})

    created = patient.post(
        "/api/reservations",
        json={
            "medicineId": "dolo-650",
            "pharmacyId": "xyz-pharmacy",
            "quantity": 1,
            "patientName": "Transition Patient",
        },
    ).json()

    # Patient cannot self-promote status to Ready for pickup or Picked Up
    assert patient.patch(f"/api/reservations/{created['id']}/status", json={"status": "Ready for pickup"}).status_code == 403
    assert patient.patch(f"/api/reservations/{created['id']}/status", json={"status": "Picked Up"}).status_code == 403

    # Owner marks Picked Up, then cannot cancel or revert
    assert owner.patch(f"/api/reservations/{created['id']}/status", json={"status": "Picked Up"}).status_code == 200
    assert owner.patch(f"/api/reservations/{created['id']}/status", json={"status": "Cancelled"}).status_code == 400
    assert owner.patch(f"/api/reservations/{created['id']}/status", json={"status": "Confirmed"}).status_code == 400

    # Simulate legacy SQLite reservation row with NULL qr_token and confirm ensure_schema_updates backfills it
    with SessionFactory() as db:
        from app.models import Reservation

        row = db.query(Reservation).filter(Reservation.id == created["id"]).first()
        assert row is not None
        row.qr_token = None
        db.commit()

    ensure_schema_updates()

    with SessionFactory() as db:
        from app.models import Reservation

        refreshed = db.query(Reservation).filter(Reservation.id == created["id"]).first()
        assert refreshed is not None
        assert refreshed.qr_token == f"MSQR-{created['id'][-8:].upper()}"

    qr_check = owner.post(
        "/api/reservations/verify-qr",
        json={"codeOrQrPayload": f"MEDSTASH:{created['code']}:{refreshed.qr_token}", "completePickup": False},
    )
    assert qr_check.status_code == 200
    assert qr_check.json()["alreadyVerified"] is True


def test_sqlite_to_postgres_migration_utility_preserves_all_data(client):
    _test_client, _ = client
    from scripts.migrate_sqlite_to_postgres import migrate_sqlite_to_postgres, normalize_db_url

    assert normalize_db_url("postgres://user:secret@db.internal:5432/medstash") == "postgresql+psycopg://user:secret@db.internal:5432/medstash"
    assert normalize_db_url("postgresql://user:secret@db.internal:5432/medstash") == "postgresql+psycopg://user:secret@db.internal:5432/medstash"

    source_url = engine.url.render_as_string(hide_password=False)
    target_path = os.path.join(_TEST_TMP_DIR, "migrated_target.db")
    target_url = f"sqlite:///{target_path}"

    dry_summary = migrate_sqlite_to_postgres(source_url, target_url, dry_run=True)
    assert dry_summary["medicines"]["source_count"] > 0
    assert not os.path.exists(target_path)

    live_summary = migrate_sqlite_to_postgres(source_url, target_url, dry_run=False)
    for table_name, counts in live_summary.items():
        assert counts["inserted_count"] == counts["source_count"], f"Mismatch in {table_name}"
        assert counts["skipped_existing"] == 0

    # Re-run must be idempotent with zero duplicate insertions
    rerun_summary = migrate_sqlite_to_postgres(source_url, target_url, dry_run=False)
    for table_name, counts in rerun_summary.items():
        assert counts["inserted_count"] == 0, f"Duplicate insert on rerun in {table_name}"
        assert counts["skipped_existing"] == counts["source_count"]


def test_vercel_serverless_entrypoint_boots_cleanly():
    import subprocess

    repo_root = Path(__file__).resolve().parents[2]
    vercel_tmp = tempfile.mkdtemp(prefix="medstash_vercel_")
    env = os.environ.copy()
    env.pop("MEDSTASH_DB_PATH", None)
    env.pop("DATABASE_URL", None)
    env["VERCEL"] = "1"
    env["VERCEL_ENV"] = "production"
    env["TMP"] = vercel_tmp
    env["TEMP"] = vercel_tmp
    env["TMPDIR"] = vercel_tmp
    env["ENVIRONMENT"] = "development"
    env["SEED_DEMO_DATA"] = "true"
    env["ENABLE_DEMO_LOGIN"] = "true"

    script = (
        "from fastapi.testclient import TestClient; "
        "from api.index import app; "
        "c = TestClient(app); "
        "h = c.get('/api/health'); "
        "assert h.status_code == 200, h.text; "
        "assert h.json()['storageBackend'] == 'ephemeral_tmp_sqlite', h.json(); "
        "m = c.get('/api/medicines'); "
        "assert m.status_code == 200 and len(m.json()) >= 8; "
        "p = c.get('/api/pharmacies'); "
        "assert p.status_code == 200 and len(p.json()) >= 1; "
        "d = c.post('/api/auth/demo-login', json={'role': 'patient'}); "
        "assert d.status_code == 200, d.text"
    )
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(repo_root),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    assert os.path.exists(os.path.join(vercel_tmp, "medstash.db"))



