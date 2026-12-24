from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from .database import Base, SessionLocal, engine, ensure_schema_updates
from .models import Medicine, Notification, Pharmacy, PharmacyStock, Reservation, User
from .security import hash_password
from .services.catalog_utils import (
    build_dedupe_key,
    normalize_text,
    parse_active_ingredients,
)
from .services.demo_inventory import build_demo_stock_values

INITIAL_MEDICINES = [
    {
        "id": "dolo-650",
        "name": "Dolo 650",
        "generic": "Paracetamol",
        "form": "Tablet",
        "strength": "650 mg",
        "category": "Pain relief",
        "prescription_required": False,
        "base_price": 35.0,
        "description": "Antipyretic and analgesic medication used widely for relief from fever, body ache, and headache.",
        "uses": ["Fever reduction", "Headache & migraine relief", "Muscle & joint aches", "Post-vaccination body pain"],
        "dosage": "Take 1 tablet every 6 to 8 hours with water as needed. Do not exceed 4 tablets in 24 hours without medical consultation.",
        "side_effects": ["Mild nausea (rare)", "Stomach discomfort if taken on empty stomach"],
        "storage": "Store below 25°C in a dry place away from direct sunlight.",
        "popular": True,
    },
    {
        "id": "azithral-500",
        "name": "Azithral 500",
        "generic": "Azithromycin",
        "form": "Tablet",
        "strength": "500 mg",
        "category": "Antibiotic",
        "prescription_required": True,
        "base_price": 118.0,
        "description": "Broad-spectrum macrolide antibiotic used to treat bacterial infections of the respiratory tract, sinuses, throat, and skin.",
        "uses": ["Chest & throat infections", "Tonsillitis & Sinusitis", "Bronchitis", "Skin bacterial infections"],
        "dosage": "Usually taken once daily, 1 hour before food or 2 hours after food, for 3 to 5 consecutive days as prescribed.",
        "side_effects": ["Mild diarrhea", "Nausea or abdominal cramps", "Temporary dizziness"],
        "storage": "Store in original strip in a cool, moisture-free location.",
        "popular": True,
    },
    {
        "id": "cetirizine-10",
        "name": "Cetirizine 10",
        "generic": "Cetirizine Hydrochloride",
        "form": "Tablet",
        "strength": "10 mg",
        "category": "Allergy",
        "prescription_required": False,
        "base_price": 22.0,
        "description": "Second-generation antihistamine that relieves allergy symptoms like runny nose, sneezing, itchy eyes, and hives.",
        "uses": ["Allergic rhinitis (hay fever)", "Itchy watery eyes & sneezing", "Urticaria & skin hives", "Dust and pollen allergies"],
        "dosage": "Take 1 tablet once daily in the evening or night with or without food.",
        "side_effects": ["Mild drowsiness", "Dry mouth", "Fatigue"],
        "storage": "Store at room temperature between 15°C and 30°C.",
        "popular": True,
    },
    {
        "id": "volini-gel",
        "name": "Volini Pain Relief Gel",
        "generic": "Diclofenac Diethylamine, Methyl Salicylate & Menthol",
        "form": "Gel",
        "strength": "30 g",
        "category": "Pain relief",
        "prescription_required": False,
        "base_price": 145.0,
        "description": "Topical analgesic gel formulated for backache, neck stiffness, joint pain, and sprains.",
        "uses": ["Sprains and muscle strains", "Lower back pain & stiff neck", "Arthritic joint pain", "Sports injury soreness"],
        "dosage": "Apply 3 to 4 times daily gently onto the affected area. Wash hands after application.",
        "side_effects": ["Mild skin redness or tingling sensation at application site"],
        "storage": "Keep tube tightly closed. Protect from freezing and direct heat.",
        "popular": True,
    },
    {
        "id": "pan-40",
        "name": "Pan 40",
        "generic": "Pantoprazole Gastro-resistant",
        "form": "Tablet",
        "strength": "40 mg",
        "category": "Digestive",
        "prescription_required": True,
        "base_price": 155.0,
        "description": "Proton pump inhibitor (PPI) that reduces stomach acid production for GERD, gastritis, and peptic ulcers.",
        "uses": ["Acid reflux & heartburn", "Gastric and duodenal ulcers", "Erosive esophagitis", "NSAID-induced stomach protection"],
        "dosage": "Take 1 tablet in the morning 30 minutes before breakfast with water. Swallow whole without crushing.",
        "side_effects": ["Headache", "Mild flatulence or stomach ache", "Dry throat"],
        "storage": "Store in moisture-proof pack below 25°C.",
        "popular": False,
    },
    {
        "id": "augmentin-625",
        "name": "Augmentin 625 Duo",
        "generic": "Amoxicillin and Potassium Clavulanate",
        "form": "Tablet",
        "strength": "625 mg",
        "category": "Antibiotic",
        "prescription_required": True,
        "base_price": 210.0,
        "description": "Penicillin-class antibiotic combined with clavulanate for bacterial ear, dental, respiratory, and urinary tract infections.",
        "uses": ["Dental abscesses", "Severe bronchitis & pneumonia", "Ear and sinus infections", "Urinary tract infections (UTI)"],
        "dosage": "Take 1 tablet twice daily at the start of a meal. Complete the full prescribed course.",
        "side_effects": ["Mild diarrhea", "Nausea", "Mild skin rash"],
        "storage": "Keep in a cool dry place away from moisture.",
        "popular": False,
    },
    {
        "id": "allegra-120",
        "name": "Allegra 120",
        "generic": "Fexofenadine Hydrochloride",
        "form": "Tablet",
        "strength": "120 mg",
        "category": "Allergy",
        "prescription_required": False,
        "base_price": 198.0,
        "description": "Non-sedating antihistamine providing 24-hour relief from seasonal allergies and allergic skin itching.",
        "uses": ["Seasonal hay fever", "Allergic skin wheals", "Sneezing & watery nose"],
        "dosage": "Take 1 tablet once daily with water. Avoid taking with fruit juices.",
        "side_effects": ["Mild headache", "Dizziness (infrequent)"],
        "storage": "Store between 20°C and 25°C.",
        "popular": True,
    },
    {
        "id": "combiflam",
        "name": "Combiflam",
        "generic": "Ibuprofen & Paracetamol",
        "form": "Tablet",
        "strength": "400 mg / 325 mg",
        "category": "Cold & flu",
        "prescription_required": False,
        "base_price": 42.0,
        "description": "Dual-action pain and fever remedy combining ibuprofen and paracetamol.",
        "uses": ["Toothache & dental discomfort", "Fever with body aches", "Period cramps & headaches"],
        "dosage": "Take 1 tablet after meals with water. Do not take on an empty stomach. Max 3 tablets daily.",
        "side_effects": ["Mild heartburn", "Stomach upset"],
        "storage": "Protect from light and moisture.",
        "popular": True,
    },
]

