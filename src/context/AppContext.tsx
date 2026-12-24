import React, { createContext, useContext, useEffect, useState } from "react";
import {
  AlertPreference,
  Medicine,
  NotificationItem,
  Pharmacy,
  PharmacyStock,
  Reservation,
  SavedMedicineRecord,
  ToastItem,
  UserProfile,
} from "../types/domain";
import { api, ApiError, bumpAuthGeneration, isAbortError } from "../services/api";

export type { Reservation, ToastItem, NotificationItem, UserProfile };

export type LocationSource = "gps" | "manual" | "unset";
export type ConnectionState = "connecting" | "waking" | "online" | "offline";

interface AppContextType {
  theme: "light" | "dark";
  toggleTheme: () => void;
  currentUser: UserProfile | null;
  authLoading: boolean;
  userLocation: { lat: number; lng: number } | null;
  locationName: string;
  locationSource: LocationSource;
  isLocating: boolean;
  detectLiveLocation: (showToast?: boolean) => Promise<boolean>;
  setUserCustomLocation: (coords: { lat: number; lng: number }, name: string) => Promise<void>;
  medicines: Medicine[];
  loadingMedicines: boolean;
  loadingPharmacies: boolean;
  loadingReservations: boolean;
  isRefreshing: boolean;
  medicinesError: string | null;
  pharmaciesError: string | null;
  reservationsError: string | null;
  backendConnected: boolean;
  connectionState: ConnectionState;
  wakeAttempt: number;
  demoMode: boolean;
  demoLoginEnabled: boolean;
  storageBackend: string | null;
  apiError: string | null;
  refreshData: () => Promise<void>;
  addMedicine: (
    data: Partial<Medicine> & {
      returnExisting?: boolean;
      rxcui?: string | null;
      openFdaNdc?: string | null;
      barcode?: string | null;
    }
  ) => Promise<Medicine>;
  verifyCode: (code: string) => Promise<Reservation | null>;
  pharmacies: Pharmacy[];
  reservations: Reservation[];
  savedMedicineIds: string[];
  savedMedicinesList: SavedMedicineRecord[];
  alertPreferences: AlertPreference;
  updateAlertPreferences: (prefs: AlertPreference) => Promise<AlertPreference>;
  toggleMedicineAlert: (medicineId: string, alertEnabled: boolean) => Promise<void>;
  notifications: NotificationItem[];
  unreadNotifsCount: number;
  toasts: ToastItem[];
  reservationModalTarget: { medicine: Medicine; pharmacy: Pharmacy } | null;
  loginWithCredentials: (email: string, password: string) => Promise<UserProfile>;
  loginAsDemo: (role: "patient" | "pharmacy_owner") => Promise<UserProfile>;
  registerAccount: (data: {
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
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  openReservationModal: (medicine: Medicine, pharmacy: Pharmacy) => void;
  closeReservationModal: () => void;
  createReservation: (data: {
    medicine: Medicine;
    pharmacy: Pharmacy;
    quantity: number;
    patientName: string;
    patientPhone?: string;
    timeSlot: string;
    idempotencyKey?: string;
  }) => Promise<Reservation>;
  cancelReservation: (id: string) => Promise<void>;
  completeReservation: (id: string) => Promise<void>;
  updatePharmacyStock: (pharmacyId: string, medicineId: string, updates: { status?: string; quantity?: number; price?: number }) => Promise<void>;
  addMedicineToPharmacy: (
    pharmacyId: string,
    medicineId: string,
    stock: { status: PharmacyStock["status"]; quantity: number; price: number }
  ) => Promise<void>;
  toggleSaveMedicine: (medicineId: string) => boolean;
  isMedicineSaved: (medicineId: string) => boolean;
  markNotificationsAsRead: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  addToast: (title: string, message: string, type?: "success" | "info" | "error") => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const COORDS_STORAGE_KEY = "medstash_user_coords";
const LOCATION_NAME_STORAGE_KEY = "medstash_location_name";
const SAVED_MEDS_STORAGE_KEY = "medstash_saved_medicines";

function readStoredCoords(): { lat: number; lng: number } | null {
  try {
    const raw = localStorage.getItem(COORDS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.lat === "number" && typeof parsed?.lng === "number") {
      return { lat: parsed.lat, lng: parsed.lng };
    }
  } catch {
    // Ignore malformed storage
  }
  return null;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme] = useState<"light" | "dark">("light");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", "light");
    document.documentElement.classList.remove("dark");
    try {
      localStorage.setItem("medstash_theme", "light");
    } catch {
      // Ignore
    }
  }, []);

