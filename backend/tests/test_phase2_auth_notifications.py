"""Phase 2 tests: RBAC, IDOR pharmacy isolation, token_version/logout-all, expired/missing user codes, Google OAuth gate, multi-provider email/SMS failover + NotificationOutbox."""

from __future__ import annotations

import asyncio
from datetime import timedelta
import os
from pathlib import Path
import sys
import tempfile
import uuid

import jwt
from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="medstash_phase2_")
os.environ["ENVIRONMENT"] = "development"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ENABLE_DEMO_LOGIN"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["MEDSTASH_DB_PATH"] = os.path.join(_TMP_DIR, "phase2.db")
os.environ["DATABASE_URL"] = f"sqlite:///{os.environ['MEDSTASH_DB_PATH']}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import JWT_ALGORITHM, SECRET_KEY  # noqa: E402
from app.database import Base, SessionLocal, engine, ensure_schema_updates  # noqa: E402
from app.main import app  # noqa: E402
from app.models import NotificationOutbox  # noqa: E402
from app.security import create_access_token, hash_password  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.notifications import (  # noqa: E402
    send_email_with_fallback,
    send_sms_otp_with_fallback,
)
from app.services.provider_orchestrator import (  # noqa: E402
    CircuitBreakerRegistry,
    ProviderHttpError,
    ProviderSpec,
)

Base.metadata.create_all(bind=engine)
ensure_schema_updates()
with SessionLocal() as _db:
    seed_database(_db, include_demo=True)


def _new_client() -> TestClient:
    return TestClient(app)


def test_patient_calling_pharmacy_route_returns_403():
    patient = _new_client()
    r = patient.post("/api/auth/demo-login", json={"role": "patient"})
    assert r.status_code == 200

    res = patient.get("/api/analytics/summary")
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ROLE"

    inv = patient.put("/api/pharmacies/xyz-pharmacy/inventory/dolo-650", json={"quantity": 5})
    assert inv.status_code == 403
    assert inv.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_wrong_pharmacy_owner_blocked_idor_403():
    owner_b = _new_client()
    reg = owner_b.post(
        "/api/auth/register",
        json={
            "role": "pharmacy_owner",
            "name": "Owner B",
            "email": f"ownerb-{uuid.uuid4().hex[:6]}@example.com",
            "password": "Password123",
            "pharmacyName": "Pharmacy B",
            "pharmacyAddress": "99 West St",
            "pharmacyArea": "Koramangala",
            "pharmacyPhone": "+91 80 9999 0000",
            "lat": 12.9352,
            "lng": 77.6245,
        },
    )
    assert reg.status_code == 201

    # Owner B attempts to modify / read audit logs of Demo Pharmacy A (xyz-pharmacy)
    upd = owner_b.put("/api/pharmacies/xyz-pharmacy/inventory/dolo-650", json={"quantity": 99})
    assert upd.status_code == 403

    audit = owner_b.get("/api/pharmacies/xyz-pharmacy/audit-history")
    assert audit.status_code == 403


