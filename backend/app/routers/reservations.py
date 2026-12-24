import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import SEED_DEMO_DATA
from ..database import get_db
from ..models import Medicine, Notification, Pharmacy, PharmacyStock, Reservation, User
from ..services.demo_inventory import build_demo_stock_values
from ..schemas import (
    QrVerificationRequest,
    QrVerificationResponse,
    ReservationCreate,
    ReservationSchema,
    ReservationStatusUpdate,
)
from ..security import get_current_user, require_pharmacy_owner
from ..services.freshness import record_inventory_change
from ..services.holds import hold_event_bus

router = APIRouter(prefix="/api/reservations", tags=["Reservations"])

ALLOWED_TRANSITIONS = {
    "Confirmed": {"Ready for pickup", "Picked Up", "Cancelled"},
    "Ready for pickup": {"Picked Up", "Cancelled"},
    "Picked Up": set(),
    "Cancelled": set(),
}


def _iso_utc(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).isoformat()
    return dt.astimezone(timezone.utc).isoformat()


def _to_schema(r: Reservation) -> ReservationSchema:
    token = r.qr_token or f"MSQR-{r.id[-8:].upper()}"
    return ReservationSchema(
        id=r.id,
        code=r.code,
        qrToken=token,
        qrPayload=f"MEDSTASH:{r.code}:{token}",
        userId=r.user_id,
        medicineId=r.medicine_id,
        medicineName=r.medicine_name,
        medicineStrength=r.medicine_strength or "",
        pharmacyId=r.pharmacy_id,
        pharmacyName=r.pharmacy_name,
        pharmacyAddress=r.pharmacy_address or "",
        pharmacyPhone=r.pharmacy_phone or "",
        unitPrice=r.unit_price,
        quantity=r.quantity,
        totalPrice=r.total_price,
        createdAt=r.created_at,
        createdAtIso=_iso_utc(r.created_at_dt),
        pickupDeadline=r.pickup_deadline,
        expiresAtIso=_iso_utc(r.expires_at_dt),
        patientName=r.patient_name,
        patientPhone=r.patient_phone or "",
        timeSlot=r.time_slot,
        status=r.status,
        verifiedAt=_iso_utc(r.verified_at),
    )


def _derive_status_from_qty(quantity: int) -> str:
    if quantity <= 0:
        return "Out of stock"
    if quantity < 5:
        return "Low stock"
    return "Available"


def _generate_unique_code(db: Session) -> str:
    for _ in range(12):
        candidate = f"RES-{secrets.token_hex(3).upper()}"
        if not db.query(Reservation.id).filter(Reservation.code == candidate).first():
            return candidate
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Failed to generate unique pickup code",
    )


def _restore_stock_once(
    db: Session,
    pharmacy_id: str,
    medicine_id: str,
    quantity: int,
    now: datetime,
    *,
    user: Optional[User] = None,
    update_source: str = "reservation_cancel_restore",
    note: Optional[str] = None,
) -> None:
    stock_before = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == medicine_id,
        )
        .first()
    )
    old_status = stock_before.status if stock_before else None
    old_qty = stock_before.quantity if stock_before else None
    old_price = stock_before.price if stock_before else None

    db.query(PharmacyStock).filter(
        PharmacyStock.pharmacy_id == pharmacy_id,
        PharmacyStock.medicine_id == medicine_id,
    ).update(
        {PharmacyStock.quantity: PharmacyStock.quantity + quantity},
        synchronize_session=False,
    )
    if stock_before is not None:
        db.expire(stock_before)
    stock = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.medicine_id == medicine_id,
        )
        .first()
    )
    if stock and stock.quantity is not None:
        stock.status = _derive_status_from_qty(stock.quantity)
        stock.last_updated = now.strftime("%b %d, %H:%M UTC")
        stock.last_updated_at = now
        stock.update_source = update_source
        record_inventory_change(
            db,
            pharmacy_id=pharmacy_id,
            medicine_id=medicine_id,
            user=user,
            update_source=update_source,
            old_status=old_status,
            new_status=stock.status,
            old_quantity=old_qty,
            new_quantity=stock.quantity,
            old_price=old_price,
            new_price=stock.price,
            note=note,
            created_at=now,
        )


