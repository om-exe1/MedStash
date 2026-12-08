import re
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import String, cast, or_
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Medicine, User
from ..schemas import MedicineCreate, MedicineSchema
from ..security import require_pharmacy_owner

router = APIRouter(prefix="/api/medicines", tags=["Medicines"])


def _to_schema(m: Medicine) -> MedicineSchema:
    return MedicineSchema(
        id=m.id,
        name=m.name,
        generic=m.generic,
        form=m.form,
        strength=m.strength,
        category=m.category,
        prescriptionRequired=m.prescription_required,
        basePrice=m.base_price,
        description=m.description,
        uses=m.uses or [],
        dosage=m.dosage,
        sideEffects=m.side_effects or [],
        storage=m.storage,
        popular=m.popular,
    )


@router.get("", response_model=List[MedicineSchema])
def get_medicines(
    q: Optional[str] = Query(None, description="Search term for name, generic, description, or uses"),
    category: Optional[str] = Query(None, description="Filter by category"),
    popular: Optional[bool] = Query(None, description="Filter popular medicines"),
    db: Session = Depends(get_db),
):
    query = db.query(Medicine)
    if q and q.strip():
        search_pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Medicine.name.ilike(search_pattern),
                Medicine.generic.ilike(search_pattern),
                Medicine.category.ilike(search_pattern),
                Medicine.description.ilike(search_pattern),
                cast(Medicine.uses, String).ilike(search_pattern),
            )
        )
    if category and category != "All":
        query = query.filter(Medicine.category == category)
    if popular is not None:
        query = query.filter(Medicine.popular == popular)

    return [_to_schema(m) for m in query.all()]


@router.post("", response_model=MedicineSchema, status_code=status.HTTP_201_CREATED)
def create_medicine(
    data: MedicineCreate,
    _current_user: User = Depends(require_pharmacy_owner),
    db: Session = Depends(get_db),
):
    """Create a new medicine entry in the catalog (requires pharmacy owner role)."""
    base_slug = re.sub(r"[^a-z0-9]+", "-", data.name.strip().lower()).strip("-") or "medicine"
    med_slug = base_slug
    if db.query(Medicine.id).filter(Medicine.id == med_slug).first():
        med_slug = f"{base_slug}-{uuid.uuid4().hex[:6]}"

    med = Medicine(
        id=med_slug,
        name=data.name.strip(),
        generic=data.generic.strip(),
        form=data.form.strip(),
        strength=data.strength.strip(),
        category=data.category.strip(),
        prescription_required=data.prescriptionRequired,
        base_price=data.basePrice,
        description=(data.description or "").strip() or f"{data.name.strip()} ({data.strength.strip()}) — {data.category.strip()}.",
        uses=data.uses if data.uses else ["General therapeutic treatment"],
        dosage=(data.dosage or "").strip() or "Take as directed by a licensed healthcare professional.",
        side_effects=data.sideEffects if data.sideEffects else [],
        storage=(data.storage or "").strip() or "Store in a cool, dry place.",
        popular=bool(data.popular),
    )
    db.add(med)
    db.commit()
    db.refresh(med)
    return _to_schema(med)


@router.get("/{medicine_id}", response_model=MedicineSchema)
def get_medicine_by_id(medicine_id: str, db: Session = Depends(get_db)):
    m = db.query(Medicine).filter(Medicine.id == medicine_id).first()
    if not m:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found")
    return _to_schema(m)
