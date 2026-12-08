import {
  AlertPreference,
  AnalyticsSummary,
  AuthResponse,
  ComparisonSort,
  InventoryAuditLogEntry,
  Medicine,
  NotificationItem,
  Pharmacy,
  PharmacyComparisonResponse,
  PharmacyFreshnessReport,
  PharmacyStock,
  QrVerificationResult,
  Reservation,
  SavedMedicineRecord,
  UserProfile,
} from "../types/domain";

const rawApiUrl = (import.meta.env.VITE_API_URL || "").trim().replace(/\/$/, "");
const API_BASE = rawApiUrl ? `${rawApiUrl}/api` : "/api";

export const API_CONFIG = {
  baseUrl: API_BASE,
  timeoutMs: 15000,
  isConfiguredExternal: Boolean(rawApiUrl),
} as const;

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
}

// Memory-only bearer token slot for non-cookie environments (never persisted to storage)
let inMemoryAuthToken: string | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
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
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const { timeoutMs = API_CONFIG.timeoutMs, signal: externalSignal, ...fetchInit } = init || {};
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
    res = await fetch(`${API_CONFIG.baseUrl}${path}`, {
      ...fetchInit,
      headers,
      credentials: "include",
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        "The MedStash API request timed out. Please check your connection and try again.",
        408,
        "TIMEOUT"
      );
    }
    if (externalSignal?.aborted || isAbortError(err)) {
      throw err;
    }
    throw new ApiError(
      "Unable to reach the MedStash API server. Please ensure the backend is running.",
      0,
      "NETWORK_ERROR"
    );
  } finally {
    globalThis.clearTimeout(timerId);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("text/html")) {
    throw new ApiError(
      "API returned HTML instead of JSON. Verify backend deployment or VITE_API_URL configuration.",
      502,
      "BAD_GATEWAY"
    );
  }

  if (!res.ok) {
    let detail = defaultStatusMessage(res.status);
    let details: unknown;
    try {
      const errBody = await res.json();
      details = errBody?.detail;
      if (typeof errBody?.detail === "string" && errBody.detail.trim()) {
        detail = errBody.detail;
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

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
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
  }> {
    return apiRequest<{
      status: string;
      service: string;
      version: string;
      demoMode?: boolean;
      demoLoginEnabled?: boolean;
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

  async createMedicine(data: Partial<Medicine>): Promise<Medicine> {
    return apiRequest<Medicine>("/medicines", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  // Pharmacies
  async getPharmacies(
    coords?: { lat: number; lng: number } | null,
    options?: ApiRequestOptions
  ): Promise<Pharmacy[]> {
    const qs = coords ? `?lat=${coords.lat}&lng=${coords.lng}` : "";
    return apiRequest<Pharmacy[]>(`/pharmacies${qs}`, options);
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
    const headers: Record<string, string> = {};
    if (data.idempotencyKey) {
      headers["Idempotency-Key"] = data.idempotencyKey;
    }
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
