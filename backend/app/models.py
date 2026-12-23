from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Medicine(Base):
    """Master medicine catalog reference record (NO live pharmacy stock counts)."""

    __tablename__ = "medicines"
    __table_args__ = (
        Index("ix_medicines_usage_desc", "usage_count"),
        Index("ix_medicines_norm_cat", "normalized_name", "category"),
    )

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False, index=True)
    normalized_name = Column(String, nullable=True, index=True)
    generic = Column(String, nullable=False, index=True)
    active_ingredients = Column(JSON, default=list)  # [{"name": "Paracetamol", "strength": "650 mg"}]
    form = Column(String, nullable=False)
    strength = Column(String, nullable=False, index=True)
    pack_size = Column(String, nullable=True)
    category = Column(String, nullable=False, index=True)
    manufacturer = Column(String, nullable=True, index=True)
    barcode = Column(String, nullable=True, index=True)
    rxcui = Column(String, nullable=True, index=True)
    open_fda_ndc = Column(String, nullable=True, index=True)
    dedupe_key = Column(String, nullable=True, unique=True, index=True)
    source = Column(String, default="starter_seed", nullable=False, index=True)
    verified = Column(Boolean, default=True, nullable=False)
    usage_count = Column(Integer, default=0, nullable=False)
    prescription_required = Column(Boolean, default=False)
    base_price = Column(Float, nullable=False)
    description = Column(Text, nullable=False)
    uses = Column(JSON, default=list)
    dosage = Column(Text, nullable=False)
    side_effects = Column(JSON, default=list)
    storage = Column(String, nullable=False)
    popular = Column(Boolean, default=False)

    stock_items = relationship("PharmacyStock", back_populates="medicine", cascade="all, delete-orphan")


class Pharmacy(Base):
    __tablename__ = "pharmacies"
    __table_args__ = (
        Index("ix_pharmacies_lat_lng", "lat", "lng"),
    )

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False, index=True)
    address = Column(String, nullable=False)
    area = Column(String, nullable=False, index=True)
    distance = Column(Float, nullable=True)
    distance_text = Column(String, nullable=True)
    rating = Column(Float, nullable=True)
    reviews_count = Column(Integer, nullable=True)
    rating_source = Column(String, nullable=True)
    verified = Column(Boolean, default=False, nullable=False)
    verification_status = Column(String, default="unverified", nullable=False)  # verified, pending, unverified, demo
    open_status = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    coord_x = Column(Float, default=50.0)
    coord_y = Column(Float, default=50.0)
    lat = Column(Float, nullable=True)
    lng = Column(Float, nullable=True)
    data_source = Column(String, default="pharmacy_portal", nullable=False)  # openstreetmap, pharmacy_portal, demo_seed
    is_demo = Column(Boolean, default=False, nullable=False, index=True)
    low_stock_threshold = Column(Integer, default=5, nullable=False)
    last_updated_at = Column(DateTime(timezone=True), default=utc_now, nullable=True)

    stock_items = relationship("PharmacyStock", back_populates="pharmacy", cascade="all, delete-orphan")


