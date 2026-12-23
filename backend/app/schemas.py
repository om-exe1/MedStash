from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class CamelModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)


class Coordinates(BaseModel):
    x: float
    y: float


VerificationStatus = Literal["verified", "pending", "unverified", "demo"]
InventoryVerificationStatus = Literal["verified", "owner_reported", "unverified", "demo"]
StockStatus = Literal["Available", "Low stock", "Out of stock", "Unknown"]
FreshnessTier = Literal["fresh", "recent", "aging", "stale", "demo", "unknown"]


class PharmacyStockSchema(CamelModel):
    status: StockStatus
    quantity: Optional[int] = None
    price: Optional[float] = None
    lastUpdated: str = Field(alias="lastUpdated", default="Unknown")
    lastUpdatedAt: Optional[str] = Field(alias="lastUpdatedAt", default=None)
    inventoryVerified: bool = Field(alias="inventoryVerified", default=False)
    inventoryVerificationStatus: InventoryVerificationStatus = Field(
        alias="inventoryVerificationStatus", default="unverified"
    )
    dataSource: str = Field(alias="dataSource", default="pharmacy_portal")
    updateSource: str = Field(alias="updateSource", default="pharmacy_portal")
    updateSourceLabel: str = Field(alias="updateSourceLabel", default="Pharmacy Portal")
    freshnessTier: FreshnessTier = Field(alias="freshnessTier", default="unknown")
    freshnessLabel: str = Field(alias="freshnessLabel", default="Update time unknown")
    ageMinutes: Optional[int] = Field(alias="ageMinutes", default=None)
    isLive: bool = Field(alias="isLive", default=False)
    isDemo: bool = Field(alias="isDemo", default=False)
    version: int = 1


class StockUpdateSchema(BaseModel):
    status: Optional[Literal["Available", "Low stock", "Out of stock"]] = None
    quantity: Optional[int] = Field(default=None, ge=0, le=100000)
    delta: Optional[int] = Field(default=None, ge=-100000, le=100000)
    expectedVersion: Optional[int] = Field(default=None, ge=1)
    markOut: Optional[bool] = None
    price: Optional[float] = Field(default=None, gt=0, le=1000000)
    lastUpdated: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=200)


class WalkInSaleCreate(BaseModel):
    medicineId: str = Field(..., min_length=1, max_length=120)
    quantity: int = Field(..., ge=1, le=1000)
    paymentMethod: Literal["cash", "upi", "card"] = "cash"
    customerName: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=200)


class WalkInSaleSchema(CamelModel):
    id: str
    receiptCode: str
    pharmacyId: str
    medicineId: str
    medicineName: str
    quantity: int
    unitPrice: float
    totalPrice: float
    paymentMethod: str
    customerName: Optional[str] = None
    note: Optional[str] = None
    recordedByUserId: Optional[str] = None
    idempotentReplay: bool = False
    createdAt: str


class PharmacyFreshnessItemSchema(CamelModel):
    medicineId: str
    medicineName: str
    status: StockStatus
    quantity: Optional[int] = None
    price: Optional[float] = None
    inventoryVerified: bool
    updateSource: str
    updateSourceLabel: str
    freshnessTier: FreshnessTier
    freshnessLabel: str
    ageMinutes: Optional[int] = None
    isLive: bool
    lastUpdated: str
    lastUpdatedAt: Optional[str] = None


class PharmacyFreshnessReportSchema(CamelModel):
    pharmacyId: str
    pharmacyName: str
    verifiedCount: int
    unverifiedCount: int
    liveCount: int
    staleCount: int
    demoCount: int
    items: List[PharmacyFreshnessItemSchema] = []


ComparisonSort = Literal["smart", "price", "distance", "freshness", "availability"]


class PharmacyComparisonItemSchema(CamelModel):
    pharmacyId: str
    pharmacyName: str
    area: str
    address: str
    verified: bool
    verificationStatus: VerificationStatus
    isDemo: bool
    dataSource: str
    distance: Optional[float] = None
    distanceText: Optional[str] = None
    openStatus: Optional[str] = None
    phone: Optional[str] = None
    stock: Optional[PharmacyStockSchema] = None
    price: Optional[float] = None
    quantity: Optional[int] = None
    availabilityStatus: StockStatus = "Unknown"
    canReserve: bool = False
    freshnessTier: FreshnessTier = "unknown"
    freshnessLabel: str = "Update time unknown"
    ageMinutes: Optional[int] = None
    isLive: bool = False
    updateSourceLabel: str = "No feed"
    comparisonScore: float = 0.0
    highlights: List[str] = []


