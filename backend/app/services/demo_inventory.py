"""Deterministic demo-only inventory helper for non-verified demo stores.

Never used for real partner pharmacies (is_demo=False) or external OSM stores.
Always flags generated entries explicitly as demo snapshots (inventoryVerified=False,
isDemo=True, dataSource='demo_seed').
"""

from __future__ import annotations

import hashlib
from typing import Any, Dict

from ..models import Medicine
from ..schemas import PharmacyStockSchema


def compute_demo_price_and_quantity(pharmacy_id: str, medicine: Medicine) -> tuple[float, int]:
    """Return a stable, deterministic (price, quantity) pair for a (demo_store, medicine) pair."""
    digest = hashlib.sha256(f"{pharmacy_id}:{medicine.id}".encode("utf-8")).digest()
    raw_base = float(medicine.base_price or 0.0)
    base_price = raw_base if raw_base > 0 else 25.0

    # Slight competitive price variance (-4% to +4%) across demo stores, rounded to Rs. 0.50
    variance_pct = ((digest[0] % 9) - 4) * 0.01
    price = max(1.0, round(base_price * (1.0 + variance_pct) * 2.0) / 2.0)

    # Healthy available demo stock between 12 and 85 units
    quantity = 12 + (digest[1] % 74)
    return price, quantity


def build_demo_stock_values(pharmacy_id: str, medicine: Medicine) -> Dict[str, Any]:
    """Return column values suitable for inserting a demo PharmacyStock row."""
    price, quantity = compute_demo_price_and_quantity(pharmacy_id, medicine)
    return {
        "pharmacy_id": pharmacy_id,
        "medicine_id": medicine.id,
        "status": "Available",
        "quantity": quantity,
        "price": price,
        "last_updated": "Demo snapshot",
        "inventory_verified": False,
        "inventory_verification_status": "demo",
        "data_source": "demo_seed",
        "update_source": "demo_seed",
        "is_demo": True,
    }


def build_demo_stock_schema(pharmacy_id: str, medicine: Medicine) -> PharmacyStockSchema:
    """Return an explicit demo PharmacyStockSchema without bloating the database."""
    price, quantity = compute_demo_price_and_quantity(pharmacy_id, medicine)
    return PharmacyStockSchema(
        status="Available",
        quantity=quantity,
        price=price,
        lastUpdated="Demo snapshot",
        lastUpdatedAt=None,
        inventoryVerified=False,
        inventoryVerificationStatus="demo",
        dataSource="demo_seed",
        updateSource="demo_seed",
        updateSourceLabel="Demo catalog stock",
        freshnessTier="demo",
        freshnessLabel="Demo snapshot",
        ageMinutes=None,
        isLive=False,
        isDemo=True,
        version=1,
    )