def test_expired_token_missing_user_and_logout_all_token_version():
    # 1. Expired JWT -> 401 TOKEN_EXPIRED
    expired_token = jwt.encode(
        {
            "sub": "user-patient-1",
            "role": "patient",
            "jti": uuid.uuid4().hex,
            "exp": 1,
        },
        SECRET_KEY,
        algorithm=JWT_ALGORITHM,
    )
    c1 = _new_client()
    c1.headers["Authorization"] = f"Bearer {expired_token}"
    r_exp = c1.get("/api/auth/me")
    assert r_exp.status_code == 401
    assert r_exp.json()["error"]["code"] == "TOKEN_EXPIRED"

    # 2. Valid JWT for non-existent user -> 401 USER_NOT_FOUND
    ghost_token = jwt.encode(
        {
            "sub": "nonexistent-user-xyz",
            "role": "patient",
            "jti": uuid.uuid4().hex,
            "exp": int(__import__("time").time()) + 3600,
        },
        SECRET_KEY,
        algorithm=JWT_ALGORITHM,
    )
    c2 = _new_client()
    c2.headers["Authorization"] = f"Bearer {ghost_token}"
    r_ghost = c2.get("/api/auth/me")
    assert r_ghost.status_code == 401
    assert r_ghost.json()["error"]["code"] == "USER_NOT_FOUND"

    # 3. logout-all increments token_version and invalidates ALL prior sessions
    from app.models import User

    with SessionLocal() as db:
        u = User(
            id=f"usr-tv-{uuid.uuid4().hex[:8]}",
            role="patient",
            name="TV User",
            email=f"tv-{uuid.uuid4().hex[:6]}@example.com",
            password_hash=hash_password("Password123"),
            is_active=True,
            token_version=0,
        )
        db.add(u)
        db.commit()
        db.refresh(u)
        t1 = create_access_token(u, expires_delta=timedelta(hours=1))
        t2 = create_access_token(u, expires_delta=timedelta(hours=1))

    dev1 = _new_client()
    dev1.headers["Authorization"] = f"Bearer {t1}"
    dev2 = _new_client()
    dev2.headers["Authorization"] = f"Bearer {t2}"
    assert dev1.get("/api/auth/me").status_code == 200
    assert dev2.get("/api/auth/me").status_code == 200

    assert dev1.post("/api/auth/logout-all").status_code == 200
    # Second device token MUST now be rejected with TOKEN_REVOKED
    r_dev2 = dev2.get("/api/auth/me")
    assert r_dev2.status_code == 401
    assert r_dev2.json()["error"]["code"] == "TOKEN_REVOKED"


def test_google_oauth_returns_501_when_unconfigured():
    c = _new_client()
    r = c.post("/api/auth/google", json={"idToken": "dummy"})
    assert r.status_code == 501
    assert r.json()["error"]["code"] == "OAUTH_DISABLED"


def test_email_failover_and_outbox_persistence():
    # Case A: Primary Resend fails 500 -> Brevo succeeds (fallbackUsed=True)
    async def fail_resend(_t: float):
        raise ProviderHttpError(500, "resend down api_key=re_secret_999")

    async def ok_brevo(_t: float):
        return {"id": "brevo-123", "provider": "brevo"}

    ok_res = asyncio.run(
        send_email_with_fallback(
            to_email="patient@example.com",
            subject="Hold Ready",
            body="Your pass is ready.",
            providers_override=[
                ProviderSpec(name="resend", execute=fail_resend, max_retries=0),
                ProviderSpec(name="brevo", execute=ok_brevo, max_retries=0),
            ],
        )
    )
    assert ok_res["sent"] is True
    assert ok_res["meta"]["provider"] == "brevo"
    assert ok_res["meta"]["fallbackUsed"] is True

    # Case B: All providers fail -> saved to NotificationOutbox with status="pending_retry" & redacted error
    async def fail_all(_t: float):
        raise ProviderHttpError(503, "down token=secret_xyz alice@example.com")

    with SessionLocal() as db:
        fail_res = asyncio.run(
            send_email_with_fallback(
                to_email="patient@example.com",
                subject="Hold Ready",
                body="Your pass is ready.",
                db=db,
                template="hold_confirmed",
                providers_override=[
                    ProviderSpec(name="resend_down", execute=fail_all, max_retries=0),
                ],
            )
        )
        assert fail_res["sent"] is False
        assert fail_res["status"] == "pending_retry"
        outbox_id = fail_res["queuedOutboxId"]
        assert outbox_id is not None

        row = db.query(NotificationOutbox).filter(NotificationOutbox.id == outbox_id).first()
        assert row is not None
        assert row.status == "pending_retry"
        assert row.channel == "email"
        assert row.next_retry_at is not None
        assert "secret_xyz" not in (row.last_error or "")
        assert "alice@example.com" not in (row.last_error or "")


def test_sms_otp_unconfigured_safe_disabled_no_otp_leak():
    res = asyncio.run(
        send_sms_otp_with_fallback(
            phone="+919876543210",
            otp_code="739204",
            fallback_email=None,
        )
    )
    assert res["sent"] is False
    assert res["disabled"] is True
    assert res["status"] == "disabled"
    assert "739204" not in str(res)