# Clearly labeled demonstration pharmacies — never pretending to be real commercial chains
# and never inventing fake ratings, review counts, phone numbers, or opening hours.
DEMO_PHARMACIES = [
    {
        "id": "xyz-pharmacy",
        "name": "Demo Pharmacy A (Sample Store — Indiranagar)",
        "address": "Sample Address 1, 12th Main, Indiranagar (Demo Record)",
        "area": "Indiranagar",
        "distance": None,
        "distance_text": None,
        "rating": None,
        "reviews_count": None,
        "rating_source": None,
        "verified": False,
        "verification_status": "demo",
        "open_status": None,
        "phone": None,
        "coord_x": 54.0,
        "coord_y": 38.0,
        "lat": 12.9735,
        "lng": 77.6420,
        "data_source": "demo_seed",
        "is_demo": True,
        "inventory": {
            "dolo-650": {"status": "Available", "quantity": 45, "price": 34.0},
            "azithral-500": {"status": "Available", "quantity": 18, "price": 115.0},
            "cetirizine-10": {"status": "Available", "quantity": 60, "price": 20.0},
            "volini-gel": {"status": "Low stock", "quantity": 3, "price": 140.0},
            "pan-40": {"status": "Available", "quantity": 24, "price": 150.0},
            "augmentin-625": {"status": "Available", "quantity": 12, "price": 205.0},
            "allegra-120": {"status": "Available", "quantity": 30, "price": 192.0},
            "combiflam": {"status": "Available", "quantity": 50, "price": 40.0},
        },
    },
    {
        "id": "apollo-pharmacy",
        "name": "Demo Pharmacy B (Sample Store — HAL 2nd Stage)",
        "address": "Sample Address 2, 100 Feet Road, HAL 2nd Stage (Demo Record)",
        "area": "HAL 2nd Stage",
        "distance": None,
        "distance_text": None,
        "rating": None,
        "reviews_count": None,
        "rating_source": None,
        "verified": False,
        "verification_status": "demo",
        "open_status": None,
        "phone": None,
        "coord_x": 32.0,
        "coord_y": 52.0,
        "lat": 12.9782,
        "lng": 77.6450,
        "data_source": "demo_seed",
        "is_demo": True,
        "inventory": {
            "dolo-650": {"status": "Available", "quantity": 120, "price": 35.0},
            "azithral-500": {"status": "Available", "quantity": 35, "price": 118.0},
            "cetirizine-10": {"status": "Available", "quantity": 90, "price": 22.0},
            "volini-gel": {"status": "Available", "quantity": 28, "price": 145.0},
            "pan-40": {"status": "Available", "quantity": 40, "price": 155.0},
            "augmentin-625": {"status": "Available", "quantity": 25, "price": 210.0},
            "allegra-120": {"status": "Available", "quantity": 45, "price": 198.0},
            "combiflam": {"status": "Available", "quantity": 110, "price": 42.0},
        },
    },
    {
        "id": "wellness-forever",
        "name": "Demo Pharmacy C (Sample Store — CMH Road)",
        "address": "Sample Address 3, CMH Road (Demo Record)",
        "area": "CMH Road",
        "distance": None,
        "distance_text": None,
        "rating": None,
        "reviews_count": None,
        "rating_source": None,
        "verified": False,
        "verification_status": "demo",
        "open_status": None,
        "phone": None,
        "coord_x": 74.0,
        "coord_y": 64.0,
        "lat": 12.9790,
        "lng": 77.6380,
        "data_source": "demo_seed",
        "is_demo": True,
        "inventory": {
            "dolo-650": {"status": "Available", "quantity": 80, "price": 35.0},
            "azithral-500": {"status": "Low stock", "quantity": 4, "price": 116.0},
            "cetirizine-10": {"status": "Available", "quantity": 45, "price": 21.0},
            "volini-gel": {"status": "Available", "quantity": 14, "price": 142.0},
            "pan-40": {"status": "Low stock", "quantity": 2, "price": 152.0},
            "augmentin-625": {"status": "Low stock", "quantity": 3, "price": 208.0},
            "allegra-120": {"status": "Available", "quantity": 22, "price": 195.0},
            "combiflam": {"status": "Available", "quantity": 65, "price": 41.0},
        },
    },
    {
        "id": "medplus-chemist",
        "name": "Demo Pharmacy D (Sample Store — Defence Colony)",
        "address": "Sample Address 4, Double Road, Defence Colony (Demo Record)",
        "area": "Defence Colony",
        "distance": None,
        "distance_text": None,
        "rating": None,
        "reviews_count": None,
        "rating_source": None,
        "verified": False,
        "verification_status": "demo",
        "open_status": None,
        "phone": None,
        "coord_x": 42.0,
        "coord_y": 78.0,
        "lat": 12.9685,
        "lng": 77.6480,
        "data_source": "demo_seed",
        "is_demo": True,
        "inventory": {
            "dolo-650": {"status": "Available", "quantity": 60, "price": 33.0},
            "azithral-500": {"status": "Available", "quantity": 15, "price": 114.0},
            "cetirizine-10": {"status": "Available", "quantity": 50, "price": 19.0},
            "volini-gel": {"status": "Available", "quantity": 18, "price": 138.0},
            "pan-40": {"status": "Available", "quantity": 20, "price": 148.0},
            "augmentin-625": {"status": "Out of stock", "quantity": 0, "price": 204.0},
            "allegra-120": {"status": "Available", "quantity": 19, "price": 190.0},
            "combiflam": {"status": "Available", "quantity": 70, "price": 39.0},
        },
    },
    {
        "id": "lifecare-meds",
        "name": "Demo Pharmacy E (Sample Store — Domlur)",
        "address": "Sample Address 5, Domlur (Demo Record)",
        "area": "Domlur",
        "distance": None,
        "distance_text": None,
        "rating": None,
        "reviews_count": None,
        "rating_source": None,
        "verified": False,
        "verification_status": "demo",
        "open_status": None,
        "phone": None,
        "coord_x": 82.0,
        "coord_y": 32.0,
        "lat": 12.9615,
        "lng": 77.6387,
        "data_source": "demo_seed",
        "is_demo": True,
        "inventory": {
            "dolo-650": {"status": "Available", "quantity": 30, "price": 36.0},
            "azithral-500": {"status": "Low stock", "quantity": 2, "price": 120.0},
            "cetirizine-10": {"status": "Available", "quantity": 25, "price": 22.0},
            "volini-gel": {"status": "Out of stock", "quantity": 0, "price": 145.0},
            "pan-40": {"status": "Available", "quantity": 10, "price": 155.0},
            "augmentin-625": {"status": "Available", "quantity": 8, "price": 215.0},
            "allegra-120": {"status": "Available", "quantity": 12, "price": 200.0},
            "combiflam": {"status": "Available", "quantity": 40, "price": 42.0},
        },
    },
]

