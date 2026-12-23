export type VerificationStatus = "verified" | "pending" | "unverified" | "demo";
export type InventoryVerificationStatus = "verified" | "owner_reported" | "unverified" | "demo";
export type StockStatus = "Available" | "Low stock" | "Out of stock" | "Unknown";
export type FreshnessTier = "fresh" | "recent" | "aging" | "stale" | "demo" | "unknown";
export type DataSourceKind = "live" | "fallback_api" | "cache" | "demo_seed";

export interface ResponseMeta {
  source: DataSourceKind;
  provider: string;
  fallbackUsed: boolean;
  attemptedProviders?: Array<{ name: string; status: string; latencyMs?: number; error?: string }>;
  cached: boolean;
  latencyMs: number;
  timestamp: string;
}

export interface MapConfigResponse {
  provider: "mapbox" | "osm_leaflet";
  mapboxConfigured: boolean;
  mapboxPublicToken: string | null;
  mapboxStyleUrl: string | null;
  fallbackTileUrl: string;
  fallbackAttribution: string;
  externalRoutingEnabled: boolean;
  defaultCenter: { lat: number; lng: number };
}

export type CatalogSource =
  | "dataset_import"
  | "starter_seed"
  | "rxnorm"
  | "openfda"
  | "pharmacy_submitted"
  | "admin";

export interface ActiveIngredient {
  name: string;
  strength?: string | null;
}

export interface ExternalIds {
  rxcui?: string | null;
  openFdaNdc?: string | null;
  barcode?: string | null;
}

export interface CatalogAutocompleteItem {
  id: string;
  _id?: string;
  name: string;
  brandName: string;
  normalizedName: string;
  generic: string;
  genericSalt: string;
  dosageForm: string;
  form: string;
  strength: string;
  packSize?: string | null;
  category: string;
  manufacturer?: string | null;
  mrpINR?: number | null;
  basePrice: number;
  rxRequired: boolean;
  prescriptionRequired: boolean;
  rxcui?: string | null;
  openFdaNdc?: string | null;
  source: CatalogSource | string;
  verified: boolean;
  usageCount?: number;
}

export interface CatalogPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface CatalogPageResponse {
  items: CatalogAutocompleteItem[];
  pagination: CatalogPagination;
  meta: ResponseMeta & { totalKnown?: number };
}

export interface CatalogCategoryCount {
  category: string;
  count: number;
}

export interface Medicine {
  id: string;
  name: string;
  brandName?: string;
  normalizedName?: string;
  generic: string;
  genericSalt?: string;
  activeIngredients?: ActiveIngredient[];
  form: "Tablet" | "Capsule" | "Gel" | "Syrup" | "Inhaler" | "Injection" | string;
  dosageForm?: string;
  strength: string;
  packSize?: string | null;
  category:
    | "Pain relief"
    | "Antibiotic"
    | "Allergy"
    | "Cold & flu"
    | "Digestive"
    | "Cardiac"
    | "Rare & Orphan"
    | "Oncology"
    | "Immunology"
    | "Diabetes"
    | "Endocrine"
    | "Neurology"
    | "Respiratory"
    | "Nutritional"
    | string;
  manufacturer?: string | null;
  prescriptionRequired: boolean;
  rxRequired?: boolean;
  basePrice: number;
  mrpINR?: number | null;
  externalIds?: ExternalIds;
  source?: CatalogSource | string;
  verified?: boolean;
  usageCount?: number;
  description: string;
  uses: string[];
  dosage: string;
  sideEffects: string[];
  storage: string;
  popular?: boolean;
  substitutes?: CatalogAutocompleteItem[];
  disclaimer?: string;
}

export interface PharmacyStock {
  status: StockStatus;
  quantity: number | null;
  price: number | null;
  lastUpdated: string;
  lastUpdatedAt?: string | null;
  inventoryVerified: boolean;
  inventoryVerificationStatus: InventoryVerificationStatus;
  dataSource: string;
  updateSource?: string;
  updateSourceLabel?: string;
  freshnessTier?: FreshnessTier;
  freshnessLabel?: string;
  ageMinutes?: number | null;
  isLive?: boolean;
  isDemo: boolean;
}

export interface PharmacyFreshnessReport {
  pharmacyId: string;
  pharmacyName: string;
  verifiedCount: number;
  unverifiedCount: number;
  liveCount: number;
  staleCount: number;
  demoCount: number;
  items: Array<{
    medicineId: string;
    medicineName: string;
    status: StockStatus;
    quantity: number | null;
    price: number | null;
    inventoryVerified: boolean;
    updateSource: string;
    updateSourceLabel: string;
    freshnessTier: FreshnessTier;
    freshnessLabel: string;
    ageMinutes: number | null;
    isLive: boolean;
    lastUpdated: string;
    lastUpdatedAt?: string | null;
  }>;
}

