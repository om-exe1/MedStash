"""Phase 6 Counter Hold Pass service: HMAC-SHA256 signed QR, triple-layer expiry sweeper, and SSE event bus."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import hashlib
import hmac
import json
import logging
import time
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session

from ..config import HOLD_SIGNING_SECRET, HOLD_SWEEPER_INTERVAL_SECONDS
from ..database import SessionLocal
from ..models import PharmacyStock, Reservation
from .freshness import record_inventory_change
from .notifications import process_outbox_batch

logger = logging.getLogger("medstash.holds")

ACTIVE_DB_STATUSES = ("Confirmed", "Ready for pickup")

CANONICAL_FROM_DB_STATUS = {
    "Confirmed": "PENDING",
    "Ready for pickup": "PENDING",
    "Picked Up": "HANDED_OVER",
    "Cancelled": "CANCELLED",
    "Expired": "EXPIRED",
}

DB_FILTER_FOR_CANONICAL = {
    "PENDING": list(ACTIVE_DB_STATUSES),
    "HANDED_OVER": ["Picked Up"],
    "CANCELLED": ["Cancelled"],
    "EXPIRED": ["Expired"],
}


def ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def iso_utc(dt: Optional[datetime]) -> Optional[str]:
    u = ensure_utc(dt)
    return u.isoformat() if u else None


def to_hold_status(db_status: str) -> str:
    return CANONICAL_FROM_DB_STATUS.get(db_status, db_status.upper())


def _derive_status_from_qty(quantity: int, threshold: int = 5) -> str:
    if quantity <= 0:
        return "Out of stock"
    if quantity <= threshold:
        return "Low stock"
    return "Available"


# ---------------------------------------------------------------------------
# HMAC-SHA256 Signed QR Payload
# ---------------------------------------------------------------------------

def compute_hold_qr_signature(
    hold_id: str,
    code: str,
    pharmacy_id: str,
    exp_unix: int,
) -> str:
    msg = f"{hold_id}|{code.upper()}|{pharmacy_id}|{int(exp_unix)}".encode("utf-8")
    digest = hmac.new(HOLD_SIGNING_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return digest[:24]


def build_signed_qr_payload(res: Reservation) -> Tuple[str, str]:
    exp_dt = ensure_utc(res.expires_at_dt) or datetime.now(timezone.utc)
    exp_unix = int(exp_dt.timestamp())
    sig = compute_hold_qr_signature(res.id, res.code, res.pharmacy_id, exp_unix)
    payload = f"MSHOLD:{res.id}:{res.code.upper()}:{exp_unix}:{sig}"
    return payload, sig


def verify_signed_qr_payload(raw_payload: str, res: Reservation) -> Tuple[bool, str]:
    """Verify HMAC-SHA256 signed QR payload using constant-time comparison."""
    clean = (raw_payload or "").strip()
    if not clean:
        return False, "QR payload is empty."

    if not clean.startswith("MSHOLD:"):
        # Also allow plain pickup code entry if it matches exactly
        if clean.upper() == res.code.upper():
            return True, "code_match"
        return False, "Unrecognized or invalid QR payload format."

    parts = clean.split(":")
    if len(parts) != 5:
        return False, "Malformed signed QR payload."
    _, hold_id, code_part, exp_str, sig_part = parts
    if hold_id != res.id or code_part.upper() != res.code.upper():
        return False, "QR payload does not match this hold."
    try:
        exp_unix = int(exp_str)
    except ValueError:
        return False, "Invalid expiry timestamp in QR payload."

    expected_sig = compute_hold_qr_signature(res.id, res.code, res.pharmacy_id, exp_unix)
    if not hmac.compare_digest(sig_part, expected_sig):
        return False, "Invalid QR signature — payload may be tampered."

    if int(time.time()) > exp_unix:
        return False, "QR payload has expired."

    return True, "signature_valid"


def serialize_hold(res: Reservation, *, idempotent_replay: bool = False) -> Dict[str, Any]:
    qr_payload, qr_sig = build_signed_qr_payload(res)
    return {
        "id": res.id,
        "code": res.code,
        "qrPayload": qr_payload,
        "qrSignature": res.qr_signature or qr_sig,
        "qrToken": res.qr_token,
        "userId": res.user_id,
        "medicineId": res.medicine_id,
        "medicineName": res.medicine_name,
        "medicineGeneric": res.medicine_generic or "",
        "medicineStrength": res.medicine_strength or "",
        "pharmacyId": res.pharmacy_id,
        "pharmacyName": res.pharmacy_name,
        "pharmacyAddress": res.pharmacy_address or "",
        "pharmacyPhone": res.pharmacy_phone or "",
        "unitPrice": round(float(res.unit_price), 2),
        "quantity": int(res.quantity),
        "totalPrice": round(float(res.total_price), 2),
        "totalReceivableINR": round(float(res.total_price), 2),
        "patientName": res.patient_name,
        "patientPhone": res.patient_phone or "",
        "timeSlot": res.time_slot,
        "status": to_hold_status(res.status),
        "dbStatus": res.status,
        "createdAt": iso_utc(res.created_at_dt) or res.created_at,
        "expiresAt": iso_utc(res.expires_at_dt),
        "verifiedAt": iso_utc(res.verified_at),
        "serverNow": datetime.now(timezone.utc).isoformat(),
        "idempotentReplay": idempotent_replay,
    }


def compute_holds_etag(holds: List[Dict[str, Any]]) -> str:
    canonical = json.dumps(
        [(h["id"], h["status"], h["quantity"], h["verifiedAt"], h["expiresAt"]) for h in holds],
        separators=(",", ":"),
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:20]
    return f'W/"{digest}"'


# ---------------------------------------------------------------------------
# Short-lived HMAC SSE Stream Tickets (never expose session JWT in query URL)
# ---------------------------------------------------------------------------

def create_stream_ticket(user_id: str, pharmacy_id: str, ttl_seconds: int = 120) -> str:
    exp_unix = int(time.time()) + ttl_seconds
    payload = f"{user_id}|{pharmacy_id}|{exp_unix}"
    sig = hmac.new(HOLD_SIGNING_SECRET.encode("utf-8"), f"sse:{payload}".encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    return f"{payload}|{sig}"


def verify_stream_ticket(ticket: str) -> Optional[Tuple[str, str]]:
    if not ticket:
        return None
    parts = ticket.split("|")
    if len(parts) != 4:
        return None
    user_id, pharmacy_id, exp_str, sig = parts
    try:
        exp_unix = int(exp_str)
    except ValueError:
        return None
    if int(time.time()) > exp_unix:
        return None
    payload = f"{user_id}|{pharmacy_id}|{exp_unix}"
    expected = hmac.new(HOLD_SIGNING_SECRET.encode("utf-8"), f"sse:{payload}".encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    if not hmac.compare_digest(sig, expected):
        return None
    return user_id, pharmacy_id


# ---------------------------------------------------------------------------
# Realtime In-Memory SSE Event Bus
# ---------------------------------------------------------------------------

class HoldEventBus:
    def __init__(self) -> None:
        self._subscribers: Dict[str, Set[asyncio.Queue[Dict[str, Any]]]] = {}

    def subscribe(self, pharmacy_id: str) -> asyncio.Queue[Dict[str, Any]]:
        q: asyncio.Queue[Dict[str, Any]] = asyncio.Queue(maxsize=64)
        self._subscribers.setdefault(pharmacy_id, set()).add(q)
        return q

    def unsubscribe(self, pharmacy_id: str, q: asyncio.Queue[Dict[str, Any]]) -> None:
        subs = self._subscribers.get(pharmacy_id)
        if subs:
            subs.discard(q)
            if not subs:
                self._subscribers.pop(pharmacy_id, None)

    def publish(self, pharmacy_id: str, event_type: str, data: Dict[str, Any]) -> None:
        subs = list(self._subscribers.get(pharmacy_id, ()))
        if not subs:
            return
        msg = {
            "event": event_type,
            "data": data,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        for q in subs:
            try:
                q.put_nowait(msg)
            except asyncio.QueueFull:
                pass

    def close_all(self) -> None:
        self._subscribers.clear()


hold_event_bus = HoldEventBus()


# ---------------------------------------------------------------------------
# Atomic Expiry Reconcile (Layer 1 Lazy + Layer 2 Cron + Layer 3 Webhook)
# ---------------------------------------------------------------------------

def reconcile_expired_holds(
    db: Session,
    *,
    pharmacy_id: Optional[str] = None,
    user_id: Optional[str] = None,
    now: Optional[datetime] = None,
    request_id: Optional[str] = None,
) -> int:
    """Atomically expire overdue PENDING holds and restore stock AT MOST ONCE."""
    current = ensure_utc(now or datetime.now(timezone.utc))
    q = db.query(Reservation).filter(
        Reservation.status.in_(ACTIVE_DB_STATUSES),
        Reservation.expires_at_dt.isnot(None),
        Reservation.expires_at_dt <= current,
    )
    if pharmacy_id:
        q = q.filter(Reservation.pharmacy_id == pharmacy_id)
    if user_id:
        q = q.filter(Reservation.user_id == user_id)

    overdue = q.all()
    expired_count = 0

    for res in overdue:
        exp_dt = ensure_utc(res.expires_at_dt)
        if exp_dt is None or exp_dt > current:
            continue

        # Atomic conditional state guard ensures stock is restored AT MOST ONCE
        updated = (
            db.query(Reservation)
            .filter(
                Reservation.id == res.id,
                Reservation.status.in_(ACTIVE_DB_STATUSES),
            )
            .update({Reservation.status: "Expired"}, synchronize_session=False)
        )
        if updated == 0:
            continue

        stock_before = (
            db.query(PharmacyStock)
            .filter(
                PharmacyStock.pharmacy_id == res.pharmacy_id,
                PharmacyStock.medicine_id == res.medicine_id,
            )
            .first()
        )
        old_status = stock_before.status if stock_before else None
        old_qty = stock_before.quantity if stock_before else None
        old_price = stock_before.price if stock_before else None

        db.query(PharmacyStock).filter(
            PharmacyStock.pharmacy_id == res.pharmacy_id,
            PharmacyStock.medicine_id == res.medicine_id,
        ).update(
            {
                PharmacyStock.quantity: PharmacyStock.quantity + res.quantity,
                PharmacyStock.version: PharmacyStock.version + 1,
            },
            synchronize_session=False,
        )
        if stock_before is not None:
            db.expire(stock_before)
        stock = (
            db.query(PharmacyStock)
            .filter(
                PharmacyStock.pharmacy_id == res.pharmacy_id,
                PharmacyStock.medicine_id == res.medicine_id,
            )
            .first()
        )
        if stock and stock.quantity is not None:
            stock.status = _derive_status_from_qty(stock.quantity)
            stock.last_updated = current.strftime("%b %d, %H:%M UTC")
            stock.last_updated_at = current
            stock.update_source = "reservation_expired"
            record_inventory_change(
                db,
                pharmacy_id=res.pharmacy_id,
                medicine_id=res.medicine_id,
                user=None,
                update_source="reservation_expired",
                action="HOLD_EXPIRED",
                request_id=request_id,
                old_status=old_status,
                new_status=stock.status,
                old_quantity=old_qty,
                new_quantity=stock.quantity,
                old_price=old_price,
                new_price=stock.price,
                note=f"Auto-expired hold {res.code}; restored {res.quantity} unit(s).",
                created_at=current,
            )

        expired_count += 1
        hold_event_bus.publish(
            res.pharmacy_id,
            "hold_expired",
            {"holdId": res.id, "code": res.code, "status": "EXPIRED"},
        )

    if expired_count > 0:
        db.commit()
    return expired_count


# ---------------------------------------------------------------------------
# Layer 2: Single-Flight Background Sweeper
# ---------------------------------------------------------------------------

_sweeper_lock = asyncio.Lock()


async def run_sweeper_once(*, request_id: Optional[str] = None) -> Dict[str, Any]:
    """Run one single-flight sweep of expired holds + NotificationOutbox retries."""
    if _sweeper_lock.locked():
        return {"skipped": True, "reason": "sweep_already_in_progress", "expiredHolds": 0}
    async with _sweeper_lock:
        db = SessionLocal()
        try:
            expired = reconcile_expired_holds(db, request_id=request_id)
            outbox_stats = await process_outbox_batch(db, limit=20)
            return {
                "skipped": False,
                "expiredHolds": expired,
                "outbox": outbox_stats,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        finally:
            db.close()


async def sweeper_loop(stop_event: asyncio.Event) -> None:
    interval = max(10, int(HOLD_SWEEPER_INTERVAL_SECONDS))
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
            break
        except asyncio.TimeoutError:
            try:
                res = await run_sweeper_once()
                if res.get("expiredHolds", 0) > 0:
                    logger.info("Hold sweeper expired %d overdue hold(s).", res["expiredHolds"])
            except Exception as exc:
                logger.warning("Hold sweeper error: %s", type(exc).__name__)