@router.get("", response_model=List[ReservationSchema])
def get_reservations(
    status_filter: Optional[str] = Query(None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List reservations scoped to the authenticated patient or pharmacy owner."""
    query = db.query(Reservation)
    if current_user.role == "pharmacy_owner":
        if not current_user.pharmacy_id:
            return []
        query = query.filter(Reservation.pharmacy_id == current_user.pharmacy_id)
    else:
        query = query.filter(Reservation.user_id == current_user.id)

    if status_filter:
        query = query.filter(Reservation.status == status_filter)

    reservations = query.order_by(Reservation.created_at_dt.desc(), Reservation.id.desc()).all()
    return [_to_schema(r) for r in reservations]


def _extract_code_and_token(raw_input: str) -> tuple[str, Optional[str]]:
    clean = raw_input.strip()
    if clean.upper().startswith("MEDSTASH:"):
        parts = clean.split(":", 2)
        code_part = parts[1].strip().upper() if len(parts) > 1 else ""
        token_part = parts[2].strip() if len(parts) > 2 else None
        return code_part, token_part
    if clean.upper().startswith("MSQR-"):
        return "", clean
    return clean.upper(), None


@router.post("/verify-qr", response_model=QrVerificationResponse)
def verify_reservation_qr(
    payload: QrVerificationRequest,
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Verify a reservation QR payload or pickup pass code and prevent duplicate pickup verification."""
    raw_value = payload.codeOrQrPayload.strip()
    if not raw_value:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="QR payload or pass code is required")

    code_part, token_part = _extract_code_and_token(raw_value)
    res: Optional[Reservation] = None

    if token_part:
        res = db.query(Reservation).filter(Reservation.qr_token == token_part).first()
    if not res and code_part:
        res = db.query(Reservation).filter(func.upper(Reservation.code) == code_part).first()

    if not res:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No matching reservation pass or QR token found",
        )

    if res.pharmacy_id != current_user.pharmacy_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This pickup pass belongs to a different pharmacy store",
        )

    if token_part and res.qr_token and res.qr_token != token_part:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="QR token mismatch for this reservation pass",
        )

    if res.status == "Picked Up" or res.verified_at is not None:
        verified_label = res.verified_at.strftime("%b %d, %H:%M UTC") if res.verified_at else "earlier"
        if payload.completePickup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate pickup blocked: reservation {res.code} was already verified and dispensed ({verified_label}).",
            )
        return QrVerificationResponse(
            valid=True,
            alreadyVerified=True,
            canDispense=False,
            message=f"Duplicate pickup prevented: pass {res.code} was already dispensed ({verified_label}).",
            reservation=_to_schema(res),
        )

    if res.status == "Cancelled":
        if payload.completePickup:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Reservation {res.code} was cancelled and cannot be dispensed.",
            )
        return QrVerificationResponse(
            valid=False,
            alreadyVerified=False,
            canDispense=False,
            message=f"Pass {res.code} is cancelled and cannot be fulfilled.",
            reservation=_to_schema(res),
        )

    if payload.completePickup:
        now = datetime.now(timezone.utc)
        old_status = res.status
        updated_rows = (
            db.query(Reservation)
            .filter(
                Reservation.id == res.id,
                Reservation.status == old_status,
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
        if updated_rows == 0:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate pickup blocked: reservation was already verified concurrently.",
            )
        db.commit()
        db.expire(res)
        updated = db.query(Reservation).filter(Reservation.id == res.id).first()
        serialized = _to_schema(updated)
        hold_event_bus.publish(updated.pharmacy_id, "hold_handed_over", serialized.model_dump())
        return QrVerificationResponse(
            valid=True,
            alreadyVerified=False,
            canDispense=False,
            message=f"QR pickup verified & dispensed for {updated.patient_name} ({updated.code}).",
            reservation=serialized,
        )

    return QrVerificationResponse(
        valid=True,
        alreadyVerified=False,
        canDispense=True,
        message=f"Verified active pickup pass {res.code} for {res.patient_name}. Ready to dispense.",
        reservation=_to_schema(res),
    )


@router.get("/verify/{code}", response_model=ReservationSchema)
def verify_reservation_code(
    code: str,
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Verify an exact pickup code for the authenticated pharmacy owner's store."""
    clean_code = code.strip().upper()
    if not clean_code:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pickup code is required")

    res = (
        db.query(Reservation)
        .filter(
            Reservation.pharmacy_id == current_user.pharmacy_id,
            func.upper(Reservation.code) == clean_code,
        )
        .first()
    )
    if not res:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No reservation found matching code '{code}' for your pharmacy",
        )

    return _to_schema(res)


@router.post("", response_model=ReservationSchema, status_code=status.HTTP_201_CREATED)
def create_reservation(
    data: ReservationCreate,
    idempotency_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a validated medicine reservation transactionally with idempotency and atomic stock check."""
    if current_user.role == "pharmacy_owner" and current_user.pharmacy_id != data.pharmacyId:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pharmacy owners can only record counter sales for their own pharmacy",
        )

    raw_idem = (idempotency_header or data.idempotencyKey or "").strip()
    scoped_idem_key = f"{current_user.id}:{raw_idem}" if raw_idem else None

    if scoped_idem_key:
        existing_res = (
            db.query(Reservation)
            .filter(Reservation.idempotency_key == scoped_idem_key)
            .first()
        )
        if existing_res:
            return _to_schema(existing_res)

    if data.pharmacyId.startswith(("osm-", "geoapify-", "mapbox-")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Counter holds are not available for unverified external map pharmacies.",
        )

    pharmacy = db.query(Pharmacy).filter(Pharmacy.id == data.pharmacyId).first()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found")

    medicine = db.query(Medicine).filter(Medicine.id == data.medicineId).first()
    if not medicine:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    # For extended reference catalog items (dataset_import) at demo stores only,
    # materialize a deterministic demo stock row on demand so all 12,000+ catalog
    # medicines can be reserved without bloating GET /api/pharmacies.
    if SEED_DEMO_DATA and pharmacy.is_demo and (medicine.source == "dataset_import"):
        existing_stock = (
            db.query(PharmacyStock.pharmacy_id)
            .filter(
                PharmacyStock.pharmacy_id == data.pharmacyId,
                PharmacyStock.medicine_id == data.medicineId,
            )
            .first()
        )
        if not existing_stock:
            demo_vals = build_demo_stock_values(data.pharmacyId, medicine)
            now_init = datetime.now(timezone.utc)
            try:
                with db.begin_nested():
                    db.add(PharmacyStock(**demo_vals, last_updated_at=now_init))
                    db.flush()
            except IntegrityError:
                pass

    # Atomic conditional stock deduction prevents overselling under concurrent requests
    updated_rows = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == data.pharmacyId,
            PharmacyStock.medicine_id == data.medicineId,
            PharmacyStock.status != "Out of stock",
            PharmacyStock.status != "Unknown",
            PharmacyStock.quantity.isnot(None),
            PharmacyStock.price.isnot(None),
            PharmacyStock.quantity >= data.quantity,
        )
        .update(
            {PharmacyStock.quantity: PharmacyStock.quantity - data.quantity},
            synchronize_session=False,
        )
    )

    if updated_rows == 0:
        db.rollback()
        stock_check = (
            db.query(PharmacyStock)
            .filter(
                PharmacyStock.pharmacy_id == data.pharmacyId,
                PharmacyStock.medicine_id == data.medicineId,
            )
            .first()
        )
        if not stock_check:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"{medicine.name} is not stocked at {pharmacy.name}",
            )
        if stock_check.price is None or stock_check.quantity is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Inventory pricing or quantity is unavailable for {medicine.name} at {pharmacy.name}",
            )
        if stock_check.status == "Out of stock" or stock_check.quantity == 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{medicine.name} is currently out of stock at {pharmacy.name}",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Insufficient stock for {medicine.name}: only {stock_check.quantity} unit(s) available",
        )

    stock = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == data.pharmacyId,
            PharmacyStock.medicine_id == data.medicineId,
        )
        .first()
    )
    if not stock or stock.quantity is None or stock.price is None:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Medicine inventory unavailable")

    now = datetime.now(timezone.utc)
    old_qty = (stock.quantity or 0) + data.quantity
    old_status = _derive_status_from_qty(old_qty)
    deduct_source = "walkin_sale" if current_user.role == "pharmacy_owner" else "reservation_hold"

    stock.status = _derive_status_from_qty(stock.quantity)
    stock.last_updated = now.strftime("%b %d, %H:%M UTC")
    stock.last_updated_at = now
    stock.update_source = deduct_source

    unit_price = round(float(stock.price), 2)
    total_price = round(unit_price * data.quantity, 2)
    reservation_code = _generate_unique_code(db)
    qr_token = f"MSQR-{secrets.token_urlsafe(9)}"
    reservation_id = f"res-{uuid.uuid4().hex[:12]}"
    deadline = now + timedelta(hours=24)

    record_inventory_change(
        db,
        pharmacy_id=pharmacy.id,
        medicine_id=medicine.id,
        user=current_user,
        update_source=deduct_source,
        old_status=old_status,
        new_status=stock.status,
        old_quantity=old_qty,
        new_quantity=stock.quantity,
        old_price=unit_price,
        new_price=unit_price,
        note=f"Reserved {data.quantity}x ({reservation_code})",
        created_at=now,
    )

    reservation = Reservation(
        id=reservation_id,
        code=reservation_code,
        qr_token=qr_token,
        idempotency_key=scoped_idem_key,
        user_id=current_user.id,
        medicine_id=medicine.id,
        medicine_name=medicine.name,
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
        pickup_deadline=deadline.strftime("%b %d, %I:%M %p"),
        expires_at_dt=deadline,
        patient_name=data.patientName.strip(),
        patient_phone=(data.patientPhone or "").strip(),
        time_slot=data.timeSlot.strip(),
        status="Confirmed",
    )
    db.add(reservation)
    db.add(
        Notification(
            id=f"notif-{uuid.uuid4().hex[:12]}",
            user_id=current_user.id,
            category="reservation",
            medicine_id=medicine.id,
            pharmacy_id=pharmacy.id,
            title=f"Hold Confirmed: {reservation_code}",
            message=f"{data.quantity}x {medicine.name} reserved at {pharmacy.name}.",
            time=now.strftime("%b %d, %H:%M UTC"),
            created_at_dt=now,
            read=False,
        )
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if scoped_idem_key:
            existing_res = (
                db.query(Reservation)
                .filter(Reservation.idempotency_key == scoped_idem_key)
                .first()
            )
            if existing_res:
                return _to_schema(existing_res)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reservation could not be completed due to a concurrent conflict; please retry",
        )

    db.refresh(reservation)
    serialized = _to_schema(reservation)
    hold_event_bus.publish(reservation.pharmacy_id, "hold_created", serialized.model_dump())
    return serialized


@router.patch("/{reservation_id}/status", response_model=ReservationSchema)
def update_reservation_status(
    reservation_id: str,
    status_update: ReservationStatusUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Atomically transition reservation status and restore stock at most once on cancellation."""
    res = db.query(Reservation).filter(Reservation.id == reservation_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    if current_user.role == "pharmacy_owner":
        if res.pharmacy_id != current_user.pharmacy_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized for this pharmacy's reservation",
            )
    else:
        if res.user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to modify this reservation",
            )
        if status_update.status != "Cancelled":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Patients can only cancel their own reservations",
            )

    old_status = res.status
    new_status = status_update.status
    if new_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot transition reservation from '{old_status}' to '{new_status}'",
        )

    now = datetime.now(timezone.utc)
    update_fields = {Reservation.status: new_status}
    if new_status == "Picked Up":
        update_fields[Reservation.verified_at] = now
        update_fields[Reservation.verified_by_user_id] = current_user.id

    # Atomic state guard ensures stock restoration or pickup completion cannot run twice concurrently
    transition_filter = [
        Reservation.id == reservation_id,
        Reservation.status == old_status,
    ]
    if new_status == "Picked Up":
        transition_filter.append(Reservation.verified_at.is_(None))

    transitioned = (
        db.query(Reservation)
        .filter(*transition_filter)
        .update(update_fields, synchronize_session=False)
    )
    if transitioned == 0:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reservation status changed concurrently; please refresh",
        )

    if old_status in ("Confirmed", "Ready for pickup") and new_status == "Cancelled":
        _restore_stock_once(
            db,
            res.pharmacy_id,
            res.medicine_id,
            res.quantity,
            now,
            user=current_user,
            update_source="reservation_cancel_restore",
            note=f"Cancelled hold {res.code}",
        )

    db.commit()
    db.expire(res)
    updated = db.query(Reservation).filter(Reservation.id == reservation_id).first()
    serialized = _to_schema(updated)
    if new_status == "Picked Up":
        hold_event_bus.publish(updated.pharmacy_id, "hold_handed_over", serialized.model_dump())
    elif new_status == "Cancelled":
        hold_event_bus.publish(updated.pharmacy_id, "hold_cancelled", serialized.model_dump())
    return serialized