DEMO_DEFAULT_PASSWORD = "DemoPassword123!"

INITIAL_USERS = [
    {
        "id": "user-patient-1",
        "role": "patient",
        "name": "Demo Patient",
        "email": "patient@medstash.local",
        "pharmacy_id": None,
        "pharmacy_name": None,
    },
    {
        "id": "user-owner-1",
        "role": "pharmacy_owner",
        "name": "Demo Store Owner",
        "email": "rajesh@xyzpharmacy.com",
        "pharmacy_id": "xyz-pharmacy",
        "pharmacy_name": "Demo Pharmacy A (Sample Store — Indiranagar)",
    },
]


def seed_medicines_catalog(db: Session) -> None:
    """Ensure the baseline + 64-item starter medicine reference catalog exists idempotently."""
    from pathlib import Path
    import json

    existing_ids = {r[0] for r in db.query(Medicine.id).all()}
    existing_keys = {r[0] for r in db.query(Medicine.dedupe_key).filter(Medicine.dedupe_key.isnot(None)).all()}

    if not existing_ids:
        for med_data in INITIAL_MEDICINES:
            dkey = build_dedupe_key(med_data["name"], med_data.get("strength"))
            db.add(
                Medicine(
                    **med_data,
                    normalized_name=normalize_text(med_data["name"]),
                    active_ingredients=parse_active_ingredients(med_data["generic"]),
                    dedupe_key=dkey,
                    source="starter_seed",
                    verified=True,
                    usage_count=0,
                )
            )
            existing_ids.add(med_data["id"])
            existing_keys.add(dkey)
        db.commit()
    else:
        # Backfill missing Master Catalog fields on legacy rows ONLY (avoid loading 10k+ rows on every boot)
        from sqlalchemy import or_

        legacy_rows = (
            db.query(Medicine)
            .filter(or_(Medicine.normalized_name.is_(None), Medicine.dedupe_key.is_(None)))
            .all()
        )
        dirty = False
        for m in legacy_rows:
            if not m.normalized_name:
                m.normalized_name = normalize_text(m.name)
                dirty = True
            if not m.active_ingredients:
                m.active_ingredients = parse_active_ingredients(m.generic)
                dirty = True
            if not m.dedupe_key:
                cand_key = build_dedupe_key(m.name, m.strength, m.pack_size, m.manufacturer)
                if cand_key not in existing_keys:
                    m.dedupe_key = cand_key
                    existing_keys.add(cand_key)
                    dirty = True
        if dirty:
            db.commit()

    # Idempotently load curated 64-medicine starter_medicines.json (NO fake store stock added!)
    starter_file = Path(__file__).resolve().parent / "data" / "starter_medicines.json"
    if starter_file.exists():
        try:
            import sys
            scripts_dir = str(Path(__file__).resolve().parent.parent / "scripts")
            if scripts_dir not in sys.path:
                sys.path.insert(0, scripts_dir)
            from seed_medicines import seed_starter_medicines  # type: ignore[import-not-found]
            seed_starter_medicines(db, json_path=starter_file)
        except Exception:
            db.rollback()