class PharmacyComparisonResponseSchema(CamelModel):
    medicineId: str
    medicineName: str
    medicineGeneric: str
    medicineStrength: str
    sortBy: ComparisonSort
    totalCompared: int
    inStockCount: int
    lowestPrice: Optional[float] = None
    closestDistance: Optional[float] = None
    items: List[PharmacyComparisonItemSchema] = []


class InventoryAuditLogSchema(CamelModel):
    id: str
    pharmacyId: str
    medicineId: str
    medicineName: str
    changedByUserId: Optional[str] = None
    changedByName: str
    changedByRole: str
    updateSource: str
    updateSourceLabel: str
    action: Optional[str] = None
    requestId: Optional[str] = None
    oldStatus: Optional[str] = None
    newStatus: str
    oldQuantity: Optional[int] = None
    newQuantity: Optional[int] = None
    oldPrice: Optional[float] = None
    newPrice: Optional[float] = None
    note: Optional[str] = None
    createdAt: str


CatalogSource = Literal[
    "dataset_import",
    "starter_seed",
    "rxnorm",
    "openfda",
    "pharmacy_submitted",
    "admin",
]


class ActiveIngredient(CamelModel):
    name: str
    strength: Optional[str] = None


class ExternalIds(CamelModel):
    rxcui: Optional[str] = None
    openFdaNdc: Optional[str] = None
    barcode: Optional[str] = None


class MedicineSchema(CamelModel):
    id: str
    name: str
    brandName: Optional[str] = None
    normalizedName: Optional[str] = None
    generic: str
    genericSalt: Optional[str] = None
    activeIngredients: List[ActiveIngredient] = []
    form: str
    dosageForm: Optional[str] = None
    strength: str
    packSize: Optional[str] = None
    category: str
    manufacturer: Optional[str] = None
    prescriptionRequired: bool = Field(alias="prescriptionRequired")
    rxRequired: Optional[bool] = None
    basePrice: float = Field(alias="basePrice")
    mrpINR: Optional[float] = None
    externalIds: Optional[ExternalIds] = None
    source: str = "starter_seed"
    verified: bool = True
    usageCount: int = 0
    description: str
    uses: List[str] = []
    dosage: str
    sideEffects: List[str] = Field(alias="sideEffects", default=[])
    storage: str
    popular: Optional[bool] = False


