"""Idempotent zero-data-loss migration utility from MedStash SQLite to PostgreSQL.

Usage:
    python backend/scripts/migrate_sqlite_to_postgres.py \
        --source sqlite:///backend/medstash.db \
        --target postgresql+psycopg://user:pass@host:5432/medstash
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Dict

from sqlalchemy import create_engine, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base  # noqa: E402
from app import models  # noqa: E402, F401  -- registers ORM tables on Base.metadata

# Topological copy order respecting foreign key dependencies
TABLE_COPY_ORDER = [
    "medicines",
    "pharmacies",
    "users",
    "pharmacy_stock",
    "reservations",
    "notifications",
    "saved_medicines",
    "alert_preferences",
    "revoked_tokens",
    "inventory_audit_logs",
]


def normalize_db_url(raw_url: str) -> str:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def redact_url(raw_url: str) -> str:
    try:
        return make_url(raw_url).render_as_string(hide_password=True)
    except Exception:
        return "<redacted-database-url>"


def migrate_sqlite_to_postgres(
    source_url: str,
    target_url: str,
    dry_run: bool = False,
) -> Dict[str, Dict[str, int]]:
    """Copy all MedStash tables in dependency order without dropping or overwriting existing rows."""
    norm_source = normalize_db_url(source_url)
    norm_target = normalize_db_url(target_url)

    src_engine = create_engine(
        norm_source,
        connect_args={"check_same_thread": False} if norm_source.startswith("sqlite") else {},
    )
    dst_engine = create_engine(
        norm_target,
        connect_args={"check_same_thread": False} if norm_target.startswith("sqlite") else {},
        pool_pre_ping=not norm_target.startswith("sqlite"),
    )

    if not dry_run:
        Base.metadata.create_all(bind=dst_engine)

    report: Dict[str, Dict[str, int]] = {}

    with Session(src_engine) as src_session, Session(dst_engine) as dst_session:
        for table_name in TABLE_COPY_ORDER:
            table = Base.metadata.tables.get(table_name)
            if table is None:
                continue

            src_rows = src_session.execute(select(table)).mappings().all()
            pk_cols = [col.name for col in table.primary_key.columns]

            existing_keys = set()
            if not dry_run:
                existing_rows = dst_session.execute(
                    select(*(table.c[col] for col in pk_cols))
                ).all()
                existing_keys = {tuple(row) for row in existing_rows}

            to_insert = []
            for row in src_rows:
                row_dict = dict(row)
                key = tuple(row_dict[col] for col in pk_cols)
                if key not in existing_keys:
                    to_insert.append(row_dict)

            if to_insert and not dry_run:
                dst_session.execute(table.insert(), to_insert)
                dst_session.commit()

            report[table_name] = {
                "source_count": len(src_rows),
                "inserted_count": len(to_insert),
                "skipped_existing": len(src_rows) - len(to_insert),
            }

    return report


def main() -> int:
    default_sqlite = f"sqlite:///{(BACKEND_ROOT / 'medstash.db').as_posix()}"
    parser = argparse.ArgumentParser(description="Migrate MedStash data from SQLite to PostgreSQL.")
    parser.add_argument("--source", default=os.getenv("SOURCE_DATABASE_URL", default_sqlite))
    parser.add_argument("--target", default=os.getenv("DATABASE_URL", ""))
    parser.add_argument("--dry-run", action="store_true", help="Inspect source counts without writing to target.")
    args = parser.parse_args()

    if not args.target:
        print("Error: --target or DATABASE_URL environment variable must be provided.", file=sys.stderr)
        return 1

    print(f"Source: {redact_url(args.source)}")
    print(f"Target: {redact_url(args.target)}")
    print(f"Mode:   {'DRY RUN' if args.dry_run else 'LIVE MIGRATION'}")

    summary = migrate_sqlite_to_postgres(args.source, args.target, dry_run=args.dry_run)
    for table_name, counts in summary.items():
        print(
            f"  {table_name:<22} source={counts['source_count']:>4} "
            f"inserted={counts['inserted_count']:>4} skipped={counts['skipped_existing']:>4}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
