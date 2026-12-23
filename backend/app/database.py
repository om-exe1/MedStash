from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker, declarative_base

from .config import DATABASE_URL

is_sqlite = DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False, "timeout": 30.0} if is_sqlite else {}
engine_kwargs = {"connect_args": connect_args}
if not is_sqlite:
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 1800

engine = create_engine(DATABASE_URL, **engine_kwargs)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    """Yield a transactional database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema_updates() -> None:
    """Apply idempotent column additions across SQLite and PostgreSQL, plus legacy SQLite cleanup."""
    if not is_sqlite:
        # Idempotent PostgreSQL column/index additions for existing live Supabase/Render DBs
        pg_statements = [
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS normalized_name VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS active_ingredients JSON DEFAULT '[]'::json",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS pack_size VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS manufacturer VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS rxcui VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS open_fda_ndc VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS source VARCHAR NOT NULL DEFAULT 'starter_seed'",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT TRUE",
            "ALTER TABLE medicines ADD COLUMN IF NOT EXISTS usage_count INTEGER NOT NULL DEFAULT 0",
            "CREATE INDEX IF NOT EXISTS ix_medicines_normalized_name ON medicines (normalized_name)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_manufacturer ON medicines (manufacturer)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_rxcui ON medicines (rxcui)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_open_fda_ndc ON medicines (open_fda_ndc)",
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_medicines_dedupe_key ON medicines (dedupe_key)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_source ON medicines (source)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_usage_desc ON medicines (usage_count)",
            "CREATE INDEX IF NOT EXISTS ix_medicines_norm_cat ON medicines (normalized_name, category)",
        ]
        try:
            with engine.begin() as conn:
                for stmt in pg_statements:
                    conn.execute(text(stmt))
        except Exception:
            # Least-privilege app roles without ALTER TABLE privilege continue cleanly if migrations ran separately
            pass
        return

    with engine.begin() as conn:
        def existing_columns(table_name: str) -> set[str]:
            rows = conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            return {row[1] for row in rows}

        user_cols = existing_columns("users")
        if user_cols:
            if "password_hash" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''"))
            if "is_active" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1"))
            if "created_at" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN created_at DATETIME"))
            if "token_version" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0"))

        med_cols = existing_columns("medicines")
        if med_cols:
            if "barcode" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN barcode TEXT"))
            if "normalized_name" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN normalized_name TEXT"))
            if "active_ingredients" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN active_ingredients TEXT DEFAULT '[]'"))
            if "pack_size" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN pack_size TEXT"))
            if "manufacturer" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN manufacturer TEXT"))
            if "rxcui" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN rxcui TEXT"))
            if "open_fda_ndc" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN open_fda_ndc TEXT"))
            if "dedupe_key" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN dedupe_key TEXT"))
            if "source" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN source TEXT NOT NULL DEFAULT 'starter_seed'"))
            if "verified" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN verified BOOLEAN NOT NULL DEFAULT 1"))
            if "usage_count" not in med_cols:
                conn.execute(text("ALTER TABLE medicines ADD COLUMN usage_count INTEGER NOT NULL DEFAULT 0"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_barcode ON medicines (barcode)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_strength ON medicines (strength)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_normalized_name ON medicines (normalized_name)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_manufacturer ON medicines (manufacturer)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_rxcui ON medicines (rxcui)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_open_fda_ndc ON medicines (open_fda_ndc)"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_medicines_dedupe_key ON medicines (dedupe_key)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_source ON medicines (source)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_usage_desc ON medicines (usage_count)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_medicines_norm_cat ON medicines (normalized_name, category)"))

        res_cols = existing_columns("reservations")
        if res_cols:
            if "user_id" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN user_id TEXT"))
            if "created_at_dt" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN created_at_dt DATETIME"))
            if "expires_at_dt" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN expires_at_dt DATETIME"))
            if "idempotency_key" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN idempotency_key TEXT"))
                conn.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS ix_reservations_idempotency_key ON reservations (idempotency_key)"
                    )
                )
            if "qr_token" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN qr_token TEXT"))
            conn.execute(
                text(
                    "UPDATE reservations SET qr_token = 'MSQR-' || UPPER(SUBSTR(id, -8)) WHERE qr_token IS NULL OR TRIM(qr_token) = ''"
                )
            )
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_reservations_qr_token ON reservations (qr_token)"
                )
            )
            if "verified_at" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN verified_at DATETIME"))
            if "verified_by_user_id" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN verified_by_user_id TEXT"))
            if "medicine_generic" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN medicine_generic TEXT DEFAULT ''"))
            if "qr_signature" not in res_cols:
                conn.execute(text("ALTER TABLE reservations ADD COLUMN qr_signature TEXT"))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_reservations_status_expires "
                    "ON reservations (status, expires_at_dt)"
                )
            )

        notif_cols = existing_columns("notifications")
        if notif_cols:
            if "user_id" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN user_id TEXT"))
            if "created_at_dt" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN created_at_dt DATETIME"))
            if "category" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN category TEXT NOT NULL DEFAULT 'system'"))
            if "medicine_id" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN medicine_id TEXT"))
            if "pharmacy_id" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN pharmacy_id TEXT"))

        pharm_cols = existing_columns("pharmacies")
        if pharm_cols:
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_pharmacies_lat_lng ON pharmacies (lat, lng)"))
            if "rating_source" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN rating_source TEXT"))
            if "verification_status" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'unverified'"))
            if "data_source" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN data_source TEXT NOT NULL DEFAULT 'pharmacy_portal'"))
            if "is_demo" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT 0"))
            if "low_stock_threshold" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 5"))
            if "last_updated_at" not in pharm_cols:
                conn.execute(text("ALTER TABLE pharmacies ADD COLUMN last_updated_at DATETIME"))

            # Clean legacy synthetic pharmacies injected by the old /nearby endpoint
            conn.execute(
                text(
                    """
                    DELETE FROM pharmacy_stock
                    WHERE pharmacy_id IN (
                        SELECT id FROM pharmacies
                        WHERE (id LIKE 'local-pin-%' OR id LIKE 'osm-%')
                          AND id NOT IN (SELECT DISTINCT pharmacy_id FROM reservations)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    DELETE FROM pharmacies
                    WHERE (id LIKE 'local-pin-%' OR id LIKE 'osm-%')
                      AND id NOT IN (SELECT DISTINCT pharmacy_id FROM reservations)
                    """
                )
            )

        stock_cols = existing_columns("pharmacy_stock")
        if stock_cols:
            if "last_updated_at" not in stock_cols:
                conn.execute(text("ALTER TABLE pharmacy_stock ADD COLUMN last_updated_at DATETIME"))
            if "inventory_verified" not in stock_cols:
                conn.execute(text("ALTER TABLE pharmacy_stock ADD COLUMN inventory_verified BOOLEAN NOT NULL DEFAULT 0"))
            if "inventory_verification_status" not in stock_cols:
                conn.execute(
                    text(
                        "ALTER TABLE pharmacy_stock ADD COLUMN inventory_verification_status TEXT NOT NULL DEFAULT 'unverified'"
                    )
                )
            if "data_source" not in stock_cols:
                conn.execute(
                    text("ALTER TABLE pharmacy_stock ADD COLUMN data_source TEXT NOT NULL DEFAULT 'pharmacy_portal'")
                )
            if "update_source" not in stock_cols:
                conn.execute(
                    text("ALTER TABLE pharmacy_stock ADD COLUMN update_source TEXT NOT NULL DEFAULT 'pharmacy_portal'")
                )
            if "is_demo" not in stock_cols:
                conn.execute(text("ALTER TABLE pharmacy_stock ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT 0"))
            if "version" not in stock_cols:
                conn.execute(text("ALTER TABLE pharmacy_stock ADD COLUMN version INTEGER NOT NULL DEFAULT 1"))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_pharmacy_stock_med_status_price "
                    "ON pharmacy_stock (medicine_id, status, price)"
                )
            )

        audit_cols = existing_columns("inventory_audit_logs")
        if audit_cols:
            if "action" not in audit_cols:
                conn.execute(text("ALTER TABLE inventory_audit_logs ADD COLUMN action TEXT"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_inventory_audit_logs_action ON inventory_audit_logs (action)"))
            if "request_id" not in audit_cols:
                conn.execute(text("ALTER TABLE inventory_audit_logs ADD COLUMN request_id TEXT"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_inventory_audit_logs_request_id ON inventory_audit_logs (request_id)"))