@router.delete("/{reservation_id}")
def delete_reservation(
    reservation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete an uncompleted reservation atomically and restore stock if active."""
    res = db.query(Reservation).filter(Reservation.id == reservation_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    if current_user.role == "pharmacy_owner":
        if res.pharmacy_id != current_user.pharmacy_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized for this pharmacy's reservation",
            )
    elif res.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to delete this reservation",
        )

    if res.status == "Picked Up":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Completed reservations cannot be deleted",
        )

    old_status = res.status
    deleted_rows = (
        db.query(Reservation)
        .filter(Reservation.id == reservation_id, Reservation.status == old_status)
        .delete(synchronize_session=False)
    )
    if deleted_rows == 0:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reservation was modified concurrently; please refresh",
        )

    if old_status in ("Confirmed", "Ready for pickup"):
        _restore_stock_once(
            db,
            res.pharmacy_id,
            res.medicine_id,
            res.quantity,
            datetime.now(timezone.utc),
            user=current_user,
            update_source="reservation_delete_restore",
            note=f"Deleted hold {res.code}",
        )

    db.commit()
    hold_event_bus.publish(
        res.pharmacy_id,
        "hold_cancelled",
        {"id": reservation_id, "pharmacyId": res.pharmacy_id, "medicineId": res.medicine_id},
    )
    return {"message": f"Reservation {reservation_id} deleted"}
