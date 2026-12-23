"""Phase 6 routers: Counter Hold Pass lifecycle, Pharmacy SSE/ETag queue, and Cron sweeper webhook."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import hmac
import json
import secrets
from typing import Any, Dict, Literal, Optional
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import CRON_SECRET, HOLD_DURATION_MINUTES, HOLD_MAX_ACTIVE_PER_PATIENT
from ..database import get_db
from ..models import Medicine, Notification, Pharmacy, PharmacyStock, Reservation, User
from ..security import get_current_user, require_pharmacy_owner
from ..services.envelope import build_meta, send_success
from ..services.freshness import record_inventory_change
from ..services.holds import (
    ACTIVE_DB_STATUSES,
    DB_FILTER_FOR_CANONICAL,
    build_signed_qr_payload,
    compute_holds_etag,
    create_stream_ticket,
    ensure_utc,
    hold_event_bus,
    reconcile_expired_holds,
    run_sweeper_once,
    serialize_hold,
    to_hold_status,
    verify_signed_qr_payload,
    verify_stream_ticket,
)
from ..services.notifications import process_outbox_batch, send_email_with_fallback

holds_router = APIRouter(prefix="/api/holds", tags=["Counter Holds"])
pharmacy_holds_router = APIRouter(prefix="/api/pharmacy/holds", tags=["Pharmacy Holds Queue"])
internal_router = APIRouter(prefix="/api/internal", tags=["Internal Cron"])


class HoldCreateRequest(BaseModel):
    medicineId: str = Field(..., min_length=1, max_length=120)
    pharmacyId: str = Field(..., min_length=1, max_length=120)
    quantity: int = Field(default=1, ge=1, le=10)
    patientName: Optional[str] = Field(default=None, max_length=120)
    patientPhone: Optional[str] = Field(default="", max_length=30)
    timeSlot: str = Field(default="Within 30 mins", min_length=2, max_length=80)
    idempotencyKey: Optional[str] = Field(default=None, min_length=4, max_length=128)


class HoldHandoverRequest(BaseModel):
    codeOrQrPayload: str = Field(..., min_length=3, max_length=256)


def _derive_status_from_qty(quantity: int, threshold: int = 5) -> str:
    if quantity <= 0:
        return "Out of stock"
    if quantity <= threshold:
        return "Low stock"
    return "Available"


def _generate_hold_code(db: Session) -> str:
    for _ in range(12):
        candidate = f"HLD-{secrets.token_hex(3).upper()}"
        if not db.query(Reservation.id).filter(Reservation.code == candidate).first():
            return candidate
    raise HTTPException(status_code=500, detail="Failed to generate unique hold code.")


@holds_router.post("", status_code=status.HTTP_201_CREATED)
async def create_hold(
    request: Request,
    data: HoldCreateRequest,
    idempotency_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a 30-minute Counter Hold Pass with server clock, HMAC QR, and atomic stock lock."""
    # Block unverified external/OSM stores explicitly
    if data.pharmacyId.startswith(("osm-", "geoapify-", "mapbox-")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Counter holds are disabled for unverified external map pharmacies.",
        )

    raw_idem = (idempotency_header or data.idempotencyKey or "").strip()
    scoped_idem = f"hold:{current_user.id}:{raw_idem}" if raw_idem else None
    if scoped_idem:
        existing = db.query(Reservation).filter(Reservation.idempotency_key == scoped_idem).first()
        if existing:
            return send_success(
                serialize_hold(existing, idempotent_replay=True),
                build_meta(source="live", provider="medstash_db"),
                status_code=201,
            )

    pharmacy = db.query(Pharmacy).filter(Pharmacy.id == data.pharmacyId).first()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found.")
    if pharmacy.is_demo or pharmacy.data_source in ("openstreetmap", "geoapify", "mapbox"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Counter holds are only enabled for live registered partner pharmacies (holdsEnabled=true).",
        )

    # Layer 1 lazy reconcile before counting active holds or checking stock
    now = datetime.now(timezone.utc)
    reconcile_expired_holds(db, pharmacy_id=pharmacy.id, user_id=current_user.id, now=now)

    active_count = (
        db.query(Reservation)
        .filter(
            Reservation.user_id == current_user.id,
            Reservation.status.in_(ACTIVE_DB_STATUSES),
        )
        .count()
    )
    if active_count >= HOLD_MAX_ACTIVE_PER_PATIENT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Active hold limit reached ({HOLD_MAX_ACTIVE_PER_PATIENT}). Pick up or cancel an existing hold first.",
        )

    medicine = db.query(Medicine).filter(Medicine.id == data.medicineId).first()
    if not medicine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found.")

    # Atomic conditional stock decrement prevents race-condition overselling
    updated_rows = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy.id,
            PharmacyStock.medicine_id == medicine.id,
            PharmacyStock.status != "Out of stock",
            PharmacyStock.status != "Unknown",
            PharmacyStock.quantity.isnot(None),
            PharmacyStock.price.isnot(None),
            PharmacyStock.quantity >= data.quantity,
        )
        .update(
            {
                PharmacyStock.quantity: PharmacyStock.quantity - data.quantity,
                PharmacyStock.version: PharmacyStock.version + 1,
            },
            synchronize_session=False,
        )
    )
    if updated_rows == 0:
        db.rollback()
        stock_check = (
            db.query(PharmacyStock)
            .filter(PharmacyStock.pharmacy_id == pharmacy.id, PharmacyStock.medicine_id == medicine.id)
            .first()
        )
        if not stock_check:
            raise HTTPException(status_code=404, detail=f"{medicine.name} is not stocked at {pharmacy.name}.")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Out of stock or insufficient units for {medicine.name}. Available: {stock_check.quantity or 0}.",
        )

    stock = (
        db.query(PharmacyStock)
        .filter(PharmacyStock.pharmacy_id == pharmacy.id, PharmacyStock.medicine_id == medicine.id)
        .first()
    )
    old_qty = int((stock.quantity or 0) + data.quantity)
    threshold = int(pharmacy.low_stock_threshold or 5)
    old_status = _derive_status_from_qty(old_qty, threshold)
    stock.status = _derive_status_from_qty(int(stock.quantity or 0), threshold)
    stock.last_updated = now.strftime("%b %d, %H:%M UTC")
    stock.last_updated_at = now
    stock.update_source = "reservation_hold"

    unit_price = round(float(stock.price), 2)
    total_price = round(unit_price * data.quantity, 2)
    hold_id = f"res-{uuid.uuid4().hex[:12]}"
    code = _generate_hold_code(db)
    qr_token = f"MSQR-{secrets.token_urlsafe(9)}"
    expires_at = now + timedelta(minutes=HOLD_DURATION_MINUTES)
    req_id = getattr(request.state, "request_id", None)

    res = Reservation(
        id=hold_id,
        code=code,
        qr_token=qr_token,
        idempotency_key=scoped_idem,
        user_id=current_user.id,
        medicine_id=medicine.id,
        medicine_name=medicine.name,
        medicine_generic=medicine.generic,
        medicine_strength=medicine.strength,
        pharmacy_id=pharmacy.id,
        pharmacy_name=pharmacy.name,
        pharmacy_address=pharmacy.address,
        pharmacy_phone=pharmacy.phone or "",
        unit_price=unit_price,
        quantity=data.quantity,
        total_price=total_price,
        created_at=now.strftime("%b %d, %Y, %I:%M %p"),
        created_at_dt=now,
        pickup_deadline=expires_at.strftime("%b %d, %I:%M %p"),
        expires_at_dt=expires_at,
        patient_name=(data.patientName or current_user.name or "Patient").strip(),
        patient_phone=(data.patientPhone or "").strip(),
        time_slot=data.timeSlot.strip(),
        status="Confirmed",
    )
    _, qr_sig = build_signed_qr_payload(res)
    res.qr_signature = qr_sig
    db.add(res)

    record_inventory_change(
        db,
        pharmacy_id=pharmacy.id,
        medicine_id=medicine.id,
        user=current_user,
        update_source="reservation_hold",
        action="HOLD_CREATED",
        request_id=req_id,
        old_status=old_status,
        new_status=stock.status,
        old_quantity=old_qty,
        new_quantity=int(stock.quantity or 0),
        old_price=unit_price,
        new_price=unit_price,
        note=f"Counter hold {code} ({data.quantity}x, expires {expires_at.strftime('%H:%M UTC')})",
        created_at=now,
    )
    db.add(
        Notification(
            id=f"notif-{uuid.uuid4().hex[:12]}",
            user_id=current_user.id,
            category="reservation",
            medicine_id=medicine.id,
            pharmacy_id=pharmacy.id,
            title=f"Hold Pass Ready: {code}",
            message=f"{data.quantity}x {medicine.name} held at {pharmacy.name} for {HOLD_DURATION_MINUTES} min.",
            time=now.strftime("%b %d, %H:%M UTC"),
            created_at_dt=now,
            read=False,
        )
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if scoped_idem:
            replay = db.query(Reservation).filter(Reservation.idempotency_key == scoped_idem).first()
            if replay:
                return send_success(
                    serialize_hold(replay, idempotent_replay=True),
                    build_meta(source="live", provider="medstash_db"),
                    status_code=201,
                )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Concurrent conflict creating hold; please retry.",
        )

    db.refresh(res)
    serialized = serialize_hold(res)
    hold_event_bus.publish(pharmacy.id, "hold_created", serialized)

    # Best-effort Phase 2 email notification (never fails hold creation if providers are down)
    try:
        await send_email_with_fallback(
            db,
            to_email=current_user.email,
            subject=f"MedStash Hold Pass {code} ({medicine.name})",
            body=f"Your hold for {data.quantity}x {medicine.name} at {pharmacy.name} expires at {expires_at.isoformat()}.",
            template="hold_created",
            payload={"holdId": res.id, "code": code},
        )
    except Exception:
        pass

    return send_success(serialized, build_meta(source="live", provider="medstash_db"), status_code=201)