  const toggleTheme = () => {
    // Clinical Daylight theme is locked to high-contrast light mode.
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("medstash-focus-search"));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [medicinesList, setMedicinesList] = useState<Medicine[]>([]);
  const [loadingMedicines, setLoadingMedicines] = useState<boolean>(true);
  const [loadingPharmacies, setLoadingPharmacies] = useState<boolean>(true);
  const [loadingReservations, setLoadingReservations] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [medicinesError, setMedicinesError] = useState<string | null>(null);
  const [pharmaciesError, setPharmaciesError] = useState<string | null>(null);
  const [reservationsError, setReservationsError] = useState<string | null>(null);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [wakeAttempt, setWakeAttempt] = useState<number>(0);
  const [demoMode, setDemoMode] = useState<boolean>(false);

  const currentUserRef = React.useRef<UserProfile | null>(null);
  const userLocationRef = React.useRef<{ lat: number; lng: number } | null>(null);
  const medicinesReqIdRef = React.useRef(0);
  const pharmaciesReqIdRef = React.useRef(0);
  const authDataReqIdRef = React.useRef(0);
  const medicinesAbortRef = React.useRef<AbortController | null>(null);
  const pharmaciesAbortRef = React.useRef<AbortController | null>(null);
  const authDataAbortRef = React.useRef<AbortController | null>(null);
  const refreshInFlightRef = React.useRef<Promise<void> | null>(null);
  const connectionStateRef = React.useRef<ConnectionState>("connecting");
  const [demoLoginEnabled, setDemoLoginEnabled] = useState<boolean>(false);
  const [storageBackend, setStorageBackend] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const [savedMedicinesList, setSavedMedicinesList] = useState<SavedMedicineRecord[]>([]);
  const [alertPreferences, setAlertPreferences] = useState<AlertPreference>({
    inAppAlertsEnabled: true,
    notifyRestock: true,
    notifyLowStock: false,
    notifyPriceDrop: false,
    verifiedStoresOnly: true,
  });