def _normalize_legacy_demo_records(db: Session, now: datetime) -> None:
    """Ensure existing seeded demo stores in an upgraded DB carry explicit demo flags and no fabricated ratings/phones."""
    demo_lookup = {p["id"]: p for p in DEMO_PHARMACIES}
    for pharm in db.query(Pharmacy).filter(Pharmacy.id.in_(list(demo_lookup.keys()))).all():
        spec = demo_lookup[pharm.id]
        pharm.name = spec["name"]
        pharm.address = spec["address"]
        pharm.area = spec["area"]
        pharm.rating = None
        pharm.reviews_count = None
        pharm.rating_source = None
        pharm.verified = False
        pharm.verification_status = "demo"
        pharm.open_status = None
        pharm.phone = None
        pharm.data_source = "demo_seed"
        pharm.is_demo = True
        if pharm.lat is None or pharm.lng is None:
            pharm.lat = spec["lat"]
            pharm.lng = spec["lng"]
        pharm.last_updated_at = pharm.last_updated_at or now

    # Mark demo seed stock records clearly (preserving actual portal updates that have a real last_updated_at timestamp)
    for stock in (
        db.query(PharmacyStock)
        .filter(
            PharmacyStock.pharmacy_id.in_(list(demo_lookup.keys())),
            (PharmacyStock.data_source != "pharmacy_portal") | (PharmacyStock.last_updated_at.is_(None)),
        )
        .all()
    ):
        stock.is_demo = True
        stock.inventory_verified = False
        stock.inventory_verification_status = "demo"
        stock.data_source = "demo_seed"
        stock.update_source = "demo_seed"
        stock.last_updated = "Demo snapshot"
        stock.last_updated_at = stock.last_updated_at or now

    db.commit()


