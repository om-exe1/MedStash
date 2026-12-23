"""Shared normalization, active-ingredient parsing, and dedupeKey helpers for Master Medicine Catalog."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]+")
_MULTISPACE_RE = re.compile(r"\s+")
_SLUG_RE = re.compile(r"[^a-z0-9]+")
_STRENGTH_RE = re.compile(r"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|%|w/v|w/w))\b", re.IGNORECASE)
_PAREN_STRENGTH_RE = re.compile(r"^\s*([^(]+?)\s*\(([^)]+)\)\s*$")

CANONICAL_DOSAGE_FORMS = {
    "tablet": "tablet",
    "tab": "tablet",
    "tabs": "tablet",
    "tablets": "tablet",
    "capsule": "capsule",
    "cap": "capsule",
    "caps": "capsule",
    "capsules": "capsule",
    "syrup": "syrup",
    "suspension": "syrup",
    "oral solution": "syrup",
    "liquid": "syrup",
    "elixir": "syrup",
    "injection": "injection",
    "inj": "injection",
    "vial": "injection",
    "ampoule": "injection",
    "cream": "cream",
    "gel": "cream",
    "ointment": "cream",
    "lotion": "cream",
    "topical": "cream",
    "drops": "drops",
    "drop": "drops",
    "eye drops": "drops",
    "ear drops": "drops",
    "nasal drops": "drops",
    "inhaler": "inhaler",
    "rotacap": "inhaler",
    "respule": "inhaler",
    "nebulizer": "inhaler",
    "spray": "inhaler",
}

CATEGORY_NORMALIZATION = {
    "pain relief": "Pain relief",
    "analgesic": "Pain relief",
    "antibiotic": "Antibiotic",
    "allergy": "Allergy",
    "antihistamine": "Allergy",
    "cold & flu": "Cold & flu",
    "digestive": "Digestive",
    "gastro": "Digestive",
    "gastrointestinal": "Digestive",
    "cardiac": "Cardiac",
    "cardiovascular": "Cardiac",
    "diabetes": "Diabetes",
    "antidiabetic": "Diabetes",
    "respiratory": "Respiratory",
    "asthma": "Respiratory",
    "vitamins": "Nutritional",
    "nutritional": "Nutritional",
    "supplement": "Nutritional",
    "dermatology": "Dermatology",
    "eye care": "Eye & Ear",
    "neurology": "Neurology",
    "endocrine": "Endocrine",
    "thyroid": "Endocrine",
    "other": "Other",
}


def normalize_text(raw: str) -> str:
    """Lowercase alphanumeric normalization safe against regex injection / ReDoS."""
    cleaned = _NON_ALNUM_RE.sub(" ", (raw or "").lower())
    return _MULTISPACE_RE.sub(" ", cleaned).strip()


def slugify(raw: str, max_len: int = 120) -> str:
    slug = _SLUG_RE.sub("-", (raw or "").lower()).strip("-")
    return slug[:max_len].strip("-") or "medicine"


def normalize_dosage_form(raw: Optional[str], fallback_text: str = "") -> str:
    candidate = normalize_text(raw or "")
    if candidate in CANONICAL_DOSAGE_FORMS:
        return CANONICAL_DOSAGE_FORMS[candidate]
    for key, val in CANONICAL_DOSAGE_FORMS.items():
        if key in candidate:
            return val
    fb = normalize_text(fallback_text)
    for key, val in CANONICAL_DOSAGE_FORMS.items():
        if re.search(rf"\b{re.escape(key)}\b", fb):
            return val
    return "other"


def display_dosage_form(dosage_form: str) -> str:
    df = (dosage_form or "other").strip().lower()
    if df == "other":
        return "Other"
    return df.capitalize()


def normalize_category(raw: Optional[str], generic_salt: str = "") -> str:
    clean = (raw or "").strip()
    key = clean.lower()
    if key in CATEGORY_NORMALIZATION:
        return CATEGORY_NORMALIZATION[key]
    if clean:
        return clean
    salt_l = (generic_salt or "").lower()
    if any(k in salt_l for k in ("paracetamol", "ibuprofen", "diclofenac", "aceclofenac", "aspirin", "tramadol", "naproxen")):
        return "Pain relief"
    if any(k in salt_l for k in ("amoxicillin", "azithromycin", "cefixime", "ciprofloxacin", "ofloxacin", "doxycycline", "clavulan", "cefuroxime")):
        return "Antibiotic"
    if any(k in salt_l for k in ("pantoprazole", "omeprazole", "rabeprazole", "domperidone", "ondansetron", "ranitidine", "loperamide", "oral rehydration")):
        return "Digestive"
    if any(k in salt_l for k in ("metformin", "glimepiride", "sitagliptin", "insulin", "dapagliflozin", "voglibose", "teneligliptin")):
        return "Diabetes"
    if any(k in salt_l for k in ("amlodipine", "telmisartan", "losartan", "atorvastatin", "rosuvastatin", "metoprolol", "atenolol", "clopidogrel", "ramipril")):
        return "Cardiac"
    if any(k in salt_l for k in ("cetirizine", "levocetirizine", "fexofenadine", "loratadine", "chlorpheniramine")):
        return "Allergy"
    if any(k in salt_l for k in ("salbutamol", "montelukast", "budesonide", "ambroxol", "terbutaline", "guaifenesin")):
        return "Respiratory"
    if any(k in salt_l for k in ("vitamin", "calcium", "iron", "ferrous", "folic", "cholecalciferol", "methylcobalamin", "zinc")):
        return "Nutritional"
    return "Other"


def parse_active_ingredients(generic_salt: str, explicit: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """Parse 'Paracetamol (650mg) + Caffeine (50mg)' into structured activeIngredients."""
    if explicit and isinstance(explicit, list):
        out: List[Dict[str, Any]] = []
        for item in explicit:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            strength = item.get("strength")
            entry: Dict[str, Any] = {"name": name}
            if strength is not None and str(strength).strip():
                entry["strength"] = str(strength).strip()
            out.append(entry)
        if out:
            return out

    raw = (generic_salt or "").strip()
    if not raw:
        return []
    parts = re.split(r"\s*(?:\+|&|,\s*and\s+|\band\b|/)\s*", raw)
    ingredients: List[Dict[str, Any]] = []
    for part in parts:
        p = part.strip()
        if not p or len(p) < 2:
            continue
        m_paren = _PAREN_STRENGTH_RE.match(p)
        if m_paren:
            name_val = m_paren.group(1).strip()
            str_val = m_paren.group(2).strip()
            ingredients.append({"name": name_val, "strength": str_val})
            continue
        m_str = _STRENGTH_RE.search(p)
        if m_str:
            str_val = m_str.group(1).strip()
            name_val = p.replace(m_str.group(0), "").strip(" -()")
            ingredients.append({"name": name_val or p, "strength": str_val})
        else:
            ingredients.append({"name": p})
    return ingredients


def extract_strength_from_text(text: str) -> str:
    matches = _STRENGTH_RE.findall(text or "")
    if not matches:
        return ""
    return " / ".join(dict.fromkeys(m.strip() for m in matches[:3]))


def build_dedupe_key(
    brand_name: str,
    strength: Optional[str] = "",
    pack_size: Optional[str] = "",
    manufacturer: Optional[str] = "",
) -> str:
    """Stable unique key across repeated imports: normalizedName + strength + packSize + manufacturer."""
    norm_brand = normalize_text(brand_name)
    norm_str = normalize_text(strength or "")
    norm_pack = normalize_text(pack_size or "")
    norm_mfg = normalize_text(manufacturer or "")
    combined = "|".join(p for p in (norm_brand, norm_str, norm_pack, norm_mfg) if p)
    return slugify(combined, max_len=160)


def parse_price_inr(raw: Any) -> Optional[float]:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return round(val, 2) if val >= 0 else None
    cleaned = re.sub(r"[^0-9.]", "", str(raw).strip())
    if not cleaned:
        return None
    try:
        val = float(cleaned)
    except ValueError:
        return None
    return round(val, 2) if val >= 0 else None


def normalize_boolean(raw: Any, default: bool = False) -> bool:
    if isinstance(raw, bool):
        return raw
    if raw is None:
        return default
    s = str(raw).strip().lower()
    if s in ("true", "1", "yes", "y", "rx"):
        return True
    if s in ("false", "0", "no", "n", "otc"):
        return False
    return default


def parse_ingredients_keyset(active_ingredients: Optional[List[Dict[str, Any]]], generic_salt: str) -> set[str]:
    names: set[str] = set()
    for item in active_ingredients or []:
        n = normalize_text(str(item.get("name") or ""))
        if n and len(n) >= 3:
            names.add(n)
    if not names and generic_salt:
        for item in parse_active_ingredients(generic_salt):
            n = normalize_text(item["name"])
            if n and len(n) >= 3:
                names.add(n)
    return names