  const [savedMedicineIds, setSavedMedicineIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(SAVED_MEDS_STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_MEDS_STORAGE_KEY, JSON.stringify(savedMedicineIds));
    } catch {
      // Ignore
    }
  }, [savedMedicineIds]);

  const initialCoords = readStoredCoords();
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(initialCoords);

  React.useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  React.useEffect(() => {
    userLocationRef.current = userLocation;
  }, [userLocation]);

  React.useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);
  const [locationName, setLocationName] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(LOCATION_NAME_STORAGE_KEY);
      if (stored && initialCoords) return stored;
    } catch {
      // Ignore
    }
    return "Location not set";
  });
  const [locationSource, setLocationSource] = useState<LocationSource>(initialCoords ? "manual" : "unset");
  const [isLocating, setIsLocating] = useState<boolean>(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [reservationModalTarget, setReservationModalTarget] = useState<{
    medicine: Medicine;
    pharmacy: Pharmacy;
  } | null>(null);

  const addToast = (title: string, message: string, type: "success" | "info" | "error" = "success") => {
    const id = "toast-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    setToasts((prev) => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const loadAuthenticatedData = async (user: UserProfile | null) => {
    const reqId = ++authDataReqIdRef.current;
    authDataAbortRef.current?.abort();

    if (!user) {
      authDataAbortRef.current = null;
      setReservations([]);
      setNotifications([]);
      setSavedMedicinesList([]);
      setReservationsError(null);
      setLoadingReservations(false);
      return;
    }

    const controller = new AbortController();
    authDataAbortRef.current = controller;
    setLoadingReservations(true);
    setReservationsError(null);

    try {
      const [resResult, notifResult, savedResult, prefResult] = await Promise.allSettled([
        api.getReservations(undefined, { signal: controller.signal }),
        api.getNotifications({ signal: controller.signal }),
        api.getSavedMedicines({ signal: controller.signal }),
        api.getAlertPreferences({ signal: controller.signal }),
      ]);

      if (reqId !== authDataReqIdRef.current) return;

      if (resResult.status === "fulfilled") {
        setReservations(resResult.value);
      } else if (!isAbortError(resResult.reason)) {
        const msg =
          resResult.reason instanceof Error
            ? resResult.reason.message
            : "Failed to load reservations.";
        setReservationsError(msg);
      }

      if (notifResult.status === "fulfilled") {
        setNotifications(notifResult.value);
      } else if (!isAbortError(notifResult.reason)) {
        const msg =
          notifResult.reason instanceof Error
            ? notifResult.reason.message
            : "Failed to load notifications.";
        setApiError((prev) => prev || msg);
      }

      if (savedResult.status === "fulfilled") {
        setSavedMedicinesList(savedResult.value);
        setSavedMedicineIds(savedResult.value.map((item) => item.medicineId));
      }

      if (prefResult.status === "fulfilled") {
        setAlertPreferences(prefResult.value);
      }
    } finally {
      if (reqId === authDataReqIdRef.current) {
        setLoadingReservations(false);
      }
    }
  };

  const fetchMedicinesAuthoritative = async (): Promise<void> => {
    const reqId = ++medicinesReqIdRef.current;
    medicinesAbortRef.current?.abort();
    const controller = new AbortController();
    medicinesAbortRef.current = controller;
    setLoadingMedicines(true);
    setMedicinesError(null);

    try {
      const meds = await api.getMedicines(undefined, { signal: controller.signal });
      if (reqId !== medicinesReqIdRef.current) return;
      setMedicinesList(meds);
    } catch (err) {
      if (isAbortError(err) || reqId !== medicinesReqIdRef.current) return;
      const msg = err instanceof Error ? err.message : "Could not load medicines";
      setMedicinesError(msg);
      setApiError((prev) => prev || msg);
    } finally {
      if (reqId === medicinesReqIdRef.current) {
        setLoadingMedicines(false);
      }
    }
  };

  const fetchPharmaciesAuthoritative = async (
    coords: { lat: number; lng: number } | null
  ): Promise<void> => {
    const reqId = ++pharmaciesReqIdRef.current;
    pharmaciesAbortRef.current?.abort();
    const controller = new AbortController();
    pharmaciesAbortRef.current = controller;
    setLoadingPharmacies(true);
    setPharmaciesError(null);

    try {
      const pharms = await api.getPharmacies(coords, { signal: controller.signal });
      if (reqId !== pharmaciesReqIdRef.current) return;
      setPharmacies(pharms);
    } catch (err) {
      if (isAbortError(err) || reqId !== pharmaciesReqIdRef.current) return;
      const msg = err instanceof Error ? err.message : "Could not load pharmacies";
      setPharmaciesError(msg);
      setApiError((prev) => prev || msg);
    } finally {
      if (reqId === pharmaciesReqIdRef.current) {
        setLoadingPharmacies(false);
      }
    }
  };

  const markBackendOffline = (message: string) => {
    medicinesAbortRef.current?.abort();
    pharmaciesAbortRef.current?.abort();
    authDataAbortRef.current?.abort();
    setBackendConnected(false);
    setConnectionState("offline");
    setDemoMode(false);
    setDemoLoginEnabled(false);
    setApiError(message);
    setMedicinesError(message);
    setPharmaciesError(message);
    setMedicinesList([]);
    setPharmacies([]);
    setReservations([]);
    setNotifications([]);
    setLoadingMedicines(false);
    setLoadingPharmacies(false);
    setLoadingReservations(false);
  };

  const waitWithAbort = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("The operation was aborted.", "AbortError"));
        return;
      }
      const timer = window.setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        window.clearTimeout(timer);
        reject(new DOMException("The operation was aborted.", "AbortError"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  const probeHealthWithWakeUp = async (
    signal?: AbortSignal,
    maxAttempts: number = 4
  ): Promise<Awaited<ReturnType<typeof api.checkHealth>>> => {
    const slowHintTimer = window.setTimeout(() => {
      if (!signal?.aborted && connectionStateRef.current !== "online") {
        setConnectionState("waking");
      }
    }, 3200);

    let lastError: unknown = null;
    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (signal?.aborted) {
          throw new DOMException("The operation was aborted.", "AbortError");
        }
        setWakeAttempt(attempt);
        if (attempt > 1) {
          setConnectionState("waking");
        }
        try {
          // Give the first attempt 25s, subsequent cold-start attempts 35s each.
          const timeoutMs = attempt === 1 ? 25000 : 35000;
          const health = await api.checkHealth({ signal, timeoutMs, retries: 0 });
          if (health.status === "online") {
            return health;
          }
          lastError = new Error("Backend returned an unexpected health status.");
        } catch (err) {
          if (isAbortError(err) && signal?.aborted) {
            throw err;
          }
          lastError = err;
          const isRetryableWakeError =
            err instanceof ApiError
              ? err.isRetryable
              : true;
          if (!isRetryableWakeError || attempt >= maxAttempts) {
            throw err;
          }
        }
        if (attempt < maxAttempts) {
          const backoffMs = Math.min(2000 * attempt, 6000);
          await waitWithAbort(backoffMs, signal);
        }
      }
      throw lastError instanceof Error ? lastError : new Error("Backend API unreachable");
    } finally {
      window.clearTimeout(slowHintTimer);
    }
  };

  const refreshData = async (coordsOverride?: { lat: number; lng: number } | null) => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const run = async () => {
      setIsRefreshing(true);
      setApiError(null);
      if (connectionStateRef.current !== "online") {
        setConnectionState("waking");
      }
      try {
        const health = await probeHealthWithWakeUp(undefined, 3);
        setBackendConnected(true);
        setConnectionState("online");
        setWakeAttempt(0);
        setDemoMode(Boolean(health.demoMode));
        setDemoLoginEnabled(Boolean(health.demoLoginEnabled));
        setStorageBackend(health.storageBackend || null);
        setApiError(null);
      } catch (err) {
        markBackendOffline(err instanceof Error ? err.message : "Backend API unreachable");
        return;
      } finally {
        setIsRefreshing(false);
      }

      const activeCoords =
        coordsOverride !== undefined ? coordsOverride : userLocationRef.current;

      await Promise.allSettled([
        fetchMedicinesAuthoritative(),
        fetchPharmaciesAuthoritative(activeCoords),
        loadAuthenticatedData(currentUserRef.current),
      ]);
    };

    const promise = run().finally(() => {
      refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = promise;
    return promise;
  };

  useEffect(() => {
    let cancelled = false;
    const bootstrapController = new AbortController();

    const bootstrap = async () => {
      setAuthLoading(true);
      setLoadingMedicines(true);
      setLoadingPharmacies(true);
      setMedicinesError(null);
      setPharmaciesError(null);
      setConnectionState("connecting");

      let health: Awaited<ReturnType<typeof api.checkHealth>>;
      try {
        // Probe lightweight /api/health first so a sleeping Render container receives
        // a single wake-up request instead of 4 parallel requests that all time out.
        health = await probeHealthWithWakeUp(bootstrapController.signal, 4);
      } catch (err) {
        if (cancelled || (isAbortError(err) && bootstrapController.signal.aborted)) {
          return;
        }
        setAuthLoading(false);
        markBackendOffline(err instanceof Error ? err.message : "Backend API unreachable");
        return;
      }

      if (cancelled) return;

      setBackendConnected(true);
      setConnectionState("online");
      setWakeAttempt(0);
      setDemoMode(Boolean(health.demoMode));
      setDemoLoginEnabled(Boolean(health.demoLoginEnabled));
      setStorageBackend(health.storageBackend || null);
      setApiError(null);

      const [meRes, medsRes, pharmsRes] = await Promise.allSettled([
        api.getMe({ signal: bootstrapController.signal, retries: 0 }),
        api.getMedicines(undefined, { signal: bootstrapController.signal }),
        api.getPharmacies(initialCoords, { signal: bootstrapController.signal }),
      ]);

      if (cancelled) return;

      const authenticatedUser = meRes.status === "fulfilled" ? meRes.value : null;
      currentUserRef.current = authenticatedUser;
      setCurrentUser(authenticatedUser);
      setAuthLoading(false);

      if (medsRes.status === "fulfilled") {
        setMedicinesList(medsRes.value);
      } else if (!isAbortError(medsRes.reason)) {
        const msg =
          medsRes.reason instanceof Error ? medsRes.reason.message : "Could not load medicines";
        setMedicinesError(msg);
        setApiError((prev) => prev || msg);
      }
      setLoadingMedicines(false);

      if (pharmsRes.status === "fulfilled") {
        setPharmacies(pharmsRes.value);
      } else if (!isAbortError(pharmsRes.reason)) {
        const msg =
          pharmsRes.reason instanceof Error ? pharmsRes.reason.message : "Could not load pharmacies";
        setPharmaciesError(msg);
        setApiError((prev) => prev || msg);
      }
      setLoadingPharmacies(false);

      if (!cancelled && authenticatedUser) {
        await loadAuthenticatedData(authenticatedUser);
      }
    };

    bootstrap();

    const handleSessionExpired = () => {
      // Deduplicate parallel 401 responses so only ONE toast fires per session invalidation.
      if (!currentUserRef.current) return;
      currentUserRef.current = null;
      setCurrentUser(null);
      setReservations([]);
      setNotifications([]);
      setSavedMedicineIds([]);
      setSavedMedicinesList([]);
      setReservationsError(null);
      setLoadingReservations(false);
      addToast(
        "Session Expired",
        "Your session expired or could not be verified across serverless instances. Please sign in again.",
        "error"
      );
    };
    window.addEventListener("medstash-session-expired", handleSessionExpired);

    return () => {
      cancelled = true;
      bootstrapController.abort();
      medicinesAbortRef.current?.abort();
      pharmaciesAbortRef.current?.abort();
      authDataAbortRef.current?.abort();
      window.removeEventListener("medstash-session-expired", handleSessionExpired);
    };
  }, []);

  // Automatically recover when offline (on browser online, tab refocus, and periodic probe)
  useEffect(() => {
    if (connectionState !== "offline") return;

    let cancelled = false;
    let probeInFlight = false;

    const tryAutoRecover = async () => {
      if (cancelled || probeInFlight || refreshInFlightRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;

      probeInFlight = true;
      try {
        const health = await api.checkHealth({ timeoutMs: 20000, retries: 0 });
        if (!cancelled && health.status === "online") {
          await refreshData();
        }
      } catch {
        // Stay offline and let the next scheduled probe retry silently
      } finally {
        probeInFlight = false;
      }
    };

    const intervalId = window.setInterval(tryAutoRecover, 15000);
    const onOnline = () => {
      void tryAutoRecover();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void tryAutoRecover();
      }
    };

    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [connectionState]);

  const reverseGeocode = async (lat: number, lng: number): Promise<string> => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14`
      );
      if (res.ok) {
        const data = await res.json();
        const addr = data.address || {};
        const suburb = addr.suburb || addr.neighbourhood || addr.subdivision || addr.quarter || "";
        const city = addr.city || addr.town || addr.village || addr.county || addr.state_district || "";
        if (suburb && city) return `${suburb}, ${city}`;
        if (city) return `${city}${addr.state ? `, ${addr.state}` : ""}`;
        if (data.display_name) return data.display_name.split(",").slice(0, 2).join(",");
      }
    } catch {
      // Ignore geocoding errors and fall back to coordinates
    }
    return `GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  };

  const applyLocation = async (
    lat: number,
    lng: number,
    name: string,
    source: "gps" | "manual"
  ) => {
    const coords = { lat, lng };
    setUserLocation(coords);
    setLocationName(name);
    setLocationSource(source);
    try {
      localStorage.setItem(COORDS_STORAGE_KEY, JSON.stringify(coords));
      localStorage.setItem(LOCATION_NAME_STORAGE_KEY, name);
    } catch {
      // Ignore
    }

    await fetchPharmaciesAuthoritative(coords);
  };

  const detectLiveLocation = async (showToast = true): Promise<boolean> => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      if (showToast) {
        addToast("GPS Unavailable", "Browser geolocation is not available. Search your city manually.", "info");
      }
      return false;
    }

    setIsLocating(true);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 9000,
          maximumAge: 60000,
        });
      });

      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const name = await reverseGeocode(lat, lng);
      await applyLocation(lat, lng, name, "gps");
      if (showToast) {
        addToast("Location Updated", `Detected GPS location: ${name}`, "success");
      }
      return true;
    } catch {
      if (showToast) {
        addToast(
          "Location Permission Required",
          "GPS access was denied or timed out. Choose your neighborhood on the Pharmacy Map.",
          "info"
        );
      }
      return false;
    } finally {
      setIsLocating(false);
    }
  };

  const setUserCustomLocation = async (coords: { lat: number; lng: number }, name: string) => {
    await applyLocation(coords.lat, coords.lng, name, "manual");
  };

  const loginWithCredentials = async (email: string, password: string): Promise<UserProfile> => {
    authDataAbortRef.current?.abort();
    bumpAuthGeneration();
    const auth = await api.login(email, password);
    bumpAuthGeneration();
    currentUserRef.current = auth.user;
    setCurrentUser(auth.user);
    await loadAuthenticatedData(auth.user);
    if (!currentUserRef.current || currentUserRef.current.id !== auth.user.id) {
      throw new ApiError(
        "Your session could not be verified right after sign-in. On Vercel without a persistent PostgreSQL DATABASE_URL, try the 1-click Demo sign-in below.",
        401,
        "UNAUTHORIZED"
      );
    }
    addToast(
      auth.user.role === "pharmacy_owner" ? "Chemist Portal Active" : "Signed In",
      `Welcome back, ${auth.user.name}.`,
      "success"
    );
    return auth.user;
  };

  const loginAsDemo = async (role: "patient" | "pharmacy_owner"): Promise<UserProfile> => {
    authDataAbortRef.current?.abort();
    bumpAuthGeneration();
    const auth = await api.demoLogin(role);
    bumpAuthGeneration();
    currentUserRef.current = auth.user;
    setCurrentUser(auth.user);
    await loadAuthenticatedData(auth.user);
    if (!currentUserRef.current || currentUserRef.current.id !== auth.user.id) {
      throw new ApiError(
        "Demo session could not be verified. Please refresh and try again.",
        401,
        "UNAUTHORIZED"
      );
    }
    addToast(
      "Demo Session Active",
      `Signed in with academic demo ${role === "pharmacy_owner" ? "pharmacy owner" : "patient"} account.`,
      "info"
    );
    return auth.user;
  };

  const registerAccount = async (data: {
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
  }): Promise<UserProfile> => {
    authDataAbortRef.current?.abort();
    bumpAuthGeneration();
    const auth = await api.register(data);
    bumpAuthGeneration();
    currentUserRef.current = auth.user;
    setCurrentUser(auth.user);
    if (auth.user.role === "pharmacy_owner") {
      await fetchPharmaciesAuthoritative(userLocationRef.current);
    }
    await loadAuthenticatedData(auth.user);
    if (!currentUserRef.current || currentUserRef.current.id !== auth.user.id) {
      throw new ApiError(
        "Account created, but this deployment uses temporary serverless storage (SQLite /tmp) so new accounts don't persist across requests. Use the 1-click Demo sign-in below, or connect a PostgreSQL DATABASE_URL.",
        401,
        "UNAUTHORIZED"
      );
    }
    addToast("Account Created", `Signed in as ${auth.user.name}.`, "success");
    return auth.user;
  };

  const logout = async () => {
    authDataAbortRef.current?.abort();
    bumpAuthGeneration();
    try {
      await api.logout();
    } catch {
      // Clear local session state even if network request fails
    }
    bumpAuthGeneration();
    currentUserRef.current = null;
    setCurrentUser(null);
    setReservations([]);
    setNotifications([]);
    setSavedMedicineIds([]);
    setSavedMedicinesList([]);
    setReservationsError(null);
    setLoadingReservations(false);
    addToast("Signed Out", "Your session has ended.", "info");
  };

  const openReservationModal = (medicine: Medicine, pharmacy: Pharmacy) => {
    setReservationModalTarget({ medicine, pharmacy });
  };

  const closeReservationModal = () => {
    setReservationModalTarget(null);
  };

  const syncPharmacyFromBackend = async (pharmacyId: string) => {
    const activeCoords = userLocationRef.current;
    try {
      const freshPharmacy = await api.getPharmacyById(pharmacyId, activeCoords);
      setPharmacies((prev) => {
        const exists = prev.some((p) => p.id === pharmacyId);
        return exists
          ? prev.map((p) => (p.id === pharmacyId ? freshPharmacy : p))
          : [...prev, freshPharmacy];
      });
      setPharmaciesError(null);
    } catch (err) {
      if (isAbortError(err)) return;
      try {
        await fetchPharmaciesAuthoritative(activeCoords);
      } catch (fallbackErr) {
        const msg =
          fallbackErr instanceof Error
            ? fallbackErr.message
            : "Could not refresh pharmacy inventory from server.";
        setPharmaciesError(msg);
        addToast("Sync Warning", msg, "error");
      }
    }
  };

  const createReservation = async ({
    medicine,
    pharmacy,
    quantity,
    patientName,
    patientPhone,
    timeSlot,
    idempotencyKey,
  }: {
    medicine: Medicine;
    pharmacy: Pharmacy;
    quantity: number;
    patientName: string;
    patientPhone?: string;
    timeSlot: string;
    idempotencyKey?: string;
  }): Promise<Reservation> => {
    if (!currentUser) {
      const err = new ApiError("Please sign in to reserve medicines.", 401);
      addToast("Authentication Required", err.message, "error");
      throw err;
    }

    try {
      const created = await api.createReservation({
        medicineId: medicine.id,
        pharmacyId: pharmacy.id,
        quantity,
        patientName: patientName || currentUser.name,
        patientPhone: patientPhone || "",
        timeSlot,
        idempotencyKey,
      });

      setReservations((prev) => {
        const exists = prev.some((r) => r.id === created.id);
        return exists ? prev.map((r) => (r.id === created.id ? created : r)) : [created, ...prev];
      });
      setReservationsError(null);
      await syncPharmacyFromBackend(pharmacy.id);

      try {
        const notifs = await api.getNotifications();
        setNotifications(notifs);
      } catch (notifErr) {
        if (!isAbortError(notifErr)) {
          addToast(
            "Notifications Delayed",
            "Reservation saved, but notifications could not be refreshed.",
            "info"
          );
        }
      }

      addToast(
        `Medicine Reserved (${created.code})`,
        `${created.quantity}x ${created.medicineName} held at ${created.pharmacyName}.`,
        "success"
      );
      return created;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await syncPharmacyFromBackend(pharmacy.id);
      }
      const msg = err instanceof Error ? err.message : "Could not complete reservation";
      addToast("Reservation Failed", msg, "error");
      throw err;
    }
  };

  const cancelReservation = async (id: string): Promise<void> => {
    try {
      const updated = await api.updateReservationStatus(id, "Cancelled");
      setReservations((prev) => prev.map((r) => (r.id === id ? updated : r)));
      await syncPharmacyFromBackend(updated.pharmacyId);
      addToast("Reservation Cancelled", "The hold has been cancelled and stock restored.", "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not cancel reservation";
      addToast("Cancel Failed", msg, "error");
      throw err;
    }
  };

  const completeReservation = async (id: string): Promise<void> => {
    try {
      const updated = await api.updateReservationStatus(id, "Picked Up");
      setReservations((prev) => prev.map((r) => (r.id === id ? updated : r)));
      await syncPharmacyFromBackend(updated.pharmacyId);
      addToast(
        "Medication Dispensed",
        `Pass ${updated.code} verified. ${updated.quantity}x ${updated.medicineName} handed to ${updated.patientName}. (Units were already deducted from stock when held.)`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not mark reservation as dispensed";
      addToast("Dispense Failed", msg, "error");
      throw err;
    }
  };

  const updatePharmacyStock = async (
    pharmacyId: string,
    medicineId: string,
    updates: { status?: string; quantity?: number; price?: number }
  ): Promise<void> => {
    try {
      const savedStock = await api.updateStock(pharmacyId, medicineId, updates);
      setPharmacies((prev) =>
        prev.map((p) =>
          p.id === pharmacyId
            ? { ...p, inventory: { ...p.inventory, [medicineId]: savedStock } }
            : p
        )
      );
      setPharmaciesError(null);
      const med = medicinesList.find((m) => m.id === medicineId);
      addToast(
        "Stock Updated",
        `${med?.name || "Medicine"} updated (${savedStock.status}, ${savedStock.quantity} units).`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update stock";
      addToast("Stock Update Failed", msg, "error");
      throw err;
    }
  };

  const addMedicineToPharmacy = async (
    pharmacyId: string,
    medicineId: string,
    stock: { status: PharmacyStock["status"]; quantity: number; price: number }
  ): Promise<void> => {
    try {
      const savedStock = await api.updateStock(pharmacyId, medicineId, {
        status: stock.status,
        quantity: stock.quantity,
        price: stock.price,
      });
      setPharmacies((prev) =>
        prev.map((p) =>
          p.id === pharmacyId
            ? { ...p, inventory: { ...p.inventory, [medicineId]: savedStock } }
            : p
        )
      );
      setPharmaciesError(null);
      const med = medicinesList.find((m) => m.id === medicineId);
      addToast("Medicine Added to Store", `${med?.name || "Medicine"} added to store inventory.`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add medicine to store";
      addToast("Add Stock Failed", msg, "error");
      throw err;
    }
  };

  const toggleSaveMedicine = (medicineId: string): boolean => {
    const exists = savedMedicineIds.includes(medicineId);
    if (exists) {
      setSavedMedicineIds((prev) => prev.filter((id) => id !== medicineId));
      setSavedMedicinesList((prev) => prev.filter((item) => item.medicineId !== medicineId));
      if (currentUserRef.current) {
        api.removeSavedMedicine(medicineId).catch((err) => {
          setSavedMedicineIds((prev) => (prev.includes(medicineId) ? prev : [...prev, medicineId]));
          addToast("Sync Failed", err instanceof Error ? err.message : "Could not remove saved medicine.", "error");
        });
      }
      addToast("Removed from Saved", "Medicine removed from your saved alerts list.", "info");
      return false;
    } else {
      setSavedMedicineIds((prev) => [...prev, medicineId]);
      if (currentUserRef.current) {
        api
          .saveMedicine(medicineId, true)
          .then((saved) => {
            setSavedMedicinesList((prev) => {
              const other = prev.filter((x) => x.medicineId !== medicineId);
              return [saved, ...other];
            });
          })
          .catch((err) => {
            setSavedMedicineIds((prev) => prev.filter((id) => id !== medicineId));
            addToast("Save Failed", err instanceof Error ? err.message : "Could not save medicine.", "error");
          });
      }
      addToast("Saved for Alerts", "You will receive availability alerts when participating pharmacies restock.", "success");
      return true;
    }
  };

  const toggleMedicineAlert = async (medicineId: string, alertEnabled: boolean): Promise<void> => {
    if (!currentUserRef.current) return;
    try {
      const updated = await api.saveMedicine(medicineId, alertEnabled);
      setSavedMedicinesList((prev) => {
        const exists = prev.some((x) => x.medicineId === medicineId);
        return exists
          ? prev.map((x) => (x.medicineId === medicineId ? updated : x))
          : [updated, ...prev];
      });
      addToast(
        alertEnabled ? "Alerts Enabled" : "Alerts Paused",
        alertEnabled ? "Availability alerts enabled for this medicine." : "Alerts paused for this medicine.",
        "info"
      );
    } catch (err) {
      addToast("Update Failed", err instanceof Error ? err.message : "Could not update alert toggle.", "error");
      throw err;
    }
  };

  const updateAlertPreferences = async (prefs: AlertPreference): Promise<AlertPreference> => {
    try {
      const saved = await api.updateAlertPreferences(prefs);
      setAlertPreferences(saved);
      addToast("Preferences Saved", "Availability alert preferences updated.", "success");
      return saved;
    } catch (err) {
      addToast("Save Failed", err instanceof Error ? err.message : "Could not save alert preferences.", "error");
      throw err;
    }
  };

  const isMedicineSaved = (medicineId: string) => savedMedicineIds.includes(medicineId);

  const addMedicine = async (
    data: Partial<Medicine> & {
      returnExisting?: boolean;
      rxcui?: string | null;
      openFdaNdc?: string | null;
      barcode?: string | null;
    }
  ): Promise<Medicine> => {
    try {
      const created = await api.createMedicine(data);
      setMedicinesList((prev) =>
        prev.some((m) => m.id === created.id)
          ? prev.map((m) => (m.id === created.id ? created : m))
          : [created, ...prev]
      );
      addToast("Medicine Added", `${created.name} added to catalog.`, "success");
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create medicine";
      addToast("Create Medicine Failed", msg, "error");
      throw err;
    }
  };

  const verifyCode = async (code: string): Promise<Reservation | null> => {
    try {
      return await api.verifyReservationCode(code);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      addToast(
        "Verification Error",
        err instanceof Error ? err.message : "Could not verify reservation code",
        "error"
      );
      return null;
    }
  };

  const markNotificationsAsRead = async (): Promise<void> => {
    try {
      await api.markNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      addToast(
        "Update Failed",
        err instanceof Error ? err.message : "Could not mark notifications read",
        "error"
      );
    }
  };

  const markNotificationRead = async (notificationId: string): Promise<void> => {
    try {
      await api.markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
      );
    } catch (err) {
      addToast(
        "Update Failed",
        err instanceof Error ? err.message : "Could not mark notification read",
        "error"
      );
    }
  };

  const unreadNotifsCount = notifications.filter((n) => !n.read).length;

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        currentUser,
        authLoading,
        userLocation,
        locationName,
        locationSource,
        isLocating,
        detectLiveLocation,
        setUserCustomLocation,
        medicines: medicinesList,
        loadingMedicines,
        loadingPharmacies,
        loadingReservations,
        isRefreshing,
        medicinesError,
        pharmaciesError,
        reservationsError,
        backendConnected,
        connectionState,
        wakeAttempt,
        demoMode,
        demoLoginEnabled,
        storageBackend,
        apiError,
        refreshData,
        addMedicine,
        verifyCode,
        pharmacies,
        reservations,
        savedMedicineIds,
        savedMedicinesList,
        alertPreferences,
        updateAlertPreferences,
        toggleMedicineAlert,
        notifications,
        unreadNotifsCount,
        toasts,
        reservationModalTarget,
        loginWithCredentials,
        loginAsDemo,
        registerAccount,
        logout,
        openReservationModal,
        closeReservationModal,
        createReservation,
        cancelReservation,
        completeReservation,
        updatePharmacyStock,
        addMedicineToPharmacy,
        toggleSaveMedicine,
        isMedicineSaved,
        markNotificationsAsRead,
        markNotificationRead,
        addToast,
        removeToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used within AppProvider");
  return context;
};
