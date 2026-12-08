import uuid
from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AlertPreference, Medicine, Notification, Pharmacy, PharmacyStock, SavedMedicine, User
from ..schemas import (
    AlertPreferenceSchema,
    AlertPreferenceUpdateRequest,
    SavedMedicineSchema,
    SavedMedicineUpsertRequest,
)
from ..security import get_current_user

router = APIRouter(prefix="/api/alerts", tags=["Availability Alerts"])


def _get_or_create_preferences(db: Session, user_id: str) -> AlertPreference:
    pref = db.query(AlertPreference).filter(AlertPreference.user_id == user_id).first()
    if not pref:
        pref = AlertPreference(
            user_id=user_id,
            in_app_alerts_enabled=True,
            notify_restock=True,
            notify_low_stock=False,
            notify_price_drop=False,
            verified_stores_only=True,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(pref)
        db.commit()
        db.refresh(pref)
    return pref


def _pref_to_schema(pref: AlertPreference) -> AlertPreferenceSchema:
    return AlertPreferenceSchema(
        inAppAlertsEnabled=pref.in_app_alerts_enabled,
        notifyRestock=pref.notify_restock,
        notifyLowStock=pref.notify_low_stock,
        notifyPriceDrop=pref.notify_price_drop,
        verifiedStoresOnly=pref.verified_stores_only,
        updatedAt=pref.updated_at.isoformat() if pref.updated_at else None,
    )


@router.get("/saved", response_model=List[SavedMedicineSchema])
def list_saved_medicines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(SavedMedicine)
        .filter(SavedMedicine.user_id == current_user.id)
        .order_by(SavedMedicine.created_at.desc())
        .all()
    )
    return [
        SavedMedicineSchema(
            id=r.id,
            medicineId=r.medicine_id,
            alertEnabled=bool(r.alert_enabled),
            createdAt=r.created_at.isoformat() if r.created_at else "",
        )
        for r in rows
    ]


@router.put("/saved/{medicine_id}", response_model=SavedMedicineSchema)
def upsert_saved_medicine(
    medicine_id: str,
    payload: SavedMedicineUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    med = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")

    _get_or_create_preferences(db, current_user.id)

    row = (
        db.query(SavedMedicine)
        .filter(SavedMedicine.user_id == current_user.id, SavedMedicine.medicine_id == medicine_id)
        .first()
    )
    if not row:
        row = SavedMedicine(
            id=f"saved-{uuid.uuid4().hex[:12]}",
            user_id=current_user.id,
            medicine_id=medicine_id,
            alert_enabled=bool(payload.alertEnabled),
            created_at=datetime.now(timezone.utc),
        )
        db.add(row)
    else:
        row.alert_enabled = bool(payload.alertEnabled)

    db.commit()
    db.refresh(row)
    return SavedMedicineSchema(
        id=row.id,
        medicineId=row.medicine_id,
        alertEnabled=bool(row.alert_enabled),
        createdAt=row.created_at.isoformat() if row.created_at else "",
    )


@router.delete("/saved/{medicine_id}")
def delete_saved_medicine(
    medicine_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = (
        db.query(SavedMedicine)
        .filter(SavedMedicine.user_id == current_user.id, SavedMedicine.medicine_id == medicine_id)
        .first()
    )
    if row:
        db.delete(row)
        db.commit()
    return {"message": "Saved medicine removed", "medicineId": medicine_id}


@router.get("/preferences", response_model=AlertPreferenceSchema)
def get_alert_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = _get_or_create_preferences(db, current_user.id)
    return _pref_to_schema(pref)


@router.put("/preferences", response_model=AlertPreferenceSchema)
def update_alert_preferences(
    payload: AlertPreferenceUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = _get_or_create_preferences(db, current_user.id)
    pref.in_app_alerts_enabled = bool(payload.inAppAlertsEnabled)
    pref.notify_restock = bool(payload.notifyRestock)
    pref.notify_low_stock = bool(payload.notifyLowStock)
    pref.notify_price_drop = bool(payload.notifyPriceDrop)
    pref.verified_stores_only = bool(payload.verifiedStoresOnly)
    pref.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(pref)
    return _pref_to_schema(pref)


def dispatch_stock_availability_alerts(
    db: Session,
    *,
    pharmacy: Pharmacy,
    medicine: Medicine,
    stock: PharmacyStock,
    actor_user_id: str,
    old_status: str | None,
    old_quantity: int | None,
    old_price: float | None,
    now: datetime,
) -> int:
    """Create genuine availability alert notifications for users who saved this medicine."""
    new_qty = stock.quantity or 0
    became_available = (
        old_status in (None, "Out of stock", "Unknown") or (old_quantity or 0) == 0
    ) and (stock.status in ("Available", "Low stock") and new_qty > 0)
    became_low_stock = old_status == "Available" and stock.status == "Low stock" and new_qty > 0
    price_dropped = (
        old_price is not None
        and stock.price is not None
        and stock.price < old_price
        and new_qty > 0
    )

    if not (became_available or became_low_stock or price_dropped):
        return 0

    subscribers = (
        db.query(SavedMedicine)
        .filter(
            SavedMedicine.medicine_id == medicine.id,
            SavedMedicine.alert_enabled == True,  # noqa: E712
            SavedMedicine.user_id != actor_user_id,
        )
        .all()
    )
    if not subscribers:
        return 0

    user_ids = [s.user_id for s in subscribers]
    prefs_map = {
        p.user_id: p
        for p in db.query(AlertPreference).filter(AlertPreference.user_id.in_(user_ids)).all()
    }

    created_count = 0
    time_label = now.strftime("%b %d, %H:%M UTC")
    is_verified_stock = bool(stock.inventory_verified and not pharmacy.is_demo)

    for sub in subscribers:
        pref = prefs_map.get(sub.user_id)
        in_app = pref.in_app_alerts_enabled if pref else True
        notify_restock = pref.notify_restock if pref else True
        notify_low = pref.notify_low_stock if pref else False
        notify_price = pref.notify_price_drop if pref else False
        verified_only = pref.verified_stores_only if pref else True

        if not in_app:
            continue
        if verified_only and not is_verified_stock:
            continue

        title = None
        message = None
        if became_available and notify_restock:
            title = f"{medicine.name} Back in Stock"
            message = f"{pharmacy.name} updated stock: {new_qty} units available at ₹{stock.price}."
        elif became_low_stock and notify_low:
            title = f"Low Stock Alert: {medicine.name}"
            message = f"Only {new_qty} units left at {pharmacy.name} (₹{stock.price})."
        elif price_dropped and notify_price:
            title = f"Price Drop: {medicine.name}"
            message = f"{pharmacy.name} lowered price from ₹{old_price} to ₹{stock.price} ({new_qty} in stock)."

        if title and message:
            db.add(
                Notification(
                    id=f"notif-{uuid.uuid4().hex[:12]}",
                    user_id=sub.user_id,
                    category="availability_alert",
                    medicine_id=medicine.id,
                    pharmacy_id=pharmacy.id,
                    title=title,
                    message=message,
                    time=time_label,
                    created_at_dt=now,
                    read=False,
                )
            )
            created_count += 1

    return created_count