def _ensure_demo_starter_stock(db: Session, now: datetime) -> None:
    """Ensure all curated starter_seed medicines (e.g. Crocin Advance 500) have demo stock in demo stores.

    Never modifies existing stock rows (preserving initial demo scenarios and live owner updates),
    and never touches real partner pharmacies (is_demo=False).
    """
    demo_ids = [p["id"] for p in DEMO_PHARMACIES]
    demo_stores = (
        db.query(Pharmacy.id)
        .filter(Pharmacy.id.in_(demo_ids), Pharmacy.is_demo == True)  # noqa: E712
        .all()
    )
    if not demo_stores:
        return
    store_ids = [row[0] for row in demo_stores]

    starter_meds = (
        db.query(Medicine)
        .filter(Medicine.source == "starter_seed")
        .all()
    )
    if not starter_meds:
        return

    existing_pairs = {
        (row[0], row[1])
        for row in db.query(PharmacyStock.pharmacy_id, PharmacyStock.medicine_id)
        .filter(PharmacyStock.pharmacy_id.in_(store_ids))
        .all()
    }

    rows_to_insert = []
    for pharm_id in store_ids:
        for med in starter_meds:
            if (pharm_id, med.id) in existing_pairs:
                continue
            vals = build_demo_stock_values(pharm_id, med)
            vals["last_updated_at"] = now
            rows_to_insert.append(vals)

    if not rows_to_insert:
        return

    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect_name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        db.execute(pg_insert(PharmacyStock.__table__).values(rows_to_insert).on_conflict_do_nothing())
    else:
        from sqlalchemy.dialects.sqlite import insert as sqlite_insert

        db.execute(sqlite_insert(PharmacyStock.__table__).values(rows_to_insert).on_conflict_do_nothing())
    db.commit()


