from fastapi import APIRouter, Depends
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Pharmacy, PharmacyStock, Reservation, User
from ..security import require_pharmacy_owner
from ..services.holds import reconcile_expired_holds

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/summary")
def get_analytics_summary(
    current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Single-pass KPI aggregation scoped strictly to the authenticated owner's pharmacy."""
    pharmacy_id = current_user.pharmacy_id
    reconcile_expired_holds(db, pharmacy_id=pharmacy_id)
    pharmacy = db.query(Pharmacy.low_stock_threshold).filter(Pharmacy.id == pharmacy_id).first()
    threshold = int(pharmacy.low_stock_threshold) if (pharmacy and pharmacy.low_stock_threshold) else 5

    stock_agg = (
        db.query(
            func.count(PharmacyStock.id).label("total"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            (PharmacyStock.quantity.isnot(None))
                            & (PharmacyStock.quantity > 0)
                            & (PharmacyStock.quantity <= threshold),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("low_alerts"),
            func.coalesce(
                func.sum(case((PharmacyStock.status == "Low stock", 1), else_=0)),
                0,
            ).label("low_status"),
            func.coalesce(
                func.sum(case((PharmacyStock.status == "Out of stock", 1), else_=0)),
                0,
            ).label("out_of_stock"),
        )
        .filter(PharmacyStock.pharmacy_id == pharmacy_id)
        .one()
    )

    hold_agg = (
        db.query(
            func.coalesce(
                func.sum(case((Reservation.status.in_(["Confirmed", "Ready for pickup"]), 1), else_=0)),
                0,
            ).label("active_holds"),
            func.coalesce(
                func.sum(case((Reservation.status == "Picked Up", 1), else_=0)),
                0,
            ).label("completed_holds"),
            func.coalesce(
                func.sum(
                    case(
                        (Reservation.status.in_(["Confirmed", "Ready for pickup"]), Reservation.total_price),
                        else_=0.0,
                    )
                ),
                0.0,
            ).label("receivable_inr"),
        )
        .filter(Reservation.pharmacy_id == pharmacy_id)
        .one()
    )

    inventory_count = int(stock_agg.total or 0)
    active_holds = int(hold_agg.active_holds or 0)
    completed_holds = int(hold_agg.completed_holds or 0)
    low_stock_alerts = int(stock_agg.low_alerts or 0)
    low_stock_status_count = int(stock_agg.low_status or 0)
    out_of_stock_count = int(stock_agg.out_of_stock or 0)
    receivable_inr = round(float(hold_agg.receivable_inr or 0.0), 2)

    return {
        "pharmacyId": pharmacy_id,
        # Backwards-compatible legacy KPI keys
        "totalMedicines": inventory_count,
        "totalPharmacies": 1,
        "activeReservations": active_holds,
        "completedReservations": completed_holds,
        "lowStockCount": low_stock_status_count,
        "outOfStockCount": out_of_stock_count,
        # Phase 5 live dashboard KPI keys
        "inventoryCount": inventory_count,
        "activeHoldsCount": active_holds,
        "receivableValueINR": receivable_inr,
        "lowStockAlertsCount": low_stock_alerts,
        "lowStockThreshold": threshold,
    }
