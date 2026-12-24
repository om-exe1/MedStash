import {
  AlertPreference,
  AnalyticsSummary,
  AuthResponse,
  CatalogAutocompleteItem,
  CatalogCategoryCount,
  CatalogPageResponse,
  ComparisonSort,
  DataSourceKind,
  InventoryAuditLogEntry,
  MapConfigResponse,
  Medicine,
  Pharmacy,
  PharmacyComparisonResponse,
  PharmacyFreshnessReport,
  PharmacyStock,
  QrVerificationResult,
  Reservation,
  ResponseMeta,
  SavedMedicineRecord,
  UserProfile,
  NotificationItem,
} from "../types/domain";

const normalizeBase = (raw: string): string => {
  let cleaned = raw.trim().replace(/\/$/, "");
  if (!cleaned) return "";
  if (!cleaned.startsWith("/") && !/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  return cleaned.endsWith("/api") ? cleaned : `${cleaned}/api`;
};

const rawPrimaryUrl = (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || "").trim();
const rawFallbackUrl = (import.meta.env.VITE_API_FALLBACK_URL || "").trim();
const API_BASE = rawPrimaryUrl ? normalizeBase(rawPrimaryUrl) : "/api";
const API_FALLBACK_BASE = rawFallbackUrl ? normalizeBase(rawFallbackUrl) : null;
const API_BASES: string[] = API_FALLBACK_BASE && API_FALLBACK_BASE !== API_BASE ? [API_BASE, API_FALLBACK_BASE] : [API_BASE];
const READ_CACHE_PREFIX = "medstash_ro_cache_v1:";

export const API_CONFIG = {
  baseUrl: API_BASE,
  fallbackUrl: API_FALLBACK_BASE,
  baseUrls: API_BASES,
  timeoutMs: 30000,
  wakeUpTimeoutMs: 65000,
  isConfiguredExternal: Boolean(rawPrimaryUrl),
} as const;

export function generateIdempotencyKey(prefix: string = "ms"): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readOfflineCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${READ_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: T };
    // Expire read-only offline fallback entries after 24 hours
    if (!parsed || Date.now() - parsed.savedAt > 86400000) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeOfflineCache(key: string, data: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${READ_CACHE_PREFIX}${key}`,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function emitApiMeta(source: DataSourceKind, provider: string, cached: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("medstash-api-meta", {
      detail: { source, provider, cached, timestamp: new Date().toISOString() },
    })
  );
}

export type ApiErrorCode =
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "BAD_GATEWAY"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VALIDATION_ERROR"
  | "SERVER_ERROR"
  | "HTTP_ERROR";

export interface ApiRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
}

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// Memory-only bearer token slot for non-cookie environments (never persisted to storage)
let inMemoryAuthToken: string | null = null;
let authGeneration = 0;

export function bumpAuthGeneration(): void {
  authGeneration += 1;
}

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
  authGeneration += 1;
}

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;
  details?: unknown;
  isRetryable: boolean;

  constructor(
    message: string,
    status: number,
    code?: ApiErrorCode,
    details?: unknown,
    isRetryable?: boolean
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code ?? statusToErrorCode(status);
    this.details = details;
    this.isRetryable = isRetryable ?? (status === 0 || status === 408 || status >= 500);
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === "AbortError"
    : err instanceof Error && err.name === "AbortError";
}

function statusToErrorCode(status: number): ApiErrorCode {
  if (status === 0) return "NETWORK_ERROR";
  if (status === 408) return "TIMEOUT";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 422) return "VALIDATION_ERROR";
  if (status === 502) return "BAD_GATEWAY";
  if (status >= 500) return "SERVER_ERROR";
  return "HTTP_ERROR";
}

function formatValidationErrors(detail: unknown): string | null {
  if (!Array.isArray(detail) || detail.length === 0) return null;
  const messages = detail
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const entry = item as { loc?: unknown; msg?: unknown };
      const msg = typeof entry.msg === "string" ? entry.msg : null;
      if (!msg) return null;
      const locParts = Array.isArray(entry.loc)
        ? entry.loc.filter((part) => part !== "body" && typeof part !== "number")
        : [];
      const field = locParts.length > 0 ? String(locParts[locParts.length - 1]) : null;
      return field ? `${field}: ${msg}` : msg;
    })
    .filter((m): m is string => Boolean(m));
  return messages.length > 0 ? messages.join("; ") : null;
}

function defaultStatusMessage(status: number): string {
  switch (status) {
    case 401:
      return "Your session has expired or you are not authenticated. Please sign in.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource was not found.";
    case 422:
      return "Please check your input values and try again.";
    case 500:
      return "The server encountered an unexpected error. Please try again shortly.";
    default:
      return `Request failed (${status})`;
  }
}

async function apiRequest<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number; allowOfflineCache?: boolean; retries?: number }
): Promise<T> {
  const {
    timeoutMs = API_CONFIG.timeoutMs,
    signal: externalSignal,
    allowOfflineCache = false,
    retries,
    ...fetchInit
  } = init || {};
  const method = (fetchInit.method || "GET").toUpperCase();
  const isSafeRead = method === "GET" || method === "HEAD";
  const maxRetries = isSafeRead ? Math.max(0, retries ?? 1) : 0;
  const reqAuthGen = authGeneration;

  const headers = new Headers(fetchInit.headers || {});
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }
  if (!headers.has("Content-Type") && fetchInit.body) {
    headers.set("Content-Type", "application/json");
  }
  if (inMemoryAuthToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${inMemoryAuthToken}`);
  }

  let lastErr: unknown = null;
  const candidateBases = isSafeRead ? API_CONFIG.baseUrls : [API_CONFIG.baseUrl];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let shouldRetryAttempt = false;

    for (let i = 0; i < candidateBases.length; i++) {
      const base = candidateBases[i];
      const controller = new AbortController();
      let timedOut = false;
      const timerId = globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          globalThis.clearTimeout(timerId);
          throw new DOMException("The operation was aborted.", "AbortError");
        }
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }

      let res: Response;
      try {
        res = await fetch(`${base}${path}`, {
          ...fetchInit,
          headers,
          credentials: "include",
          signal: controller.signal,
        });
      } catch (err) {
        globalThis.clearTimeout(timerId);
        externalSignal?.removeEventListener("abort", onExternalAbort);
        if (externalSignal?.aborted || (isAbortError(err) && !timedOut)) {
          throw err;
        }
        lastErr = timedOut
          ? new ApiError(
              "The MedStash API request timed out while waking up. Please try again.",
              408,
              "TIMEOUT"
            )
          : new ApiError(
              "Unable to reach the MedStash API server. Please ensure the backend is running.",
              0,
              "NETWORK_ERROR"
            );
        shouldRetryAttempt = true;
        if (i + 1 < candidateBases.length) continue;
        break;
      } finally {
        globalThis.clearTimeout(timerId);
        externalSignal?.removeEventListener("abort", onExternalAbort);
      }

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/html")) {
        lastErr = new ApiError(
          "API returned HTML instead of JSON. Verify backend deployment or VITE_API_BASE_URL configuration.",
          502,
          "BAD_GATEWAY"
        );
        if (isSafeRead && i + 1 < candidateBases.length) continue;
        throw lastErr;
      }

      if (!res.ok) {
        // Retry transient 5xx/408 errors on safe reads (fallback deploy first, then backoff retry)
        if (isSafeRead && [408, 502, 503, 504].includes(res.status)) {
          lastErr = new ApiError(defaultStatusMessage(res.status), res.status);
          shouldRetryAttempt = true;
          if (i + 1 < candidateBases.length) continue;
          if (attempt < maxRetries) break;
          throw lastErr;
        }

        let detail = defaultStatusMessage(res.status);
        let details: unknown;
        try {
          const errBody = await res.json();
          details = errBody?.detail ?? errBody?.error?.message;
          if (typeof errBody?.detail === "string" && errBody.detail.trim()) {
            detail = errBody.detail;
          } else if (typeof errBody?.error?.message === "string" && errBody.error.message.trim()) {
            detail = errBody.error.message;
          } else {
            const formatted = formatValidationErrors(errBody?.detail);
            if (formatted) {
              detail = formatted;
            }
          }
        } catch {
          // Non-JSON error body; keep status-specific fallback
        }

        if (
          res.status === 401 &&
          reqAuthGen === authGeneration &&
          !path.startsWith("/auth/login") &&
          !path.startsWith("/auth/register") &&
          !path.startsWith("/auth/demo-login") &&
          !path.startsWith("/auth/me") &&
          typeof window !== "undefined"
        ) {
          window.dispatchEvent(new CustomEvent("medstash-session-expired", { detail }));
        }

        throw new ApiError(detail, res.status, statusToErrorCode(res.status), details);
      }

      const headerSource = res.headers.get("X-Data-Source") as DataSourceKind | null;
      const headerProvider = res.headers.get("X-Provider") || (i > 0 ? "fallback_deploy" : "medstash_api");
      const headerCached = res.headers.get("X-Cache") === "HIT";
      if (headerSource) {
        emitApiMeta(i > 0 ? "fallback_api" : headerSource, headerProvider, headerCached);
      } else if (i > 0) {
        emitApiMeta("fallback_api", "fallback_deploy", false);
      }

      if (res.status === 204) {
        return undefined as T;
      }
      const payload = (await res.json()) as T;
      if (isSafeRead && allowOfflineCache) {
        writeOfflineCache(path, payload);
      }
      return payload;
    }

    if (shouldRetryAttempt && attempt < maxRetries) {
      await sleepWithAbort(1500 * (attempt + 1), externalSignal);
      continue;
    }
    break;
  }

  // Read-only offline cache fallback (never fakes writes!)
  if (isSafeRead && allowOfflineCache) {
    const cached = readOfflineCache<T>(path);
    if (cached !== null) {
      emitApiMeta("cache", "browser_offline_cache", true);
      return cached;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new ApiError("Unable to reach MedStash API.", 0, "NETWORK_ERROR");
}

export function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export const api = {
  // Health check
  async checkHealth(options?: ApiRequestOptions): Promise<{
    status: string;
    service: string;
    version: string;
    demoMode?: boolean;
    demoLoginEnabled?: boolean;
    storageBackend?: string;
  }> {
    return apiRequest<{
      status: string;
      service: string;
      version: string;
      demoMode?: boolean;
      demoLoginEnabled?: boolean;
      storageBackend?: string;
    }>("/health", options);
  },

  // Medicines
  async getMedicines(
    params?: { q?: string; category?: string; popular?: boolean },
    options?: ApiRequestOptions
  ): Promise<Medicine[]> {
    const searchParams = new URLSearchParams();
    if (params?.q) searchParams.set("q", params.q);
    if (params?.category && params.category !== "All") searchParams.set("category", params.category);
    if (params?.popular !== undefined) searchParams.set("popular", String(params.popular));
    const qs = searchParams.toString();
    return apiRequest<Medicine[]>(`/medicines${qs ? `?${qs}` : ""}`, options);
  },

  async getMedicineById(id: string, options?: ApiRequestOptions): Promise<Medicine> {
    return apiRequest<Medicine>(`/medicines/${encodeURIComponent(id)}`, options);
  },

  async autocompleteMedicines(
    query: string,
    limit: number = 12,
    options?: ApiRequestOptions
  ): Promise<{ items: CatalogAutocompleteItem[]; disclaimer: string; meta: ResponseMeta }> {
    const qs = new URLSearchParams({ q: query, limit: String(limit) });
    const res = await apiRequest<{
      ok: boolean;
      data: { query: string; items: CatalogAutocompleteItem[]; disclaimer: string };
      meta: ResponseMeta;
    }>(`/medicines/autocomplete?${qs.toString()}`, options);
    return {
      items: res.data?.items || [],
      disclaimer: res.data?.disclaimer || "",
      meta: res.meta,
    };
  },

  async getCatalogMedicines(
    params?: {
      q?: string;
      category?: string;
      dosageForm?: string;
      rxRequired?: boolean;
      letter?: string;
      verifiedOnly?: boolean;
      source?: string;
      sort?: "popular" | "name_asc" | "name_desc" | "mrp_asc";
      page?: number;
      limit?: number;
      afterId?: string;
    },
    options?: ApiRequestOptions
  ): Promise<CatalogPageResponse> {
    const qs = new URLSearchParams({ envelope: "true" });
    if (params?.q) qs.set("q", params.q);
    if (params?.category && params.category !== "All") qs.set("category", params.category);
    if (params?.dosageForm && params.dosageForm !== "all") qs.set("dosageForm", params.dosageForm);
    if (params?.rxRequired !== undefined) qs.set("rxRequired", String(params.rxRequired));
    if (params?.letter && params.letter !== "All") qs.set("letter", params.letter);
    if (params?.verifiedOnly) qs.set("verifiedOnly", "true");
    if (params?.source) qs.set("source", params.source);
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.afterId) qs.set("afterId", params.afterId);
    const res = await apiRequest<{
      ok: boolean;
      data: { items: CatalogAutocompleteItem[]; pagination: CatalogPageResponse["pagination"] };
      meta: CatalogPageResponse["meta"];
    }>(`/medicines?${qs.toString()}`, { ...options, allowOfflineCache: true });
    return {
      items: res.data?.items || [],
      pagination: res.data?.pagination,
      meta: res.meta,
    };
  },

  async getMedicineCategories(
    options?: ApiRequestOptions
  ): Promise<{ categories: CatalogCategoryCount[]; totalMedicines: number }> {
    const res = await apiRequest<{
      ok: boolean;
      data: { categories: CatalogCategoryCount[]; totalMedicines: number };
    }>("/medicines/categories", { ...options, allowOfflineCache: true });
    return res.data || { categories: [], totalMedicines: 0 };
  },

  async lookupMedicineBarcode(
    code: string,
    options?: ApiRequestOptions
  ): Promise<CatalogAutocompleteItem & { disclaimer?: string }> {
    const res = await apiRequest<{
      ok: boolean;
      data: CatalogAutocompleteItem & { disclaimer?: string };
    }>(`/medicines/barcode/${encodeURIComponent(code.trim())}`, options);
    return res.data;
  },

  async createMedicine(data: Partial<Medicine> & { returnExisting?: boolean; rxcui?: string | null; openFdaNdc?: string | null; barcode?: string | null }): Promise<Medicine> {
    return apiRequest<Medicine>("/medicines", {
      method: "POST",
      headers: { "Idempotency-Key": generateIdempotencyKey("med") },
      body: JSON.stringify(data),
    });
  },

  async getMapConfig(options?: ApiRequestOptions): Promise<MapConfigResponse> {
    const res = await apiRequest<{ ok: boolean; data: MapConfigResponse }>("/map/config", {
      ...options,
      allowOfflineCache: true,
    });
    return res.data;
  },

  async issueHoldsStreamTicket(): Promise<{ ticket: string; expiresInSeconds: number }> {
    const res = await apiRequest<{ ok: boolean; data: { ticket: string; expiresInSeconds: number } }>(
      "/pharmacy/holds/stream-ticket",
      { method: "POST" }
    );
    return res.data;
  },

  async pollPharmacyHolds(
    statusFilter: "PENDING" | "HANDED_OVER" | "CANCELLED" | "EXPIRED" = "PENDING",
    etag?: string | null
  ): Promise<{ notModified: boolean; etag: string | null; items: unknown[] }> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };
    if (etag) headers["If-None-Match"] = etag;
    if (inMemoryAuthToken) headers["Authorization"] = `Bearer ${inMemoryAuthToken}`;

    const res = await fetch(
      `${API_CONFIG.baseUrl}/pharmacy/holds?status=${encodeURIComponent(statusFilter)}`,
      { method: "GET", headers, credentials: "include" }
    );
    if (res.status === 304) {
      return { notModified: true, etag: res.headers.get("ETag") || etag || null, items: [] };
    }
    if (!res.ok) {
      throw new ApiError(defaultStatusMessage(res.status), res.status);
    }
    const body = (await res.json()) as { ok: boolean; data: unknown[] };
    return { notModified: false, etag: res.headers.get("ETag"), items: body.data || [] };
  },

  async recordWalkInSale(
    pharmacyId: string,
    data: {
      medicineId: string;
      quantity: number;
      paymentMethod?: "cash" | "upi" | "card";
      customerName?: string;
      note?: string;
      idempotencyKey?: string;
    }
  ): Promise<unknown> {
    const idem = data.idempotencyKey || generateIdempotencyKey("wks");
    return apiRequest(`/pharmacies/${encodeURIComponent(pharmacyId)}/walk-in-sales`, {
      method: "POST",
      headers: { "Idempotency-Key": idem },
      body: JSON.stringify(data),
    });
  },

  // Pharmacies
  async getPharmacies(
    coords?: { lat: number; lng: number } | null,
    options?: ApiRequestOptions & { medicineId?: string }
  ): Promise<Pharmacy[]> {
    const params = new URLSearchParams();
    if (coords) {
      params.set("lat", String(coords.lat));
      params.set("lng", String(coords.lng));
    }
    if (options?.medicineId) {
      params.set("medicine_id", options.medicineId);
    }
    const qs = params.toString();
    return apiRequest<Pharmacy[]>(`/pharmacies${qs ? `?${qs}` : ""}`, options);
  },

  async getPharmacyById(
    id: string,
    coords?: { lat: number; lng: number } | null,
    options?: ApiRequestOptions
  ): Promise<Pharmacy> {
    const qs = coords ? `?lat=${coords.lat}&lng=${coords.lng}` : "";
    return apiRequest<Pharmacy>(`/pharmacies/${encodeURIComponent(id)}${qs}`, options);
  },

  async getNearbyPharmacies(
    lat: number,
    lng: number,
    radius: number = 5.0,
    options?: ApiRequestOptions
  ): Promise<Pharmacy[]> {
    return apiRequest<Pharmacy[]>(
      `/pharmacies/nearby?lat=${lat}&lng=${lng}&radius=${radius}`,
      options
    );
  },

  async comparePharmacies(
    params: {
      medicineId: string;
      lat?: number | null;
      lng?: number | null;
      maxDistance?: number;
      sortBy?: ComparisonSort;
      inStockOnly?: boolean;
      verifiedOnly?: boolean;
    },
    options?: ApiRequestOptions
  ): Promise<PharmacyComparisonResponse> {
    const qs = new URLSearchParams();
    qs.set("medicine_id", params.medicineId);
    if (params.lat != null && params.lng != null) {
      qs.set("lat", String(params.lat));
      qs.set("lng", String(params.lng));
    }
    if (params.maxDistance != null) qs.set("max_distance", String(params.maxDistance));
    if (params.sortBy) qs.set("sort_by", params.sortBy);
    if (params.inStockOnly) qs.set("in_stock_only", "true");
    if (params.verifiedOnly) qs.set("verified_only", "true");
    return apiRequest<PharmacyComparisonResponse>(`/pharmacies/compare?${qs.toString()}`, options);
  },

  async searchAreaPharmacies(
    query: string,
    radius: number = 10.0,
    options?: ApiRequestOptions
  ): Promise<Pharmacy[]> {
    return apiRequest<Pharmacy[]>(
      `/pharmacies/search-area?q=${encodeURIComponent(query)}&radius=${radius}`,
      options
    );
  },

  async getPharmacyFreshness(
    pharmacyId: string,
    verifiedOnly?: boolean,
    options?: ApiRequestOptions
  ): Promise<PharmacyFreshnessReport> {
    const qs =
      verifiedOnly === undefined ? "" : `?verified_only=${String(verifiedOnly)}`;
    return apiRequest<PharmacyFreshnessReport>(
      `/pharmacies/${encodeURIComponent(pharmacyId)}/freshness${qs}`,
      options
    );
  },

  async getPharmacyAuditHistory(
    pharmacyId: string,
    params?: { medicineId?: string; updateSource?: string; limit?: number },
    options?: ApiRequestOptions
  ): Promise<InventoryAuditLogEntry[]> {
    const qs = new URLSearchParams();
    if (params?.medicineId) qs.set("medicine_id", params.medicineId);
    if (params?.updateSource) qs.set("update_source", params.updateSource);
    if (params?.limit != null) qs.set("limit", String(params.limit));
    const qStr = qs.toString();
    return apiRequest<InventoryAuditLogEntry[]>(
      `/pharmacies/${encodeURIComponent(pharmacyId)}/audit-history${qStr ? `?${qStr}` : ""}`,
      options
    );
  },

  async updateStock(
    pharmacyId: string,
    medicineId: string,
    data: { status?: string; quantity?: number; price?: number; lastUpdated?: string }
  ): Promise<PharmacyStock> {
    return apiRequest<PharmacyStock>(
      `/pharmacies/${encodeURIComponent(pharmacyId)}/inventory/${encodeURIComponent(medicineId)}`,
      {
        method: "PUT",
        body: JSON.stringify(data),
      }
    );
  },

  // Reservations
  async getReservations(
    statusFilter?: string,
    options?: ApiRequestOptions
  ): Promise<Reservation[]> {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
    return apiRequest<Reservation[]>(`/reservations${qs}`, options);
  },

  async createReservation(data: {
    medicineId: string;
    pharmacyId: string;
    quantity: number;
    patientName: string;
    patientPhone?: string;
    timeSlot?: string;
    idempotencyKey?: string;
  }): Promise<Reservation> {
    const headers: Record<string, string> = {
      "Idempotency-Key": data.idempotencyKey || generateIdempotencyKey("hold"),
    };
    return apiRequest<Reservation>("/reservations", {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    });
  },

  async updateReservationStatus(id: string, status: Reservation["status"]): Promise<Reservation> {
    return apiRequest<Reservation>(`/reservations/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },

  async verifyReservationCode(code: string): Promise<Reservation> {
    return apiRequest<Reservation>(`/reservations/verify/${encodeURIComponent(code.trim())}`);
  },

  async verifyReservationQr(
    codeOrQrPayload: string,
    completePickup: boolean = false
  ): Promise<QrVerificationResult> {
    return apiRequest<QrVerificationResult>("/reservations/verify-qr", {
      method: "POST",
      body: JSON.stringify({
        codeOrQrPayload: codeOrQrPayload.trim(),
        completePickup,
      }),
    });
  },

  // Analytics
  async getAnalyticsSummary(): Promise<AnalyticsSummary> {
    return apiRequest<AnalyticsSummary>("/analytics/summary");
  },

  // Auth (HttpOnly cookie sessions; no localStorage token storage)
  async register(data: {
    role: "patient" | "pharmacy_owner";
    name: string;
    email: string;
    password: string;
    pharmacyName?: string;
    pharmacyAddress?: string;
    pharmacyArea?: string;
    pharmacyPhone?: string;
    lat?: number;
    lng?: number;
  }): Promise<AuthResponse> {
    return apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async login(email: string, password: string): Promise<AuthResponse> {
    return apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },

  async demoLogin(role: "patient" | "pharmacy_owner"): Promise<AuthResponse> {
    return apiRequest<AuthResponse>("/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ role }),
    });
  },

  async getMe(options?: ApiRequestOptions): Promise<UserProfile> {
    return apiRequest<UserProfile>("/auth/me", options);
  },

  async logout(): Promise<void> {
    await apiRequest("/auth/logout", { method: "POST" });
  },

  // Notifications & Availability Alerts
  async getNotifications(options?: ApiRequestOptions): Promise<NotificationItem[]> {
    return apiRequest<NotificationItem[]>("/notifications", options);
  },

  async markNotificationsRead(): Promise<void> {
    await apiRequest("/notifications/mark-read", { method: "PATCH" });
  },

  async markNotificationRead(notificationId: string): Promise<void> {
    await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: "PATCH",
    });
  },

  async getSavedMedicines(options?: ApiRequestOptions): Promise<SavedMedicineRecord[]> {
    return apiRequest<SavedMedicineRecord[]>("/alerts/saved", options);
  },

  async saveMedicine(
    medicineId: string,
    alertEnabled: boolean = true
  ): Promise<SavedMedicineRecord> {
    return apiRequest<SavedMedicineRecord>(
      `/alerts/saved/${encodeURIComponent(medicineId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ alertEnabled }),
      }
    );
  },

  async removeSavedMedicine(medicineId: string): Promise<void> {
    await apiRequest(`/alerts/saved/${encodeURIComponent(medicineId)}`, {
      method: "DELETE",
    });
  },

  async getAlertPreferences(options?: ApiRequestOptions): Promise<AlertPreference> {
    return apiRequest<AlertPreference>("/alerts/preferences", options);
  },

  async updateAlertPreferences(prefs: AlertPreference): Promise<AlertPreference> {
    return apiRequest<AlertPreference>("/alerts/preferences", {
      method: "PUT",
      body: JSON.stringify(prefs),
    });
  },
};