def seed_database(db: Session, include_demo: bool = True) -> None:
    """Seed reference medicines and, when explicitly enabled, clearly labeled demo pharmacies and accounts."""
    seed_medicines_catalog(db)
    now = datetime.now(timezone.utc)

    if not include_demo:
        return

    if not db.query(Pharmacy).first():
        for p_data in DEMO_PHARMACIES:
            p_copy = dict(p_data)
            inventory = p_copy.pop("inventory")
            pharmacy = Pharmacy(**p_copy, last_updated_at=now)
            db.add(pharmacy)
            db.flush()
            for med_id, stock_data in inventory.items():
                if db.query(Medicine.id).filter(Medicine.id == med_id).first():
                    db.add(
                        PharmacyStock(
                            pharmacy_id=pharmacy.id,
                            medicine_id=med_id,
                            status=stock_data["status"],
                            quantity=stock_data["quantity"],
                            price=stock_data["price"],
                            last_updated="Demo snapshot",
                            last_updated_at=now,
                            inventory_verified=False,
                            inventory_verification_status="demo",
                            data_source="demo_seed",
                            update_source="demo_seed",
                            is_demo=True,
                        )
                    )
        db.commit()
    else:
        _normalize_legacy_demo_records(db, now)

    _ensure_demo_starter_stock(db, now)

    default_hash = hash_password(DEMO_DEFAULT_PASSWORD)
    for u_data in INITIAL_USERS:
        existing_user = (
            db.query(User)
            .filter((User.id == u_data["id"]) | (User.email == u_data["email"]))
            .first()
        )
        if not existing_user:
            db.add(
                User(
                    id=u_data["id"],
                    role=u_data["role"],
                    name=u_data["name"],
                    email=u_data["email"],
                    password_hash=default_hash,
                    pharmacy_id=u_data["pharmacy_id"],
                    pharmacy_name=u_data["pharmacy_name"],
                    is_active=True,
                )
            )
        elif existing_user.id == u_data["id"]:
            existing_user.email = u_data["email"]
            existing_user.name = u_data["name"]
            existing_user.pharmacy_id = u_data["pharmacy_id"]
            existing_user.pharmacy_name = u_data["pharmacy_name"]
            existing_user.is_active = True
    for legacy_user in db.query(User).filter(User.password_hash == "").all():
        legacy_user.password_hash = default_hash
    db.commit()

    if not db.query(Reservation).first():
        if (
            db.query(Pharmacy.id).filter(Pharmacy.id == "xyz-pharmacy").first()
            and db.query(Medicine.id).filter(Medicine.id == "azithral-500").first()
        ):
            db.add(
                Reservation(
                    id="res-seed-1",
                    code="RES-19782",
                    qr_token="MSQR-SEED-19782",
                    user_id="user-patient-1",
                    medicine_id="azithral-500",
                    medicine_name="Azithral 500",
                    medicine_strength="500 mg",
                    pharmacy_id="xyz-pharmacy",
                    pharmacy_name="Demo Pharmacy A (Sample Store — Indiranagar)",
                    pharmacy_address="Sample Address 1, 12th Main, Indiranagar (Demo Record)",
                    pharmacy_phone="",
                    unit_price=115.0,
                    quantity=1,
                    total_price=115.0,
                    created_at=now.strftime("%b %d, %Y, %I:%M %p"),
                    created_at_dt=now,
                    pickup_deadline=(now + timedelta(hours=24)).strftime("%b %d, %I:%M %p"),
                    expires_at_dt=now + timedelta(hours=24),
                    patient_name="Demo Patient",
                    patient_phone="",
                    time_slot="Today within 2 hours",
                    status="Ready for pickup",
                )
            )
            db.add(
                Notification(
                    id="notif-seed-1",
                    user_id="user-patient-1",
                    title="Demo Reservation Ready",
                    message="Sample hold RES-19782 at Demo Pharmacy A is ready for demonstration.",
                    time="Demo seed",
                    created_at_dt=now,
                    read=False,
                )
            )
            db.commit()


if __name__ == "__main__":
    Base.metadata.create_all(bind=engine)
    ensure_schema_updates()
    db = SessionLocal()
    try:
        seed_database(db, include_demo=True)
    finally:
        db.close()