class MedicineCreate(CamelModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    brandName: Optional[str] = Field(default=None, min_length=2, max_length=160)
    generic: Optional[str] = Field(default=None, min_length=2, max_length=240)
    genericSalt: Optional[str] = Field(default=None, min_length=2, max_length=240)
    activeIngredients: List[ActiveIngredient] = []
    form: Optional[str] = Field(default=None, min_length=2, max_length=40)
    dosageForm: Optional[str] = Field(default=None, min_length=2, max_length=40)
    strength: str = Field(default="", max_length=80)
    packSize: Optional[str] = Field(default=None, max_length=80)
    category: str = Field(default="Other", min_length=2, max_length=60)
    manufacturer: Optional[str] = Field(default=None, max_length=160)
    barcode: Optional[str] = Field(default=None, max_length=80)
    rxcui: Optional[str] = Field(default=None, max_length=40)
    openFdaNdc: Optional[str] = Field(default=None, max_length=40)
    prescriptionRequired: Optional[bool] = Field(alias="prescriptionRequired", default=None)
    rxRequired: Optional[bool] = None
    basePrice: Optional[float] = Field(alias="basePrice", default=None, ge=0, le=1000000)
    mrpINR: Optional[float] = Field(default=None, ge=0, le=1000000)
    description: Optional[str] = ""
    uses: List[str] = []
    dosage: Optional[str] = ""
    sideEffects: List[str] = Field(alias="sideEffects", default=[])
    storage: Optional[str] = "Store below 25°C in a dry place."
    popular: Optional[bool] = False
    source: Optional[CatalogSource] = None
    returnExisting: Optional[bool] = False


class MedicineVerifyRequest(BaseModel):
    verified: bool = True


class MedicineBulkUpsertRequest(BaseModel):
    items: List[MedicineCreate] = Field(..., min_length=1, max_length=500)


class PharmacyCreate(CamelModel):
    name: str = Field(..., min_length=2, max_length=120)
    address: str = Field(..., min_length=5, max_length=240)
    area: str = Field(..., min_length=2, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=30)
    openStatus: Optional[str] = Field(default=None, alias="openStatus", max_length=120)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


class PharmacySchema(CamelModel):
    id: str
    name: str
    address: str
    area: str
    distance: Optional[float] = None
    distanceKm: Optional[float] = Field(alias="distanceKm", default=None)
    distanceText: Optional[str] = Field(alias="distanceText", default=None)
    rating: Optional[float] = None
    reviewsCount: Optional[int] = Field(alias="reviewsCount", default=None)
    ratingSource: Optional[str] = Field(alias="ratingSource", default=None)
    verified: bool = False
    verificationStatus: VerificationStatus = Field(alias="verificationStatus", default="unverified")
    inventoryVerified: bool = Field(alias="inventoryVerified", default=False)
    stockVerified: bool = Field(alias="stockVerified", default=False)
    holdsEnabled: bool = Field(alias="holdsEnabled", default=True)
    openStatus: Optional[str] = Field(alias="openStatus", default=None)
    phone: Optional[str] = None
    coordinates: Coordinates
    lat: Optional[float] = None
    lng: Optional[float] = None
    geo: Optional[Dict[str, Any]] = None
    dataSource: str = Field(alias="dataSource", default="pharmacy_portal")
    source: Optional[str] = None
    isDemo: bool = Field(alias="isDemo", default=False)
    lastUpdatedAt: Optional[str] = Field(alias="lastUpdatedAt", default=None)
    inventory: Dict[str, PharmacyStockSchema] = {}


class ReservationCreate(CamelModel):
    medicineId: str = Field(..., min_length=1, max_length=120)
    pharmacyId: str = Field(..., min_length=1, max_length=120)
    quantity: int = Field(..., ge=1, le=10)
    patientName: str = Field(..., min_length=1, max_length=120)
    patientPhone: Optional[str] = Field(default="", max_length=30)
    timeSlot: str = Field(default="Today within 2 hours", min_length=2, max_length=80)
    idempotencyKey: Optional[str] = Field(default=None, min_length=8, max_length=128)


class ReservationStatusUpdate(BaseModel):
    status: Literal["Confirmed", "Ready for pickup", "Picked Up", "Cancelled"]


class ReservationSchema(CamelModel):
    id: str
    code: str
    qrToken: Optional[str] = None
    qrPayload: Optional[str] = None
    userId: Optional[str] = None
    medicineId: str
    medicineName: str
    medicineStrength: Optional[str] = ""
    pharmacyId: str
    pharmacyName: str
    pharmacyAddress: Optional[str] = ""
    pharmacyPhone: Optional[str] = ""
    unitPrice: float
    quantity: int
    totalPrice: float
    createdAt: str
    createdAtIso: Optional[str] = None
    pickupDeadline: str
    expiresAtIso: Optional[str] = None
    patientName: str
    patientPhone: Optional[str] = ""
    timeSlot: str
    status: str
    verifiedAt: Optional[str] = None


class QrVerificationRequest(CamelModel):
    codeOrQrPayload: str = Field(..., min_length=3, max_length=256)
    completePickup: bool = False


class QrVerificationResponse(CamelModel):
    valid: bool
    alreadyVerified: bool
    canDispense: bool
    message: str
    reservation: Optional[ReservationSchema] = None


class UserRegisterRequest(CamelModel):
    role: Literal["patient", "pharmacy_owner"]
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)
    pharmacyName: Optional[str] = Field(default=None, max_length=120)
    pharmacyAddress: Optional[str] = Field(default=None, max_length=240)
    pharmacyArea: Optional[str] = Field(default=None, max_length=80)
    pharmacyPhone: Optional[str] = Field(default=None, max_length=30)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


class UserLoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=160)
    password: str = Field(..., min_length=1, max_length=128)


class DemoLoginRequest(BaseModel):
    role: Literal["patient", "pharmacy_owner"]


class UserProfileSchema(CamelModel):
    id: str
    role: str
    name: str
    email: str
    pharmacyId: Optional[str] = None
    pharmacyName: Optional[str] = None


class AuthResponseSchema(CamelModel):
    tokenType: str = "cookie"
    expiresIn: int
    user: UserProfileSchema


class NotificationSchema(CamelModel):
    id: str
    category: str = "system"
    medicineId: Optional[str] = None
    pharmacyId: Optional[str] = None
    title: str
    message: str
    time: str
    read: bool


class SavedMedicineSchema(CamelModel):
    id: str
    medicineId: str
    alertEnabled: bool = True
    createdAt: str


class SavedMedicineUpsertRequest(BaseModel):
    alertEnabled: bool = True


class AlertPreferenceSchema(CamelModel):
    inAppAlertsEnabled: bool = True
    notifyRestock: bool = True
    notifyLowStock: bool = False
    notifyPriceDrop: bool = False
    verifiedStoresOnly: bool = True
    updatedAt: Optional[str] = None


class AlertPreferenceUpdateRequest(BaseModel):
    inAppAlertsEnabled: bool = True
    notifyRestock: bool = True
    notifyLowStock: bool = False
    notifyPriceDrop: bool = False
    verifiedStoresOnly: bool = True
