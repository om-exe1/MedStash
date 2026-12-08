from typing import List
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Notification, User
from ..schemas import NotificationSchema
from ..security import get_current_user

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


@router.get("", response_model=List[NotificationSchema])
def get_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return notifications belonging to the authenticated user."""
    notifs = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at_dt.desc(), Notification.id.desc())
        .all()
    )
    return [
        NotificationSchema(
            id=n.id,
            category=getattr(n, "category", None) or "system",
            medicineId=getattr(n, "medicine_id", None),
            pharmacyId=getattr(n, "pharmacy_id", None),
            title=n.title,
            message=n.message,
            time=n.time,
            read=n.read,
        )
        for n in notifs
    ]


@router.patch("/{notification_id}/read")
def mark_notification_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark a single notification belonging to the authenticated user as read."""
    db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.user_id == current_user.id,
    ).update({Notification.read: True})
    db.commit()
    return {"message": "Notification marked as read"}


@router.patch("/mark-read")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark all notifications for the authenticated user as read."""
    db.query(Notification).filter(Notification.user_id == current_user.id).update({Notification.read: True})
    db.commit()
    return {"message": "Notifications marked as read"}
