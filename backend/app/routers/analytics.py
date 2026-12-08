from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import PharmacyStock, Reservation, User
from ..security import require_pharmacy_owner

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/summary")
def get_analytics_summary(
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Return operational analytics scoped to the authenticated owner's pharmacy."""
    pharmacy_id = current_user.pharmacy_id
    total_medicines = db.query(PharmacyStock).filter(PharmacyStock.pharmacy_id == pharmacy_id).count()
    active_reservations = (
        db.query(Reservation)
        .filter(
            Reservation.pharmacy_id == pharmacy_id,
            Reservation.status.in_(["Confirmed", "Ready for pickup"]),
        )
        .count()
    )
    completed_reservations = (
        db.query(Reservation)
        .filter(
            Reservation.pharmacy_id == pharmacy_id,
            Reservation.status == "Picked Up",
        )
        .count()
    )
    low_stock_count = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.status == "Low stock",
        )
        .count()
    )
    out_of_stock_count = (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id == pharmacy_id,
            PharmacyStock.status == "Out of stock",
        )
        .count()
    )

    return {
        "pharmacyId": pharmacy_id,
        "totalMedicines": total_medicines,
        "totalPharmacies": 1,
        "activeReservations": active_reservations,
        "completedReservations": completed_reservations,
        "lowStockCount": low_stock_count,
        "outOfStockCount": out_of_stock_count,
    }