class PharmacyStock(Base):
    __tablename__ = "pharmacy_stock"
    __table_args__ = (
        UniqueConstraint("pharmacy_id", "medicine_id", name="uq_pharmacy_medicine"),
        CheckConstraint("quantity IS NULL OR quantity >= 0", name="ck_stock_quantity_non_negative"),
        CheckConstraint("price IS NULL OR price > 0", name="ck_stock_price_positive"),
        Index("ix_pharmacy_stock_med_status_price", "medicine_id", "status", "price"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    pharmacy_id = Column(String, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_id = Column(String, ForeignKey("medicines.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String, default="Unknown", nullable=False)  # Available, Low stock, Out of stock, Unknown
    quantity = Column(Integer, nullable=True)
    price = Column(Float, nullable=True)
    last_updated = Column(String, default="Unknown", nullable=False)
    last_updated_at = Column(DateTime(timezone=True), default=utc_now, nullable=True)
    inventory_verified = Column(Boolean, default=False, nullable=False)
    inventory_verification_status = Column(String, default="unverified", nullable=False)  # verified, owner_reported, unverified, demo
    data_source = Column(String, default="pharmacy_portal", nullable=False)  # pharmacy_portal, demo_seed
    update_source = Column(String, default="pharmacy_portal", nullable=False)  # owner_manual_update, reservation_hold, reservation_cancel_restore, demo_seed
    is_demo = Column(Boolean, default=False, nullable=False)
    version = Column(Integer, default=1, nullable=False)

    pharmacy = relationship("Pharmacy", back_populates="stock_items")
    medicine = relationship("Medicine", back_populates="stock_items")


class Reservation(Base):
    __tablename__ = "reservations"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_reservation_quantity_positive"),
        CheckConstraint("unit_price > 0", name="ck_reservation_unit_price_positive"),
        CheckConstraint("total_price > 0", name="ck_reservation_total_price_positive"),
    )

    id = Column(String, primary_key=True, index=True)
    code = Column(String, nullable=False, unique=True, index=True)
    qr_token = Column(String, nullable=True, unique=True, index=True)
    qr_signature = Column(String, nullable=True)
    idempotency_key = Column(String, nullable=True, unique=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    verified_by_user_id = Column(String, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    medicine_id = Column(String, ForeignKey("medicines.id"), nullable=False)
    medicine_name = Column(String, nullable=False)
    medicine_generic = Column(String, default="")
    medicine_strength = Column(String, default="")
    pharmacy_id = Column(String, ForeignKey("pharmacies.id"), nullable=False, index=True)
    pharmacy_name = Column(String, nullable=False)
    pharmacy_address = Column(String, default="")
    pharmacy_phone = Column(String, default="")
    unit_price = Column(Float, nullable=False)
    quantity = Column(Integer, default=1)
    total_price = Column(Float, nullable=False)
    created_at = Column(String, nullable=False)
    created_at_dt = Column(DateTime(timezone=True), default=utc_now, nullable=True, index=True)
    pickup_deadline = Column(String, nullable=False)
    expires_at_dt = Column(DateTime(timezone=True), nullable=True)
    patient_name = Column(String, nullable=False)
    patient_phone = Column(String, default="")
    time_slot = Column(String, default="Today afternoon")
    status = Column(String, default="Confirmed")  # Confirmed, Ready for pickup, Picked Up, Cancelled


class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, index=True)
    role = Column(String, nullable=False)  # "patient" or "pharmacy_owner"
    name = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    pharmacy_id = Column(String, ForeignKey("pharmacies.id", ondelete="SET NULL"), nullable=True)
    pharmacy_name = Column(String, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    token_version = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=True)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    category = Column(String, default="system", nullable=False)  # availability_alert, reservation, system
    medicine_id = Column(String, ForeignKey("medicines.id", ondelete="SET NULL"), nullable=True)
    pharmacy_id = Column(String, ForeignKey("pharmacies.id", ondelete="SET NULL"), nullable=True)
    title = Column(String, nullable=False)
    message = Column(String, nullable=False)
    time = Column(String, nullable=False)
    created_at_dt = Column(DateTime(timezone=True), default=utc_now, nullable=True, index=True)
    read = Column(Boolean, default=False)


class SavedMedicine(Base):
    __tablename__ = "saved_medicines"
    __table_args__ = (UniqueConstraint("user_id", "medicine_id", name="uq_saved_user_medicine"),)

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_id = Column(String, ForeignKey("medicines.id", ondelete="CASCADE"), nullable=False, index=True)
    alert_enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class AlertPreference(Base):
    __tablename__ = "alert_preferences"

    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    in_app_alerts_enabled = Column(Boolean, default=True, nullable=False)
    notify_restock = Column(Boolean, default=True, nullable=False)
    notify_low_stock = Column(Boolean, default=False, nullable=False)
    notify_price_drop = Column(Boolean, default=False, nullable=False)
    verified_stores_only = Column(Boolean, default=True, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"

    jti = Column(String, primary_key=True, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    revoked_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class InventoryAuditLog(Base):
    __tablename__ = "inventory_audit_logs"

    id = Column(String, primary_key=True, index=True)
    pharmacy_id = Column(String, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_id = Column(String, ForeignKey("medicines.id", ondelete="CASCADE"), nullable=False, index=True)
    changed_by_user_id = Column(String, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    changed_by_name = Column(String, nullable=False, default="System")
    changed_by_role = Column(String, nullable=False, default="system")
    update_source = Column(String, nullable=False, default="pharmacy_portal")
    action = Column(String, nullable=True, index=True)
    request_id = Column(String, nullable=True, index=True)
    old_status = Column(String, nullable=True)
    new_status = Column(String, nullable=False)
    old_quantity = Column(Integer, nullable=True)
    new_quantity = Column(Integer, nullable=True)
    old_price = Column(Float, nullable=True)
    new_price = Column(Float, nullable=True)
    note = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)


class NotificationOutbox(Base):
    __tablename__ = "notification_outbox"

    id = Column(String, primary_key=True, index=True)
    channel = Column(String, nullable=False, index=True)  # "email" | "sms"
    recipient = Column(String, nullable=False, index=True)
    subject = Column(String, nullable=True)
    body = Column(Text, nullable=False)
    template = Column(String, nullable=True)
    payload_json = Column(JSON, default=dict)
    status = Column(String, default="pending_retry", nullable=False, index=True)  # pending_retry, sent, failed, disabled
    provider = Column(String, nullable=True)
    attempts = Column(Integer, default=0, nullable=False)
    max_attempts = Column(Integer, default=5, nullable=False)
    last_error = Column(String, nullable=True)
    next_retry_at = Column(DateTime(timezone=True), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    sent_at = Column(DateTime(timezone=True), nullable=True)


class WalkInSale(Base):
    __tablename__ = "walk_in_sales"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_walkin_quantity_positive"),
        CheckConstraint("unit_price > 0", name="ck_walkin_unit_price_positive"),
        CheckConstraint("total_price > 0", name="ck_walkin_total_price_positive"),
    )

    id = Column(String, primary_key=True, index=True)
    receipt_code = Column(String, nullable=False, unique=True, index=True)
    idempotency_key = Column(String, nullable=False, unique=True, index=True)
    pharmacy_id = Column(String, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_id = Column(String, ForeignKey("medicines.id"), nullable=False, index=True)
    medicine_name = Column(String, nullable=False)
    quantity = Column(Integer, nullable=False)
    unit_price = Column(Float, nullable=False)
    total_price = Column(Float, nullable=False)
    payment_method = Column(String, default="cash", nullable=False)  # cash | upi | card
    customer_name = Column(String, nullable=True)
    note = Column(String, nullable=True)
    recorded_by_user_id = Column(String, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    request_id = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
