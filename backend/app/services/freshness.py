import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from sqlalchemy.orm import Session

from ..models import InventoryAuditLog, PharmacyStock, User

UPDATE_SOURCE_LABELS: Dict[str, str] = {
    "owner_manual_update": "Owner Counter Update",
    "walkin_sale": "Walk-in Sale",
    "reservation_hold": "Reservation Hold",
    "reservation_cancel_restore": "Cancelled Hold Restored",
    "reservation_delete_restore": "Deleted Hold Restored",
    "demo_seed": "Demo Seed Data",
    "pharmacy_portal": "Pharmacy Portal",
    "openstreetmap": "OpenStreetMap (No Stock)",
}


def format_update_source_label(source: Optional[str]) -> str:
    if not source:
        return "Pharmacy Portal"
    return UPDATE_SOURCE_LABELS.get(source, source.replace("_", " ").title())


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_stock_freshness(
    stock: PharmacyStock,
    is_demo_pharmacy: bool = False,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Compute honest stock freshness tier, age, and live flag from timestamp and verification."""
    current_time = _ensure_utc(now or datetime.now(timezone.utc))
    updated_at = _ensure_utc(stock.last_updated_at)
    is_demo = bool(stock.is_demo or is_demo_pharmacy)
    source = stock.update_source or stock.data_source or ("demo_seed" if is_demo else "pharmacy_portal")
    source_label = format_update_source_label(source)

    if is_demo:
        age_minutes = (
            max(0, int((current_time - updated_at).total_seconds() // 60))
            if updated_at is not None
            else None
        )
        return {
            "updateSource": source,
            "updateSourceLabel": source_label,
            "freshnessTier": "demo",
            "freshnessLabel": "Demo Snapshot",
            "ageMinutes": age_minutes,
            "isLive": False,
        }

    if updated_at is None or stock.status == "Unknown":
        return {
            "updateSource": source,
            "updateSourceLabel": source_label,
            "freshnessTier": "unknown",
            "freshnessLabel": "Update time unknown",
            "ageMinutes": None,
            "isLive": False,
        }

    age_minutes = max(0, int((current_time - updated_at).total_seconds() // 60))
    verified = bool(stock.inventory_verified)

    # Strict rule: never label old (> 15 min) or unverified inventory as "live"
    if age_minutes <= 15:
        label = "Updated just now" if age_minutes < 1 else f"Updated {age_minutes}m ago"
        return {
            "updateSource": source,
            "updateSourceLabel": source_label,
            "freshnessTier": "fresh" if verified else "recent",
            "freshnessLabel": label if verified else f"{label} (Unverified)",
            "ageMinutes": age_minutes,
            "isLive": verified,
        }

    if age_minutes <= 180:
        hours = age_minutes // 60
        mins = age_minutes % 60
        label = f"Updated {hours}h {mins}m ago" if hours >= 1 else f"Updated {age_minutes}m ago"
        return {
            "updateSource": source,
            "updateSourceLabel": source_label,
            "freshnessTier": "recent",
            "freshnessLabel": label,
            "ageMinutes": age_minutes,
            "isLive": False,
        }

    if age_minutes <= 1440:
        hours = max(1, int(round(age_minutes / 60)))
        return {
            "updateSource": source,
            "updateSourceLabel": source_label,
            "freshnessTier": "aging",
            "freshnessLabel": f"Updated {hours}h ago",
            "ageMinutes": age_minutes,
            "isLive": False,
        }

    days = max(1, age_minutes // 1440)
    return {
        "updateSource": source,
        "updateSourceLabel": source_label,
        "freshnessTier": "stale",
        "freshnessLabel": f"Stale ({days}d old)",
        "ageMinutes": age_minutes,
        "isLive": False,
    }


def record_inventory_change(
    db: Session,
    *,
    pharmacy_id: str,
    medicine_id: str,
    user: Optional[User],
    update_source: str,
    old_status: Optional[str],
    new_status: str,
    old_quantity: Optional[int],
    new_quantity: Optional[int],
    old_price: Optional[float],
    new_price: Optional[float],
    note: Optional[str] = None,
    action: Optional[str] = None,
    request_id: Optional[str] = None,
    created_at: Optional[datetime] = None,
) -> InventoryAuditLog:
    """Persist an immutable inventory audit change record inside the current transaction."""
    derived_action = action
    if not derived_action:
        if update_source == "walkin_sale":
            derived_action = "WALK_IN_SALE"
        elif update_source == "reservation_hold":
            derived_action = "HOLD_CREATED"
        elif update_source in ("reservation_cancel_restore", "reservation_delete_restore"):
            derived_action = "HOLD_CANCELLED"
        elif update_source == "reservation_expired":
            derived_action = "HOLD_EXPIRED"
        elif old_status is None:
            derived_action = "ADD_MEDICINE"
        elif new_status == "Out of stock" and new_quantity == 0:
            derived_action = "MARK_OUT"
        elif old_price != new_price and old_quantity == new_quantity:
            derived_action = "PRICE_CHANGE"
        else:
            derived_action = "STOCK_ADJUST"

    log = InventoryAuditLog(
        id=f"audit-{uuid.uuid4().hex[:12]}",
        pharmacy_id=pharmacy_id,
        medicine_id=medicine_id,
        changed_by_user_id=user.id if user else None,
        changed_by_name=user.name if user else "System",
        changed_by_role=user.role if user else "system",
        update_source=update_source,
        action=derived_action,
        request_id=request_id,
        old_status=old_status,
        new_status=new_status,
        old_quantity=old_quantity,
        new_quantity=new_quantity,
        old_price=old_price,
        new_price=new_price,
        note=note,
        created_at=created_at or datetime.now(timezone.utc),
    )
    db.add(log)
    return log