export interface Pharmacy {
  id: string;
  name: string;
  address: string;
  area: string;
  distance: number | null;
  distanceKm?: number | null;
  distanceText: string | null;
  rating: number | null;
  reviewsCount: number | null;
  ratingSource?: string | null;
  verified: boolean;
  verificationStatus: VerificationStatus;
  inventoryVerified: boolean;
  stockVerified?: boolean;
  holdsEnabled?: boolean;
  openStatus: string | null;
  phone: string | null;
  coordinates: { x: number; y: number };
  lat?: number | null;
  lng?: number | null;
  geo?: { type: "Point"; coordinates: [number, number] } | null;
  dataSource: string;
  source?: string | null;
  isDemo: boolean;
  lastUpdatedAt?: string | null;
  inventory: Record<string, PharmacyStock>;
}

export interface Reservation {
  id: string;
  code: string;
  qrToken?: string | null;
  qrPayload?: string | null;
  userId?: string | null;
  medicineId: string;
  medicineName: string;
  medicineStrength: string;
  pharmacyId: string;
  pharmacyName: string;
  pharmacyAddress: string;
  pharmacyPhone: string;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  createdAt: string;
  createdAtIso?: string | null;
  pickupDeadline: string;
  expiresAtIso?: string | null;
  patientName: string;
  patientPhone?: string;
  timeSlot: string;
  status: "Confirmed" | "Ready for pickup" | "Picked Up" | "Cancelled";
  verifiedAt?: string | null;
}

export interface QrVerificationResult {
  valid: boolean;
  alreadyVerified: boolean;
  canDispense: boolean;
  message: string;
  reservation: Reservation | null;
}

export type ComparisonSort = "smart" | "price" | "distance" | "freshness" | "availability";

export interface PharmacyComparisonItem {
  pharmacyId: string;
  pharmacyName: string;
  area: string;
  address: string;
  verified: boolean;
  verificationStatus: VerificationStatus;
  isDemo: boolean;
  dataSource: string;
  distance: number | null;
  distanceText: string | null;
  openStatus: string | null;
  phone: string | null;
  stock: PharmacyStock | null;
  price: number | null;
  quantity: number | null;
  availabilityStatus: StockStatus;
  canReserve: boolean;
  freshnessTier: FreshnessTier;
  freshnessLabel: string;
  ageMinutes: number | null;
  isLive: boolean;
  updateSourceLabel: string;
  comparisonScore: number;
  highlights: string[];
}

export interface PharmacyComparisonResponse {
  medicineId: string;
  medicineName: string;
  medicineGeneric: string;
  medicineStrength: string;
  sortBy: ComparisonSort;
  totalCompared: number;
  inStockCount: number;
  lowestPrice: number | null;
  closestDistance: number | null;
  items: PharmacyComparisonItem[];
}

export interface InventoryAuditLogEntry {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  changedByUserId?: string | null;
  changedByName: string;
  changedByRole: string;
  updateSource: string;
  updateSourceLabel: string;
  oldStatus?: string | null;
  newStatus: string;
  oldQuantity?: number | null;
  newQuantity?: number | null;
  oldPrice?: number | null;
  newPrice?: number | null;
  note?: string | null;
  createdAt: string;
}

export interface ToastItem {
  id: string;
  title: string;
  message: string;
  type: "success" | "info" | "error";
}

export interface NotificationItem {
  id: string;
  category?: "availability_alert" | "reservation" | "system" | string;
  medicineId?: string | null;
  pharmacyId?: string | null;
  title: string;
  message: string;
  time: string;
  read: boolean;
}

export interface SavedMedicineRecord {
  id: string;
  medicineId: string;
  alertEnabled: boolean;
  createdAt: string;
}

export interface AlertPreference {
  inAppAlertsEnabled: boolean;
  notifyRestock: boolean;
  notifyLowStock: boolean;
  notifyPriceDrop: boolean;
  verifiedStoresOnly: boolean;
  updatedAt?: string | null;
}

export interface UserProfile {
  id: string;
  role: "patient" | "pharmacy_owner";
  name: string;
  email: string;
  pharmacyId?: string | null;
  pharmacyName?: string | null;
}

export interface AuthResponse {
  tokenType: string;
  expiresIn: number;
  user: UserProfile;
}

export interface AnalyticsSummary {
  pharmacyId: string;
  totalMedicines: number;
  totalPharmacies: number;
  activeReservations: number;
  completedReservations: number;
  lowStockCount: number;
  outOfStockCount: number;
}