@holds_router.get("/{hold_id}")
def get_hold(
    hold_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reconcile_expired_holds(db, user_id=current_user.id if current_user.role != "pharmacy_owner" else None)
    res = db.query(Reservation).filter(Reservation.id == hold_id).first()
    if not res:
        raise HTTPException(status_code=404, detail="Hold not found.")
    if current_user.role == "pharmacy_owner":
        if res.pharmacy_id != current_user.pharmacy_id:
            raise HTTPException(status_code=403, detail="Not authorized for this pharmacy's hold.")
    elif res.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to view this hold.")
    return send_success(serialize_hold(res), build_meta(source="live", provider="medstash_db"))


@holds_router.post("/{hold_id}/handover")
def handover_hold(
    request: Request,
    hold_id: str,
    payload: HoldHandoverRequest,
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Transition PENDING -> HANDED_OVER after validating HMAC-signed QR payload and expiry."""
    now = datetime.now(timezone.utc)
    reconcile_expired_holds(db, pharmacy_id=current_user.pharmacy_id, now=now)

    res = db.query(Reservation).filter(Reservation.id == hold_id).first()
    if not res:
        raise HTTPException(status_code=404, detail="Hold not found.")
    if res.pharmacy_id != current_user.pharmacy_id:
        raise HTTPException(status_code=403, detail="This hold belongs to another pharmacy.")

    if res.status not in ACTIVE_DB_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid transition: hold is already {to_hold_status(res.status)}.",
        )

    valid, reason = verify_signed_qr_payload(payload.codeOrQrPayload, res)
    if not valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reason)

    updated = (
        db.query(Reservation)
        .filter(
            Reservation.id == hold_id,
            Reservation.status.in_(ACTIVE_DB_STATUSES),
            Reservation.verified_at.is_(None),
        )
        .update(
            {
                Reservation.status: "Picked Up",
                Reservation.verified_at: now,
                Reservation.verified_by_user_id: current_user.id,
            },
            synchronize_session=False,
        )
    )
    if updated == 0:
        db.rollback()
        raise HTTPException(status_code=409, detail="Hold was already processed concurrently.")

    stock = (
        db.query(PharmacyStock)
        .filter(PharmacyStock.pharmacy_id == res.pharmacy_id, PharmacyStock.medicine_id == res.medicine_id)
        .first()
    )
    req_id = getattr(request.state, "request_id", None)
    record_inventory_change(
        db,
        pharmacy_id=res.pharmacy_id,
        medicine_id=res.medicine_id,
        user=current_user,
        update_source="hold_handover",
        action="HOLD_HANDED_OVER",
        request_id=req_id,
        old_status=stock.status if stock else None,
        new_status=stock.status if stock else "Unknown",
        old_quantity=stock.quantity if stock else None,
        new_quantity=stock.quantity if stock else None,
        old_price=res.unit_price,
        new_price=res.unit_price,
        note=f"Handed over hold {res.code} ({reason})",
        created_at=now,
    )
    db.commit()
    db.expire(res)
    refreshed = db.query(Reservation).filter(Reservation.id == hold_id).first()
    serialized = serialize_hold(refreshed)
    hold_event_bus.publish(res.pharmacy_id, "hold_handed_over", serialized)
    return send_success(serialized, build_meta(source="live", provider="medstash_db"))


@holds_router.post("/{hold_id}/cancel")
def cancel_hold(
    request: Request,
    hold_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Transition PENDING -> CANCELLED atomically, restoring stock AT MOST ONCE."""
    now = datetime.now(timezone.utc)
    reconcile_expired_holds(db, now=now)

    res = db.query(Reservation).filter(Reservation.id == hold_id).first()
    if not res:
        raise HTTPException(status_code=404, detail="Hold not found.")
    if current_user.role == "pharmacy_owner":
        if res.pharmacy_id != current_user.pharmacy_id:
            raise HTTPException(status_code=403, detail="Not authorized for this pharmacy's hold.")
    elif res.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to cancel this hold.")

    if res.status not in ACTIVE_DB_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot cancel hold in state {to_hold_status(res.status)}.",
        )

    updated = (
        db.query(Reservation)
        .filter(
            Reservation.id == hold_id,
            Reservation.status.in_(ACTIVE_DB_STATUSES),
        )
        .update({Reservation.status: "Cancelled"}, synchronize_session=False)
    )
    if updated == 0:
        db.rollback()
        raise HTTPException(status_code=409, detail="Hold was already cancelled, handed over, or expired.")

    stock_before = (
        db.query(PharmacyStock)
        .filter(PharmacyStock.pharmacy_id == res.pharmacy_id, PharmacyStock.medicine_id == res.medicine_id)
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
        .filter(PharmacyStock.pharmacy_id == res.pharmacy_id, PharmacyStock.medicine_id == res.medicine_id)
        .first()
    )
    req_id = getattr(request.state, "request_id", None)
    if stock and stock.quantity is not None:
        stock.status = _derive_status_from_qty(stock.quantity)
        stock.last_updated = now.strftime("%b %d, %H:%M UTC")
        stock.last_updated_at = now
        stock.update_source = "reservation_cancel_restore"
        record_inventory_change(
            db,
            pharmacy_id=res.pharmacy_id,
            medicine_id=res.medicine_id,
            user=current_user,
            update_source="reservation_cancel_restore",
            action="HOLD_CANCELLED",
            request_id=req_id,
            old_status=old_status,
            new_status=stock.status,
            old_quantity=old_qty,
            new_quantity=stock.quantity,
            old_price=old_price,
            new_price=stock.price,
            note=f"Cancelled hold {res.code}; restored {res.quantity} unit(s).",
            created_at=now,
        )

    db.commit()
    db.expire(res)
    refreshed = db.query(Reservation).filter(Reservation.id == hold_id).first()
    serialized = serialize_hold(refreshed)
    hold_event_bus.publish(res.pharmacy_id, "hold_cancelled", serialized)
    return send_success(serialized, build_meta(source="live", provider="medstash_db"))


# ---------------------------------------------------------------------------
# Pharmacy Queue: Polling with ETag / 304 + SSE Stream with Ticket Auth
# ---------------------------------------------------------------------------

@pharmacy_holds_router.get("")
def poll_pharmacy_holds(
    request: Request,
    status_filter: Optional[Literal["PENDING", "HANDED_OVER", "CANCELLED", "EXPIRED"]] = Query(None, alias="status"),
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Polling fallback for the Pharmacy Patient Pickups queue with ETag / 304 Not Modified support."""
    reconcile_expired_holds(db, pharmacy_id=current_user.pharmacy_id)

    q = db.query(Reservation).filter(Reservation.pharmacy_id == current_user.pharmacy_id)
    if status_filter:
        q = q.filter(Reservation.status.in_(DB_FILTER_FOR_CANONICAL[status_filter]))
    rows = q.order_by(Reservation.created_at_dt.desc(), Reservation.id.desc()).all()
    items = [serialize_hold(r) for r in rows]
    etag = compute_holds_etag(items)

    inm = (request.headers.get("if-none-match") or "").strip()
    if inm and inm == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})

    resp = send_success(items, build_meta(source="live", provider="medstash_db"))
    resp.headers["ETag"] = etag
    resp.headers["Cache-Control"] = "private, no-cache"
    return resp


@pharmacy_holds_router.post("/stream-ticket")
def issue_stream_ticket(current_user: User = Depends(require_pharmacy_owner)):
    """Issue a short-lived (120s) HMAC-signed ticket for authenticating the SSE EventSource stream."""
    ticket = create_stream_ticket(current_user.id, str(current_user.pharmacy_id), ttl_seconds=120)
    return send_success({"ticket": ticket, "expiresInSeconds": 120}, build_meta(source="live", provider="medstash_api"))


@pharmacy_holds_router.get("/stream")
async def stream_pharmacy_holds(
    request: Request,
    ticket: str = Query(..., min_length=10),
):
    """Server-Sent Events stream for live pharmacy hold updates with proxy keep-alive pings."""
    verified = verify_stream_ticket(ticket)
    if not verified:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired stream ticket.")
    _user_id, pharmacy_id = verified
    queue = hold_event_bus.subscribe(pharmacy_id)

    async def event_generator():
        try:
            yield f"event: connected\ndata: {json.dumps({'pharmacyId': pharmacy_id})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: {msg['event']}\ndata: {json.dumps(msg)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            hold_event_bus.unsubscribe(pharmacy_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ---------------------------------------------------------------------------
# Layer 3: External Cron Webhook (protected by constant-time CRON_SECRET)
# ---------------------------------------------------------------------------

@internal_router.post("/sweep-expired-holds")
async def sweep_expired_holds_webhook(
    request: Request,
    x_cron_secret: Optional[str] = Header(default=None, alias="X-Cron-Secret"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
):
    """External cron webhook: atomically expires overdue holds & retries NotificationOutbox."""
    if not CRON_SECRET:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="CRON_SECRET is not configured on this server.",
        )

    provided = (x_cron_secret or "").strip()
    if not provided and authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()

    if not provided or not hmac.compare_digest(provided, CRON_SECRET):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing CRON_SECRET.",
        )

    req_id = getattr(request.state, "request_id", None)
    expired = reconcile_expired_holds(db, request_id=req_id)
    outbox = await process_outbox_batch(db, limit=25)
    return send_success(
        {"expiredHolds": expired, "outbox": outbox},
        build_meta(source="live", provider="cron_sweeper"),
        status_code=200,
    )
