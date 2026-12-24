import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Store,
  Pill,
  ShoppingBag,
  Clock,
  CheckCircle2,
  Search,
  Plus,
  Phone,
  QrCode,
  TrendingUp,
  User,
  PackageCheck,
  BadgeAlert,
  ExternalLink,
  Camera,
  AlertTriangle,
  XCircle,
  History,
  RefreshCw,
  X,
  Loader2,
  Minus,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { API_CONFIG, api, isAbortError } from "../services/api";
import {
  CatalogAutocompleteItem,
  InventoryAuditLogEntry,
  QrVerificationResult,
  Reservation,
} from "../types/domain";
import {
  Badge,
  FreshnessBadge,
  ReservationStatusBadge,
  RxBadge,
  StockStatusBadge,
  VerificationBadge,
} from "../components/ui/Badge";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../components/ui/StateViews";
import { getHoldTimeInfo } from "../utils/holdTime";

const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.72 };
const DETENT_SPRING = { type: "spring" as const, stiffness: 560, damping: 28, mass: 0.5 };
const DRAWER_SPRING = { type: "spring" as const, stiffness: 360, damping: 34, mass: 0.85 };

function getHoldUrgency(res: Reservation): {
  fraction: number;
  tone: "emerald" | "amber" | "coral";
  label: string;
} {
  const info = getHoldTimeInfo(res);
  const tone: "emerald" | "amber" | "coral" =
    info.tone === "coral" || info.isExpired
      ? "coral"
      : info.tone === "amber"
      ? "amber"
      : "emerald";
  return { fraction: info.fraction, tone, label: info.compactLabel };
}

const CompactHoldRing: React.FC<{ reservation: Reservation }> = ({ reservation }) => {
  const urgency = getHoldUrgency(reservation);
  const size = 38;
  const stroke = 3.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - urgency.fraction);
  const color =
    urgency.tone === "coral" ? "#E14D43" : urgency.tone === "amber" ? "#D97706" : "#059669";
  const track =
    urgency.tone === "coral"
      ? "rgba(225,77,67,0.18)"
      : urgency.tone === "amber"
      ? "rgba(217,119,6,0.2)"
      : "rgba(5,150,105,0.16)";

  return (
    <div className="inline-flex items-center gap-2 shrink-0">
      <div className="relative w-[38px] h-[38px] flex items-center justify-center">
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 400ms ease, stroke 300ms ease" }}
          />
        </svg>
        <Clock size={12} aria-hidden="true" style={{ color }} className="absolute" />
      </div>
      <span
        className={`text-[11px] font-bold tabular-nums whitespace-nowrap ${
          urgency.tone === "coral"
            ? "text-alert-coral-ink"
            : urgency.tone === "amber"
            ? "text-alert-amber-ink"
            : "text-emeraldTrust-700"
        }`}
      >
        {urgency.label}
      </span>
    </div>
  );
};

interface TactileStepperProps {
  value: number;
  label: string;
  onDecrement: () => void;
  onIncrement: () => void;
  fullWidth?: boolean;
}

const TactileStepper: React.FC<TactileStepperProps> = ({
  value,
  label,
  onDecrement,
  onIncrement,
  fullWidth = false,
}) => {
  const prefersReducedMotion = useReducedMotion();
  return (
    <div
      className={`inline-flex items-center rounded-xl border border-slate-300/90 bg-white shadow-contact-sm overflow-hidden ${
        fullWidth ? "w-full" : ""
      }`}
    >
      <motion.button
        type="button"
        whileTap={prefersReducedMotion ? undefined : { scale: 0.88 }}
        transition={DETENT_SPRING}
        aria-label={`Decrease quantity of ${label}`}
        onClick={onDecrement}
        className="px-2.5 py-2 min-h-[34px] text-ink-secondary hover:text-navy-900 hover:bg-surface-subtle transition-colors inline-flex items-center justify-center"
      >
        <Minus size={13} aria-hidden="true" />
      </motion.button>
      <span
        className={`${
          fullWidth ? "flex-1" : "w-10"
        } text-center font-extrabold text-navy-900 text-xs tabular-nums select-none`}
      >
        {value}
      </span>
      <motion.button
        type="button"
        whileTap={prefersReducedMotion ? undefined : { scale: 0.88 }}
        transition={DETENT_SPRING}
        aria-label={`Increase quantity of ${label}`}
        onClick={onIncrement}
        className="px-2.5 py-2 min-h-[34px] text-ink-secondary hover:text-navy-900 hover:bg-surface-subtle transition-colors inline-flex items-center justify-center"
      >
        <Plus size={13} aria-hidden="true" />
      </motion.button>
    </div>
  );
};

interface StockToggleSwitchProps {
  checked: boolean;
  label: string;
  onToggle: () => void;
}

const StockToggleSwitch: React.FC<StockToggleSwitchProps> = ({ checked, label, onToggle }) => {
  const prefersReducedMotion = useReducedMotion();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`Toggle availability for ${label}`}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
        checked
          ? "bg-emeraldTrust-600 border-emeraldTrust-700"
          : "bg-slate-200 border-slate-300"
      }`}
    >
      <motion.span
        layout
        transition={prefersReducedMotion ? { duration: 0 } : DETENT_SPRING}
        aria-hidden="true"
        className={`pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-contact-sm ${
          checked ? "ml-auto" : "mr-auto"
        }`}
      />
    </button>
  );
};

export const PharmacyOwnerDashboard: React.FC = () => {
  const {
    currentUser,
    medicines,
    pharmacies,
    loadingPharmacies,
    pharmaciesError,
    reservations,
    refreshData,
    updatePharmacyStock,
    addMedicineToPharmacy,
    addMedicine,
    completeReservation,
    cancelReservation,
    createReservation,
    addToast,
  } = useApp();

  const assignedPharmacyId = currentUser?.pharmacyId || "";
  const pharmacy = pharmacies.find((p) => p.id === assignedPharmacyId) || null;

  const [activeTab, setActiveTab] = useState<"inventory" | "patients" | "walkin" | "audit">("inventory");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "Available" | "Low stock" | "Out of stock"
  >("all");
  const [auditLogs, setAuditLogs] = useState<InventoryAuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditMedicineFilter, setAuditMedicineFilter] = useState<string>("");
  const [auditSourceFilter, setAuditSourceFilter] = useState<string>("");

  const [verifyCodeInput, setVerifyCodeInput] = useState<string>("");
  const [qrVerifyResult, setQrVerifyResult] = useState<QrVerificationResult | null>(null);
  const [qrVerifyError, setQrVerifyError] = useState<string | null>(null);
  const [qrVerifying, setQrVerifying] = useState<boolean>(false);
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<"directory" | "new">("directory");
  const [selectedMedToAdd, setSelectedMedToAdd] = useState<string>("");
  const [customMedName, setCustomMedName] = useState<string>("");
  const [customMedGeneric, setCustomMedGeneric] = useState<string>("");
  const [customMedStrength, setCustomMedStrength] = useState<string>("500 mg");
  const [customMedCategory, setCustomMedCategory] = useState<
    "Pain relief" | "Antibiotic" | "Allergy" | "Cold & flu" | "Digestive"
  >("Pain relief");
  const [customMedRx, setCustomMedRx] = useState<boolean>(false);
  const [customMedForm, setCustomMedForm] = useState<string>("tablet");
  const [customMedPackSize, setCustomMedPackSize] = useState<string>("");
  const [customMedManufacturer, setCustomMedManufacturer] = useState<string>("");
  const [catalogQuery, setCatalogQuery] = useState<string>("");
  const [catalogSuggestions, setCatalogSuggestions] = useState<CatalogAutocompleteItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);
  const [catalogDropdownOpen, setCatalogDropdownOpen] = useState<boolean>(false);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<CatalogAutocompleteItem | null>(null);
  const [addQuantity, setAddQuantity] = useState<number>(25);
  const [addPrice, setAddPrice] = useState<number>(40);
  const [addStatus, setAddStatus] = useState<"Available" | "Low stock">("Available");

  const [walkinName, setWalkinName] = useState<string>("");
  const [walkinPhone, setWalkinPhone] = useState<string>("");
  const [walkinMedId, setWalkinMedId] = useState<string>(medicines[0]?.id || "");
  const [walkinQty, setWalkinQty] = useState<number>(1);
  const [walkinSubmitting, setWalkinSubmitting] = useState<boolean>(false);
  const [busyReservationId, setBusyReservationId] = useState<string | null>(null);
  const [recentlyDispensedId, setRecentlyDispensedId] = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [queueSyncMode, setQueueSyncMode] = useState<"idle" | "sse" | "polling">("idle");
  const holdsEtagRef = useRef<string | null>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);

  // Realtime SSE queue & inventory subscription across the entire Store Portal
  // (with automatic ETag polling fallback on Patients / Inventory tabs and tab-focus refresh).
  useEffect(() => {
    if (!pharmacy?.id) {
      setQueueSyncMode("idle");
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;

    const shouldPoll = activeTab === "patients" || activeTab === "inventory";

    const startPolling = () => {
      if (cancelled || pollTimer !== null || !shouldPoll) return;
      setQueueSyncMode("polling");
      const tick = async () => {
        if (cancelled) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        try {
          if (activeTab === "patients") {
            const res = await api.pollPharmacyHolds("PENDING", holdsEtagRef.current);
            if (cancelled) return;
            if (res.etag) holdsEtagRef.current = res.etag;
            if (!res.notModified) {
              await refreshData();
            }
          } else {
            await refreshData();
          }
        } catch {
          // Silent transient polling retry
        }
      };
      void tick();
      pollTimer = window.setInterval(tick, 12000);
    };

    const connectSse = async () => {
      if (typeof window === "undefined" || typeof EventSource === "undefined") {
        startPolling();
        return;
      }
      try {
        const { ticket } = await api.issueHoldsStreamTicket();
        if (cancelled) return;
        es = new EventSource(
          `${API_CONFIG.baseUrl}/pharmacy/holds/stream?ticket=${encodeURIComponent(ticket)}`
        );
        es.addEventListener("connected", () => {
          if (!cancelled) setQueueSyncMode("sse");
        });
        const onRealtimeEvent = () => {
          if (!cancelled) void refreshData();
        };
        es.addEventListener("hold_created", onRealtimeEvent);
        es.addEventListener("hold_handed_over", onRealtimeEvent);
        es.addEventListener("hold_cancelled", onRealtimeEvent);
        es.addEventListener("hold_expired", onRealtimeEvent);
        es.addEventListener("stock_updated", onRealtimeEvent);
        es.onerror = () => {
          es?.close();
          es = null;
          startPolling();
        };
      } catch {
        startPolling();
      }
    };

    const onVisibilityChange = () => {
      if (!cancelled && document.visibilityState === "visible") {
        void refreshData();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    void connectSse();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (es) es.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [activeTab, pharmacy?.id]);
  const drawerCloseBtnRef = useRef<HTMLButtonElement>(null);
  const recentlyDispensedTimerRef = useRef<number | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    return () => {
      if (recentlyDispensedTimerRef.current !== null) {
        window.clearTimeout(recentlyDispensedTimerRef.current);
        recentlyDispensedTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      drawerCloseBtnRef.current?.focus({ preventScroll: true });
    }, 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsAddModalOpen(false);
        addBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isAddModalOpen]);

  const commitPriceDraft = (medicineId: string, currentPrice: number | null | undefined) => {
    if (!pharmacy) return;
    const raw = priceDrafts[medicineId];
    if (raw === undefined) return;
    const parsed = parseFloat(raw);
    setPriceDrafts((prev) => {
      const next = { ...prev };
      delete next[medicineId];
      return next;
    });
    if (Number.isNaN(parsed)) return;
    const nextPrice = Math.max(1, Math.round(parsed * 100) / 100);
    if (currentPrice != null && Math.abs(nextPrice - currentPrice) < 0.001) return;
    updatePharmacyStock(pharmacy.id, medicineId, { price: nextPrice }).catch(() => {});
  };

  const addModalTitleId = useId();
  const verifyInputId = useId();

  const storeInventoryList = useMemo(() => {
    if (!pharmacy) return [];
    return Object.entries(pharmacy.inventory || {})
      .map(([medId, stock]) => ({
        medicineId: medId,
        medicine: medicines.find((m) => m.id === medId),
        stock,
      }))
      .filter((item) => {
        if (!item.medicine) return false;
        const matchesQuery =
          !searchQuery ||
          item.medicine.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.medicine.generic.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.medicine.category.toLowerCase().includes(searchQuery.toLowerCase());
        const matchesStatus = statusFilter === "all" || item.stock.status === statusFilter;
        return matchesQuery && matchesStatus;
      });
  }, [pharmacy, medicines, searchQuery, statusFilter]);

  const stopCameraScanner = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScannerOpen(false);
  };

  // Must stay ABOVE all early returns (Rules of Hooks — fixes blank screen crash #310).
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const fetchAuditLogs = (signal?: AbortSignal) => {
    if (!pharmacy) return Promise.resolve();
    setLoadingAudit(true);
    setAuditError(null);
    return api
      .getPharmacyAuditHistory(
        pharmacy.id,
        {
          medicineId: auditMedicineFilter || undefined,
          updateSource: auditSourceFilter || undefined,
          limit: 100,
        },
        { signal }
      )
      .then((logs) => {
        setAuditLogs(logs);
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        setAuditError(err instanceof Error ? err.message : "Could not load audit history.");
      })
      .finally(() => {
        if (!signal?.aborted) {
          setLoadingAudit(false);
        }
      });
  };

  // Must stay ABOVE all early returns (Rules of Hooks — fixes blank screen crash #310).
  useEffect(() => {
    if (activeTab !== "audit" || !pharmacy) return;
    const controller = new AbortController();
    fetchAuditLogs(controller.signal);
    return () => controller.abort();
  }, [activeTab, pharmacy?.id, auditMedicineFilter, auditSourceFilter]);

  // Must stay ABOVE all early returns (Rules of Hooks).
  // Debounced (260ms) Master Medicine Catalog autocomplete with AbortController.
  useEffect(() => {
    if (!isAddModalOpen || modalMode !== "directory") {
      return;
    }
    const q = catalogQuery.trim();
    if (!q) {
      setCatalogSuggestions([]);
      setCatalogLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      try {
        const res = await api.autocompleteMedicines(q, 10, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setCatalogSuggestions(res.items);
          setCatalogDropdownOpen(true);
        }
      } catch (err) {
        if (!isAbortError(err) && !controller.signal.aborted) {
          setCatalogSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setCatalogLoading(false);
        }
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [catalogQuery, isAddModalOpen, modalMode]);

  if (pharmaciesError && !pharmacy) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-12">
        <ErrorState
          title="Unable to Load Assigned Store"
          message={pharmaciesError}
          onRetry={() => refreshData()}
        />
      </main>
    );
  }

  if (!pharmacy) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-14">
        <EmptyState
          icon={<Store size={26} aria-hidden="true" />}
          title="Pharmacy Store Record Unavailable"
          description={
            loadingPharmacies
              ? "Synchronizing your assigned pharmacy store from the backend..."
              : "Your owner account is not linked to an active pharmacy record."
          }
        />
      </main>
    );
  }

  const storeReservations = reservations.filter((r) => r.pharmacyId === pharmacy.id);
  const pendingReservations = storeReservations.filter(
    (r) => r.status === "Confirmed" || r.status === "Ready for pickup"
  );
  const completedReservations = storeReservations.filter((r) => r.status === "Picked Up");

  const totalItemsCount = Object.keys(pharmacy.inventory || {}).length;
  const lowStockCount = Object.values(pharmacy.inventory || {}).filter(
    (s) => s.status === "Low stock" || (s.quantity !== null && s.quantity <= 5)
  ).length;
  const pendingValue = pendingReservations.reduce((sum, r) => sum + (Number(r.totalPrice) || 0), 0);

  const runQrVerify = async (rawValue: string, completePickup = false) => {
    const clean = rawValue.trim();
    if (!clean) return;
    setQrVerifying(true);
    setQrVerifyError(null);
    try {
      const result = await api.verifyReservationQr(clean, completePickup);
      setQrVerifyResult(result);
      if (completePickup) {
        await refreshData();
        addToast("Pickup Verified & Dispensed", result.message, "success");
      } else if (result.alreadyVerified) {
        addToast("Duplicate Pickup Blocked", result.message, "error");
      } else if (!result.valid) {
        addToast("Invalid or Cancelled Pass", result.message, "error");
      } else {
        addToast("QR Pass Validated", result.message, "success");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not verify reservation QR";
      setQrVerifyError(msg);
      if (completePickup) {
        await refreshData();
      }
      addToast("Verification Error", msg, "error");
    } finally {
      setQrVerifying(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    await runQrVerify(verifyCodeInput, false);
  };

  const handleStartQrCamera = async () => {
    if (scannerOpen) {
      stopCameraScanner();
      return;
    }
    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector as
      | (new (opts: { formats: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
        })
      | undefined;

    if (!navigator.mediaDevices?.getUserMedia || !BarcodeDetectorCtor) {
      addToast(
        "Camera Scanner Unsupported",
        "Your browser does not support native QR camera scanning. Paste or type the reservation code instead.",
        "info"
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setScannerOpen(true);

      const detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
      const scanFrame = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          if (videoRef.current.readyState >= 2) {
            const detected = await detector.detect(videoRef.current);
            const raw = detected[0]?.rawValue;
            if (raw) {
              setVerifyCodeInput(raw);
              stopCameraScanner();
              await runQrVerify(raw, false);
              return;
            }
          }
        } catch {
          // Continue scanning frames cleanly
        }
        if (streamRef.current) {
          requestAnimationFrame(scanFrame);
        }
      };

      setTimeout(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
          requestAnimationFrame(scanFrame);
        }
      }, 60);
    } catch {
      stopCameraScanner();
      addToast(
        "Camera Permission Denied",
        "Allow camera access or enter the reservation pass code manually.",
        "error"
      );
    }
  };

  const applyCatalogSuggestion = (item: CatalogAutocompleteItem) => {
    setSelectedCatalogItem(item);
    setCatalogQuery(item.brandName || item.name);
    setCustomMedName(item.brandName || item.name);
    setCustomMedGeneric(item.genericSalt || item.generic);
    setCustomMedStrength(item.strength || "Standard");
    setCustomMedForm(item.dosageForm || "tablet");
    setCustomMedPackSize(item.packSize || "");
    setCustomMedManufacturer(item.manufacturer || "");
    setCustomMedRx(Boolean(item.rxRequired ?? item.prescriptionRequired));
    const suggestedMrp = item.mrpINR ?? item.basePrice;
    if (suggestedMrp && suggestedMrp > 0) {
      setAddPrice(suggestedMrp);
    }
    // External (rxnorm/openfda/alias) items may not exist yet as local catalog PKs
    if (!item.id.startsWith("rxnorm-") && !item.id.startsWith("openfda-") && !item.id.startsWith("alias-")) {
      setSelectedMedToAdd(item.id);
    } else {
      setSelectedMedToAdd("");
    }
    setCatalogDropdownOpen(false);
  };

  const handleAddMedicineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (modalMode === "directory") {
        let targetMedId = selectedMedToAdd;
        if (!targetMedId && selectedCatalogItem) {
          const created = await addMedicine({
            name: selectedCatalogItem.brandName || selectedCatalogItem.name,
            brandName: selectedCatalogItem.brandName || selectedCatalogItem.name,
            generic: selectedCatalogItem.genericSalt || selectedCatalogItem.generic,
            genericSalt: selectedCatalogItem.genericSalt || selectedCatalogItem.generic,
            strength: selectedCatalogItem.strength || "Standard",
            category: selectedCatalogItem.category || "Other",
            form: selectedCatalogItem.form || "Tablet",
            dosageForm: selectedCatalogItem.dosageForm || "tablet",
            packSize: selectedCatalogItem.packSize || undefined,
            manufacturer: selectedCatalogItem.manufacturer || undefined,
            basePrice: addPrice,
            mrpINR: selectedCatalogItem.mrpINR ?? addPrice,
            prescriptionRequired: Boolean(selectedCatalogItem.rxRequired),
            rxRequired: Boolean(selectedCatalogItem.rxRequired),
            rxcui: selectedCatalogItem.rxcui || undefined,
            openFdaNdc: selectedCatalogItem.openFdaNdc || undefined,
            returnExisting: true,
          });
          targetMedId = created.id;
        }
        if (!targetMedId) return;
        await addMedicineToPharmacy(pharmacy.id, targetMedId, {
          price: addPrice,
          quantity: addQuantity,
          status: addStatus,
        });
        setIsAddModalOpen(false);
        setSelectedMedToAdd("");
        setSelectedCatalogItem(null);
        setCatalogQuery("");
        setCatalogSuggestions([]);
      } else {
        if (!customMedName.trim() || !customMedGeneric.trim()) return;
        const created = await addMedicine({
          name: customMedName.trim(),
          brandName: customMedName.trim(),
          generic: customMedGeneric.trim(),
          genericSalt: customMedGeneric.trim(),
          strength: customMedStrength,
          category: customMedCategory,
          form: customMedForm.charAt(0).toUpperCase() + customMedForm.slice(1),
          dosageForm: customMedForm,
          packSize: customMedPackSize.trim() || undefined,
          manufacturer: customMedManufacturer.trim() || undefined,
          basePrice: addPrice,
          mrpINR: addPrice,
          prescriptionRequired: customMedRx,
          rxRequired: customMedRx,
          returnExisting: true,
        });
        await addMedicineToPharmacy(pharmacy.id, created.id, {
          price: addPrice,
          quantity: addQuantity,
          status: addQuantity > 5 ? "Available" : "Low stock",
        });
        setIsAddModalOpen(false);
        setCustomMedName("");
        setCustomMedGeneric("");
        setCustomMedPackSize("");
        setCustomMedManufacturer("");
      }
    } catch {
      // Toast handled by AppContext
    }
  };

  const handleWalkinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetMed = medicines.find((m) => m.id === (walkinMedId || medicines[0]?.id));
    if (!targetMed) return;

    setWalkinSubmitting(true);
    try {
      const created = await createReservation({
        medicine: targetMed,
        pharmacy,
        quantity: walkinQty,
        patientName: walkinName.trim() || "Walk-in Patient",
        patientPhone: walkinPhone.trim(),
        timeSlot: "Counter walk-in",
      });
      await completeReservation(created.id);
      setWalkinName("");
      setWalkinPhone("");
    } catch {
      // Toast handled in AppContext
    } finally {
      setWalkinSubmitting(false);
    }
  };

  const stockedMedicines = medicines.filter((m) => Boolean(pharmacy.inventory[m.id]));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Pharmacy Store Banner — crisp layered instrument header */}
      <section className="surface-glass rounded-3xl p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0F766E] text-white flex items-center justify-center shrink-0 shadow-contact-sm border border-[#115E59]/30 specular-top-edge">
            <Store size={24} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-brand-800 bg-brand-50 px-2.5 py-0.5 rounded-full border border-brand-200/80">
                Pharmacy Partner Portal
              </span>
              <VerificationBadge pharmacy={pharmacy} />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 tracking-tight">
              {pharmacy.name}
            </h1>
            <p className="text-xs sm:text-sm text-ink-secondary">
              {pharmacy.address} · Phone:{" "}
              <strong className="text-navy-900">{pharmacy.phone || "Not listed"}</strong>
            </p>
          </div>
        </div>

        <Link
          to={`/search?q=${encodeURIComponent(pharmacy.name)}`}
          className="btn-outline btn-sm self-start md:self-auto"
        >
          <ExternalLink size={13} aria-hidden="true" /> Public Store Listing
        </Link>
      </section>

      {/* Calibrated Flat-Elevated KPI Instrument Row (zero tilt for fast scanning) */}
      <section aria-label="Store metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="surface-elevated rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-brand-700 mb-2">
            <span className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-200/70 flex items-center justify-center">
              <Pill size={18} aria-hidden="true" />
            </span>
            <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">
              Inventory
            </span>
          </div>
          <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
            {totalItemsCount}
          </span>
          <span className="text-xs text-ink-secondary font-medium">Listed Medications</span>
        </div>

        <div className="surface-elevated rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-emeraldTrust-700 mb-2">
            <span className="w-9 h-9 rounded-xl bg-emeraldTrust-50 border border-emeraldTrust-100 flex items-center justify-center">
              <ShoppingBag size={18} aria-hidden="true" />
            </span>
            <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">
              Active Holds
            </span>
          </div>
          <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
            {pendingReservations.length}
          </span>
          <span className="text-xs text-ink-secondary font-medium">Awaiting Pickup</span>
        </div>

        <div className="surface-elevated rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-clinical-700 mb-2">
            <span className="w-9 h-9 rounded-xl bg-clinical-50 border border-clinical-100 flex items-center justify-center">
              <TrendingUp size={18} aria-hidden="true" />
            </span>
            <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">
              Receivable
            </span>
          </div>
          <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
            ₹{pendingValue}
          </span>
          <span className="text-xs text-ink-secondary font-medium">Pending Counter Value</span>
        </div>

        <div
          className={`surface-elevated rounded-2xl p-4 sm:p-5 ${
            lowStockCount > 0 ? "border-alert-amber-border bg-alert-amber-bg/30" : ""
          }`}
        >
          <div className="flex items-center justify-between text-alert-amber-ink mb-2">
            <span className="w-9 h-9 rounded-xl bg-alert-amber-bg border border-alert-amber-border flex items-center justify-center">
              <BadgeAlert size={18} aria-hidden="true" />
            </span>
            <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">
              Alerts
            </span>
          </div>
          <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
            {lowStockCount}
          </span>
          <span className="text-xs text-ink-secondary font-medium">Low Stock (&le;5 units)</span>
        </div>
      </section>

      {/* Navigation Tabs with sliding layoutId spring pill */}
      <div
        role="tablist"
        aria-label="Store portal sections"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0]"
      >
        {(
          [
            { key: "inventory", label: `Stock Management (${totalItemsCount})`, icon: Pill },
            { key: "patients", label: `Patient Pickups (${pendingReservations.length})`, icon: ShoppingBag },
            { key: "walkin", label: "Record Walk-in Sale", icon: Plus },
            { key: "audit", label: "Audit History", icon: History },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`relative px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors inline-flex items-center gap-2 ${
                active ? "text-white" : "text-ink-secondary hover:text-navy-900"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="owner-tab-pill"
                  transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-xl bg-[#0F766E] shadow-contact-sm specular-top-edge"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <Icon size={15} aria-hidden="true" />
                <span>{tab.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Stock Management */}
      {activeTab === "inventory" && (
        <div role="tabpanel" className="space-y-4">
          {/* Toolbar */}
          <div className="med-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 max-w-md">
              <label htmlFor="owner-stock-search" className="visually-hidden">
                Filter store inventory
              </label>
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                id="owner-stock-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter stock by name, salt, or category..."
                className="w-full pl-9 pr-3 py-2 min-h-[40px] bg-white border border-[#CBD5E1] rounded-xl text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
                {(["all", "Available", "Low stock", "Out of stock"] as const).map((s) => {
                  const active = statusFilter === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(s)}
                      className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        active ? "text-white" : "text-ink-secondary hover:text-navy-900"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="owner-status-pill"
                          transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                        />
                      )}
                      <span className="relative z-10">{s === "all" ? "All Status" : s}</span>
                    </button>
                  );
                })}
              </div>

              <button
                ref={addBtnRef}
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="btn-teal btn-sm ml-auto lg:ml-1"
              >
                <Plus size={14} aria-hidden="true" /> Add Medicine
              </button>
            </div>
          </div>

          {storeInventoryList.length === 0 ? (
            <EmptyState
              icon={<Pill size={24} aria-hidden="true" />}
              title="No Matching Inventory Items"
              description="Adjust your stock filter or add a new medicine to your pharmacy catalog."
              action={
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(true)}
                  className="btn-primary btn-sm"
                >
                  <Plus size={14} aria-hidden="true" /> Add Medicine
                </button>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block med-card p-0 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <caption className="visually-hidden">
                      Inventory management table for {pharmacy.name}
                    </caption>
                    <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] uppercase font-bold text-[11px] tracking-wider">
                      <tr>
                        <th scope="col" className="py-3.5 px-3 lg:px-4">Medicine &amp; Salt</th>
                        <th scope="col" className="hidden lg:table-cell py-3.5 px-3">Category</th>
                        <th scope="col" className="py-3.5 px-2.5 lg:px-3">Stock Status</th>
                        <th scope="col" className="py-3.5 px-2.5 lg:px-3">Units</th>
                        <th scope="col" className="py-3.5 px-2.5 lg:px-3">Price (₹)</th>
                        <th scope="col" className="py-3.5 px-3 lg:px-4 text-right">Quick Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {storeInventoryList.map(({ medicineId, medicine, stock }) => {
                        if (!medicine) return null;
                        const isLowStock =
                          stock.status === "Low stock" ||
                          (stock.quantity !== null && stock.quantity > 0 && stock.quantity <= 5);
                        const isAvailable = stock.status === "Available";
                        return (
                          <tr
                            key={medicineId}
                            className={`transition-colors ${
                              isLowStock
                                ? "bg-alert-amber-bg/35 hover:bg-alert-amber-bg/55 shadow-[inset_3px_0_0_#D97706]"
                                : "hover:bg-surface-base/75"
                            }`}
                          >
                            <th scope="row" className="py-3.5 px-4 font-normal text-left">
                              <strong className="text-navy-900 font-bold block text-sm">
                                {medicine.name}
                              </strong>
                              <span className="text-ink-muted text-[11px] block">
                                {medicine.generic} · {medicine.strength}
                              </span>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <FreshnessBadge stock={stock} />
                                {stock.updateSourceLabel && (
                                  <span className="text-[10px] text-ink-muted">
                                    via {stock.updateSourceLabel}
                                  </span>
                                )}
                              </div>
                            </th>

                            <td className="hidden lg:table-cell py-3.5 px-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-full bg-surface-base border border-slate-200 text-ink-secondary text-[11px] font-semibold">
                                  {medicine.category}
                                </span>
                                {medicine.prescriptionRequired && (
                                  <RxBadge prescriptionRequired />
                                )}
                              </div>
                            </td>

                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-2.5">
                                <StockToggleSwitch
                                  checked={isAvailable}
                                  label={medicine.name}
                                  onToggle={() => {
                                    if (isAvailable) {
                                      updatePharmacyStock(pharmacy.id, medicineId, {
                                        status: "Out of stock",
                                        quantity: 0,
                                      }).catch(() => {});
                                    } else {
                                      const nextQty = (stock.quantity ?? 0) > 0 ? stock.quantity! : 20;
                                      updatePharmacyStock(pharmacy.id, medicineId, {
                                        status: nextQty >= 5 ? "Available" : "Low stock",
                                        quantity: nextQty,
                                      }).catch(() => {});
                                    }
                                  }}
                                />
                                <select
                                  aria-label={`Stock status for ${medicine.name}`}
                                  value={stock.status}
                                  onChange={(e) =>
                                    updatePharmacyStock(pharmacy.id, medicineId, {
                                      status: e.target.value as
                                        | "Available"
                                        | "Low stock"
                                        | "Out of stock",
                                    }).catch(() => {})
                                  }
                                  className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-navy-900 font-semibold focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
                                >
                                  <option value="Available">Available</option>
                                  <option value="Low stock">Low stock (&lt;5)</option>
                                  <option value="Out of stock">Out of stock</option>
                                </select>
                              </div>
                            </td>

                            <td className="py-3.5 px-3">
                              <TactileStepper
                                value={stock.quantity ?? 0}
                                label={medicine.name}
                                onDecrement={() => {
                                  const newQty = Math.max(0, (stock.quantity ?? 0) - 1);
                                  updatePharmacyStock(pharmacy.id, medicineId, {
                                    quantity: newQty,
                                    status:
                                      newQty === 0
                                        ? "Out of stock"
                                        : newQty < 5
                                        ? "Low stock"
                                        : "Available",
                                  }).catch(() => {});
                                }}
                                onIncrement={() => {
                                  const newQty = (stock.quantity ?? 0) + 1;
                                  updatePharmacyStock(pharmacy.id, medicineId, {
                                    quantity: newQty,
                                    status: newQty >= 5 ? "Available" : "Low stock",
                                  }).catch(() => {});
                                }}
                              />
                            </td>

                            <td className="py-3.5 px-2.5 lg:px-3">
                              <div className="flex items-center gap-1">
                                <span className="text-ink-muted font-bold">₹</span>
                                <input
                                  type="number"
                                  aria-label={`Counter price for ${medicine.name}`}
                                  min="1"
                                  step="any"
                                  value={priceDrafts[medicineId] ?? String(stock.price ?? 1)}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPriceDrafts((prev) => ({ ...prev, [medicineId]: val }));
                                  }}
                                  onBlur={() => commitPriceDraft(medicineId, stock.price)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="w-16 lg:w-20 px-2 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-navy-900 tabular-nums focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
                                />
                              </div>
                            </td>

                            <td className="py-3.5 px-3 lg:px-4 text-right whitespace-nowrap">
                              {stock.status === "Available" ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updatePharmacyStock(pharmacy.id, medicineId, {
                                      status: "Out of stock",
                                      quantity: 0,
                                    }).catch(() => {})
                                  }
                                  className="btn-danger btn-sm active:scale-[0.97]"
                                >
                                  Mark Out
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updatePharmacyStock(pharmacy.id, medicineId, {
                                      status: "Available",
                                      quantity: 20,
                                    }).catch(() => {})
                                  }
                                  className="btn-secondary btn-sm text-emeraldTrust-700 bg-emeraldTrust-50 border-emeraldTrust-100 hover:bg-emeraldTrust-100 active:scale-[0.97]"
                                >
                                  Restock (20)
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Stock Cards */}
              <div className="md:hidden space-y-3">
                {storeInventoryList.map(({ medicineId, medicine, stock }) => {
                  if (!medicine) return null;
                  const isLowStock =
                    stock.status === "Low stock" ||
                    (stock.quantity !== null && stock.quantity > 0 && stock.quantity <= 5);
                  return (
                    <div
                      key={medicineId}
                      className={`surface-elevated rounded-2xl p-4 space-y-3 text-xs ${
                        isLowStock ? "border-alert-amber-border bg-alert-amber-bg/30 shadow-[inset_3px_0_0_#D97706]" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <strong className="text-sm font-extrabold text-navy-900 block">
                            {medicine.name}
                          </strong>
                          <span className="text-[11px] text-ink-muted">
                            {medicine.generic} · {medicine.strength}
                          </span>
                        </div>
                        <StockStatusBadge stock={stock} pharmacySource={pharmacy.dataSource} />
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-ink-muted block mb-1">
                            Units
                          </span>
                          <TactileStepper
                            fullWidth
                            value={stock.quantity ?? 0}
                            label={medicine.name}
                            onDecrement={() => {
                              const newQty = Math.max(0, (stock.quantity ?? 0) - 1);
                              updatePharmacyStock(pharmacy.id, medicineId, {
                                quantity: newQty,
                                status:
                                  newQty === 0
                                    ? "Out of stock"
                                    : newQty < 5
                                    ? "Low stock"
                                    : "Available",
                              }).catch(() => {});
                            }}
                            onIncrement={() => {
                              const newQty = (stock.quantity ?? 0) + 1;
                              updatePharmacyStock(pharmacy.id, medicineId, {
                                quantity: newQty,
                                status: newQty >= 5 ? "Available" : "Low stock",
                              }).catch(() => {});
                            }}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`mobile-price-${medicineId}`}
                            className="text-[10px] font-bold uppercase text-ink-muted block mb-1"
                          >
                            Price (₹)
                          </label>
                          <input
                            id={`mobile-price-${medicineId}`}
                            type="number"
                            min="1"
                            step="any"
                            value={priceDrafts[medicineId] ?? String(stock.price ?? 1)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPriceDrafts((prev) => ({ ...prev, [medicineId]: val }));
                            }}
                            onBlur={() => commitPriceDraft(medicineId, stock.price)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-bold text-navy-900 tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: Patient Pickups */}
      {activeTab === "patients" && (
        <div role="tabpanel" className="space-y-6">
          <div className="med-card space-y-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center shrink-0">
                  <QrCode size={20} aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-navy-900">
                    Verify Patient QR Pass or Pickup Code
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Scan the patient&apos;s QR code or enter their pass code (e.g. RES-19782). Duplicate pickups are automatically blocked.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartQrCamera}
                className="btn-secondary btn-sm"
              >
                <Camera size={14} aria-hidden="true" />
                <span>{scannerOpen ? "Close Camera" : "Scan QR Camera"}</span>
              </button>
            </div>

            {scannerOpen && (
              <div className="surface-ink rounded-2xl p-3 max-w-md space-y-2 border border-slate-700">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full rounded-xl max-h-56 object-cover bg-black"
                />
                <p className="text-[11px] text-slate-200 text-center">
                  Point camera at the patient&apos;s MedStash pickup QR pass...
                </p>
              </div>
            )}

            <form onSubmit={handleVerifyCode} className="flex flex-col sm:flex-row gap-2.5 max-w-xl">
              <label htmlFor={verifyInputId} className="visually-hidden">
                Reservation pass code or QR payload
              </label>
              <input
                id={verifyInputId}
                type="text"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Scan QR or enter Pass Code (e.g. RES-19782)"
                value={verifyCodeInput}
                onChange={(e) => setVerifyCodeInput(e.target.value)}
                className="med-input font-mono"
              />
              <button type="submit" disabled={qrVerifying} className="btn-primary shrink-0">
                {qrVerifying ? "Checking..." : "Verify Pass"}
              </button>
            </form>

            {qrVerifyError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 text-xs text-rose-900 flex items-start gap-2.5"
              >
                <XCircle size={16} className="text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="font-semibold">{qrVerifyError}</span>
              </div>
            )}

            {qrVerifyResult?.reservation && (
              <div
                role="status"
                className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs ${
                  qrVerifyResult.alreadyVerified
                    ? "bg-amber-50 border-amber-300"
                    : !qrVerifyResult.valid
                    ? "bg-rose-50 border-rose-200"
                    : qrVerifyResult.canDispense
                    ? "bg-emerald-50 border-emerald-200"
                    : "bg-teal-50 border-teal-200"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ReservationStatusBadge status={qrVerifyResult.reservation.status} />
                    <span className="font-mono font-bold text-navy-900">
                      {qrVerifyResult.reservation.code}
                    </span>
                    {qrVerifyResult.alreadyVerified && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/80 text-amber-950">
                        <AlertTriangle size={11} aria-hidden="true" /> Duplicate Blocked
                      </span>
                    )}
                  </div>
                  <p className="font-semibold text-navy-900">{qrVerifyResult.message}</p>
                  <div className="text-slate-700">
                    Patient: <strong>{qrVerifyResult.reservation.patientName}</strong> · Item:{" "}
                    <strong>
                      {qrVerifyResult.reservation.quantity}x{" "}
                      {qrVerifyResult.reservation.medicineName}
                    </strong>
                  </div>
                  <div className="text-navy-900 font-extrabold text-sm tabular-nums">
                    Counter Amount: ₹{qrVerifyResult.reservation.totalPrice}
                  </div>
                </div>

                {qrVerifyResult.canDispense && (
                  <button
                    type="button"
                    disabled={qrVerifying}
                    onClick={() => runQrVerify(verifyCodeInput || qrVerifyResult.reservation!.code, true)}
                    className="btn-primary shrink-0"
                  >
                    <PackageCheck size={15} aria-hidden="true" />
                    <span>{qrVerifying ? "Dispensing..." : "Verify & Dispense"}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-navy-900">
                Active Holds at {pharmacy.name} ({pendingReservations.length})
              </h2>
              {queueSyncMode !== "idle" && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    queueSyncMode === "sse"
                      ? "bg-emeraldTrust-50 text-emeraldTrust-700 border-emeraldTrust-100"
                      : "bg-slate-100 text-slate-700 border-slate-300"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      queueSyncMode === "sse" ? "bg-emeraldTrust-600" : "bg-slate-500"
                    }`}
                    aria-hidden="true"
                  />
                  {queueSyncMode === "sse" ? "Live Queue (SSE)" : "Polling Sync (ETag)"}
                </span>
              )}
            </div>

            {pendingReservations.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag size={24} aria-hidden="true" />}
                title="No Pending Pickup Holds"
                description="Active patient holds placed against your inventory will appear here."
              />
            ) : (
              <motion.div layout className="space-y-3">
                <AnimatePresence initial={false}>
                  {pendingReservations.map((res) => {
                    const urgency = getHoldUrgency(res);
                    const railClass =
                      urgency.tone === "coral"
                        ? "border-l-alert-coral"
                        : urgency.tone === "amber"
                        ? "border-l-alert-amber"
                        : "border-l-emeraldTrust-600";
                    const isBusy = busyReservationId === res.id;
                    const justDispensed = recentlyDispensedId === res.id;

                    return (
                      <motion.article
                        key={res.id}
                        layout
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.98 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        className={`surface-elevated rounded-2xl p-4 sm:p-5 border-l-4 ${railClass} flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs`}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-extrabold text-navy-900 bg-surface-base px-2.5 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                              {res.code}
                            </span>
                            <ReservationStatusBadge status={res.status} />
                            <span className="font-bold text-navy-900 text-sm">{res.patientName}</span>
                            {res.patientPhone && (
                              <a
                                href={`tel:${res.patientPhone}`}
                                className="text-brand-700 hover:underline inline-flex items-center gap-1 font-semibold"
                              >
                                <Phone size={12} aria-hidden="true" /> {res.patientPhone}
                              </a>
                            )}
                          </div>

                          <div className="text-ink-secondary">
                            Reserved:{" "}
                            <strong className="text-navy-900">
                              {res.quantity}x {res.medicineName}
                            </strong>
                            {res.medicineStrength ? ` (${res.medicineStrength})` : ""}
                          </div>
                          <div className="flex items-center gap-3 flex-wrap pt-0.5">
                            <CompactHoldRing reservation={res} />
                            <span className="text-ink-muted text-[11px]">
                              Deadline: {res.pickupDeadline}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 shrink-0">
                          <div className="text-left sm:text-right">
                            <span className="text-[10px] text-ink-muted uppercase font-bold block">
                              Collect
                            </span>
                            <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                              ₹{res.totalPrice}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy || justDispensed}
                              onClick={async () => {
                                if (busyReservationId) return;
                                setBusyReservationId(res.id);
                                try {
                                  await completeReservation(res.id);
                                  setRecentlyDispensedId(res.id);
                                  if (recentlyDispensedTimerRef.current !== null) {
                                    window.clearTimeout(recentlyDispensedTimerRef.current);
                                  }
                                  recentlyDispensedTimerRef.current = window.setTimeout(
                                    () => setRecentlyDispensedId((prev) => (prev === res.id ? null : prev)),
                                    900
                                  );
                                } catch {
                                  // Toast handled
                                } finally {
                                  setBusyReservationId(null);
                                }
                              }}
                              className="btn-teal btn-sm min-w-[104px] active:scale-[0.97]"
                            >
                              <AnimatePresence mode="wait" initial={false}>
                                {justDispensed ? (
                                  <motion.span
                                    key="done"
                                    initial={{ scale: 0.7, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    exit={{ scale: 0.7, opacity: 0 }}
                                    transition={{ duration: 0.14 }}
                                    className="inline-flex items-center gap-1.5"
                                  >
                                    <CheckCircle2 size={14} aria-hidden="true" />
                                    <span>Dispensed</span>
                                  </motion.span>
                                ) : isBusy ? (
                                  <motion.span
                                    key="busy"
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="inline-flex items-center gap-1.5"
                                  >
                                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                                    <span>Updating...</span>
                                  </motion.span>
                                ) : (
                                  <motion.span
                                    key="idle"
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="inline-flex items-center gap-1.5"
                                  >
                                    <PackageCheck size={14} aria-hidden="true" />
                                    <span>Dispense</span>
                                  </motion.span>
                                )}
                              </AnimatePresence>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                if (busyReservationId) return;
                                setBusyReservationId(res.id);
                                try {
                                  await cancelReservation(res.id);
                                } catch {
                                  // Toast handled
                                } finally {
                                  setBusyReservationId(null);
                                }
                              }}
                              className="btn-danger btn-sm active:scale-[0.97]"
                            >
                              {isBusy ? "Cancelling..." : "Cancel"}
                            </button>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              </motion.div>
            )}
          </div>

          {completedReservations.length > 0 && (
            <div className="med-card bg-surface-canvas/80 p-4 space-y-2.5 text-xs">
              <h3 className="font-bold text-navy-900">
                Recently Dispensed ({completedReservations.length})
              </h3>
              <div className="divide-y divide-slate-200">
                {completedReservations.map((c) => (
                  <div
                    key={c.id}
                    className="py-2 flex justify-between items-center gap-2 text-slate-600"
                  >
                    <span>
                      Pass <strong className="font-mono text-navy-900">{c.code}</strong> —{" "}
                      {c.quantity}x {c.medicineName} handed to{" "}
                      <strong className="text-navy-900">{c.patientName}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold text-[11px] tabular-nums">
                      <CheckCircle2 size={11} aria-hidden="true" /> Dispensed (₹{c.totalPrice})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Walk-in Sale Form */}
      {activeTab === "walkin" && (
        <div role="tabpanel" className="med-section-panel max-w-xl mx-auto space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <span className="w-10 h-10 rounded-xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center">
              <User size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-extrabold text-base text-navy-900">
                Record Walk-in Counter Sale
              </h2>
              <p className="text-xs text-slate-600">
                Log direct counter purchases and decrement store stock automatically.
              </p>
            </div>
          </div>

          <form onSubmit={handleWalkinSubmit} className="space-y-4">
            <div>
              <label htmlFor="walkin-name" className="med-label">
                Patient Name
              </label>
              <input
                id="walkin-name"
                type="text"
                required
                autoComplete="name"
                placeholder="Enter patient full name"
                value={walkinName}
                onChange={(e) => setWalkinName(e.target.value)}
                className="med-input"
              />
            </div>

            <div>
              <label htmlFor="walkin-phone" className="med-label">
                Patient Phone (Optional)
              </label>
              <input
                id="walkin-phone"
                type="tel"
                autoComplete="tel"
                placeholder="+91 98XXX XXXXX"
                value={walkinPhone}
                onChange={(e) => setWalkinPhone(e.target.value)}
                className="med-input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="walkin-medicine" className="med-label">
                  Medicine to Dispense
                </label>
                <select
                  id="walkin-medicine"
                  value={walkinMedId || stockedMedicines[0]?.id || ""}
                  onChange={(e) => setWalkinMedId(e.target.value)}
                  className="med-select"
                >
                  {stockedMedicines.map((m) => {
                    const price = pharmacy.inventory[m.id]?.price || m.basePrice;
                    const qty = pharmacy.inventory[m.id]?.quantity || 0;
                    return (
                      <option key={m.id} value={m.id} disabled={qty === 0}>
                        {m.name} — ₹{price} ({qty} left)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label htmlFor="walkin-qty" className="med-label">
                  Quantity
                </label>
                <input
                  id="walkin-qty"
                  type="number"
                  min="1"
                  max="10"
                  value={walkinQty}
                  onChange={(e) => setWalkinQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="med-input tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={walkinSubmitting || stockedMedicines.length === 0}
              className="btn-primary w-full"
            >
              <PackageCheck size={15} aria-hidden="true" />
              <span>
                {walkinSubmitting ? "Recording..." : "Record & Dispense Immediately"}
              </span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: Inventory Audit History */}
      {activeTab === "audit" && (
        <div role="tabpanel" className="space-y-4">
          <div className="med-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <label htmlFor="audit-med-filter" className="font-semibold text-navy-900">
                  Medicine:
                </label>
                <select
                  id="audit-med-filter"
                  value={auditMedicineFilter}
                  onChange={(e) => setAuditMedicineFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-[#CBD5E1] rounded-xl text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60"
                >
                  <option value="">All Medications</option>
                  {stockedMedicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="audit-src-filter" className="font-semibold text-[#0F172A]">
                  Source:
                </label>
                <select
                  id="audit-src-filter"
                  value={auditSourceFilter}
                  onChange={(e) => setAuditSourceFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-[#CBD5E1] rounded-xl text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60"
                >
                  <option value="">All Sources</option>
                  <option value="owner_manual_update">Owner Counter Update</option>
                  <option value="reservation_hold">Reservation Hold</option>
                  <option value="reservation_cancel_restore">Cancelled Hold Restored</option>
                  <option value="walkin_sale">Walk-in Sale</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => fetchAuditLogs()}
              disabled={loadingAudit}
              className="btn-outline btn-sm self-start sm:self-auto"
            >
              <RefreshCw
                size={13}
                aria-hidden="true"
                className={loadingAudit ? "animate-spin" : ""}
              />
              <span>{loadingAudit ? "Refreshing..." : "Refresh Logs"}</span>
            </button>
          </div>

          {loadingAudit && auditLogs.length === 0 ? (
            <CardSkeletonGrid count={3} columns="grid-cols-1" />
          ) : auditError ? (
            <ErrorState
              title="Unable to Load Audit History"
              message={auditError}
              onRetry={() => fetchAuditLogs()}
            />
          ) : auditLogs.length === 0 ? (
            <EmptyState
              icon={<History size={24} aria-hidden="true" />}
              title="No Stock Changes Recorded Yet"
              description="Every manual stock adjustment, walk-in sale, hold deduction, and cancellation restoration will be logged here."
            />
          ) : (
            <div className="med-card p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="visually-hidden">
                    Chronological inventory audit history for {pharmacy.name}
                  </caption>
                  <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] uppercase font-bold text-[10px] tracking-wider">
                    <tr>
                      <th scope="col" className="py-3 px-4">Timestamp</th>
                      <th scope="col" className="py-3 px-3">Medication</th>
                      <th scope="col" className="py-3 px-3">Actor &amp; Source</th>
                      <th scope="col" className="py-3 px-3">Quantity Delta</th>
                      <th scope="col" className="py-3 px-3">Price Delta</th>
                      <th scope="col" className="py-3 px-4">Status &amp; Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-surface-canvas/60">
                        <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-600 tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <th scope="row" className="py-3 px-3 font-bold text-navy-900">
                          {log.medicineName}
                        </th>
                        <td className="py-3 px-3 space-y-1">
                          <span className="font-semibold text-navy-900 block">
                            {log.changedByName}{" "}
                            <span className="text-[10px] text-slate-500 font-normal">
                              ({log.changedByRole})
                            </span>
                          </span>
                          <Badge tone="blue">{log.updateSourceLabel}</Badge>
                        </td>
                        <td className="py-3 px-3 font-bold tabular-nums">
                          {log.oldQuantity ?? "—"} &rarr;{" "}
                          <span className="text-navy-900">{log.newQuantity ?? "—"}</span>
                        </td>
                        <td className="py-3 px-3 font-bold tabular-nums">
                          {log.oldPrice != null ? `₹${log.oldPrice}` : "—"} &rarr;{" "}
                          <span className="text-navy-900">
                            {log.newPrice != null ? `₹${log.newPrice}` : "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-navy-900 block">
                            {log.oldStatus || "New"} &rarr; {log.newStatus}
                          </span>
                          {log.note && (
                            <span className="text-[11px] text-slate-500 block">{log.note}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Spring-Animated Frosted Glass Slide-Over Drawer for Add Medicine */}
      <AnimatePresence>
        {isAddModalOpen && (
          <>
            <motion.div
              key="owner-add-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                setIsAddModalOpen(false);
                addBtnRef.current?.focus();
              }}
              aria-hidden="true"
              className="fixed inset-0 z-[1140] bg-navy-950/45 sm:backdrop-blur-[3px]"
            />

            <motion.aside
              key="owner-add-drawer"
              role="dialog"
              aria-modal="true"
              aria-labelledby={addModalTitleId}
              initial={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.9 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { x: 0, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: "100%", opacity: 0.9 }}
              transition={prefersReducedMotion ? { duration: 0.12 } : DRAWER_SPRING}
              className="fixed top-3 right-3 bottom-3 w-[min(28rem,calc(100dvw-1.5rem))] z-[1150] bg-white border border-[#E2E8F0] text-[#0F172A] rounded-3xl p-5 sm:p-6 overflow-y-auto overscroll-contain shadow-contact-lg flex flex-col gap-5"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E] block">
                    Inventory Update
                  </span>
                  <h1 id={addModalTitleId} className="text-lg font-extrabold text-[#0F172A]">
                    Add Medicine to Store
                  </h1>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Publish catalog stock and counter pricing for {pharmacy.name}.
                  </p>
                </div>
                <button
                  ref={drawerCloseBtnRef}
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    addBtnRef.current?.focus();
                  }}
                  aria-label="Close add medicine drawer"
                  className="p-2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="relative grid grid-cols-2 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] p-1 text-xs font-semibold">
                {(
                  [
                    { key: "directory", label: "From Directory" },
                    { key: "new", label: "+ Create New" },
                  ] as const
                ).map((modeTab) => {
                  const active = modalMode === modeTab.key;
                  return (
                    <button
                      key={modeTab.key}
                      type="button"
                      onClick={() => setModalMode(modeTab.key)}
                      className={`relative py-2 rounded-lg transition-colors ${
                        active ? "text-white" : "text-ink-secondary hover:text-navy-900"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="owner-modal-mode-pill"
                          transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                        />
                      )}
                      <span className="relative z-10">{modeTab.label}</span>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleAddMedicineSubmit} className="space-y-4 flex-1 flex flex-col justify-between">
                <div className="space-y-4">
                  {modalMode === "directory" ? (
                    <div className="space-y-3">
                      <div className="relative">
                        <label htmlFor="catalog-autocomplete-input" className="med-label">
                          Search Master Medicine Catalog (brand, salt, or typo)
                        </label>
                        <div className="relative">
                          <Search
                            size={14}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B] pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            id="catalog-autocomplete-input"
                            type="text"
                            autoComplete="off"
                            placeholder="Type e.g. Dolo, Pan-D, Paracetmol..."
                            value={catalogQuery}
                            onFocus={() => {
                              if (catalogSuggestions.length > 0) setCatalogDropdownOpen(true);
                            }}
                            onChange={(e) => {
                              setCatalogQuery(e.target.value);
                              setSelectedCatalogItem(null);
                              setSelectedMedToAdd("");
                            }}
                            className="med-input pl-9 pr-9 bg-white text-[#0F172A] border-[#CBD5E1]"
                          />
                          {catalogLoading && (
                            <Loader2
                              size={14}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#0F766E] animate-spin"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        {catalogDropdownOpen && catalogQuery.trim().length > 0 && (
                          <div
                            role="listbox"
                            aria-label="Catalog medicine suggestions"
                            className="absolute left-0 right-0 mt-1.5 z-50 max-h-64 overflow-y-auto rounded-2xl bg-white border border-[#CBD5E1] shadow-xl divide-y divide-[#E2E8F0]"
                          >
                            {catalogSuggestions.length === 0 && !catalogLoading ? (
                              <div className="p-3.5 text-xs text-[#475569] space-y-2">
                                <p>No catalog match found for &ldquo;{catalogQuery.trim()}&rdquo;.</p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomMedName(catalogQuery.trim());
                                    setModalMode("new");
                                    setCatalogDropdownOpen(false);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white font-semibold"
                                >
                                  <Plus size={12} aria-hidden="true" />
                                  Add as Custom Medicine
                                </button>
                              </div>
                            ) : (
                              catalogSuggestions.map((item) => {
                                const sourceLabel =
                                  item.source === "rxnorm"
                                    ? "RxNorm"
                                    : item.source === "openfda"
                                    ? "OpenFDA"
                                    : item.source === "pharmacy_submitted"
                                    ? "Custom"
                                    : "Catalog";
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    role="option"
                                    onClick={() => applyCatalogSuggestion(item)}
                                    className="w-full text-left px-3.5 py-2.5 bg-white hover:bg-[#F1F5F9] transition-colors flex items-start justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <span className="block text-xs font-bold text-[#0F172A] truncate">
                                        {item.brandName}
                                        {item.strength ? (
                                          <span className="font-semibold text-[#475569]"> · {item.strength}</span>
                                        ) : null}
                                      </span>
                                      <span className="block text-[11px] text-[#475569] truncate">
                                        {item.genericSalt}
                                        {item.packSize ? ` · ${item.packSize}` : ""}
                                        {item.manufacturer ? ` · ${item.manufacturer}` : ""}
                                      </span>
                                    </div>
                                    <span
                                      className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                        item.source === "rxnorm" || item.source === "openfda"
                                          ? "bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]"
                                          : "bg-[#E6F4F1] text-[#115E59] border-[#99F6E4]"
                                      }`}
                                    >
                                      {sourceLabel}
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>

                      {selectedCatalogItem && (
                        <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-[#0F172A] truncate">{selectedCatalogItem.brandName}</strong>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F4F1] text-[#115E59] border border-[#99F6E4]">
                              {selectedCatalogItem.source === "rxnorm"
                                ? "RxNorm"
                                : selectedCatalogItem.source === "openfda"
                                ? "OpenFDA"
                                : "Catalog"}
                            </span>
                          </div>
                          <p className="text-[#475569]">
                            {selectedCatalogItem.genericSalt} · {selectedCatalogItem.form} · {selectedCatalogItem.category}
                          </p>
                          {(selectedCatalogItem.packSize || selectedCatalogItem.manufacturer || (selectedCatalogItem.mrpINR ?? 0) > 0) && (
                            <p className="text-[11px] text-[#64748B]">
                              {[
                                selectedCatalogItem.packSize,
                                selectedCatalogItem.manufacturer,
                                (selectedCatalogItem.mrpINR ?? 0) > 0 ? `MRP ₹${selectedCatalogItem.mrpINR}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                        </div>
                      )}

                      <div>
                        <label htmlFor="select-directory-med" className="med-label">
                          Or Quick-Select from Synced List
                        </label>
                        <select
                          id="select-directory-med"
                          value={selectedMedToAdd}
                          onChange={(e) => {
                            const id = e.target.value;
                            setSelectedMedToAdd(id);
                            const found = medicines.find((m) => m.id === id);
                            if (found) {
                              setCatalogQuery(found.name);
                              setAddPrice(found.basePrice || 1);
                              setSelectedCatalogItem(null);
                            }
                          }}
                          className="med-select bg-white text-[#0F172A]"
                        >
                          <option value="">-- Choose a medicine --</option>
                          {medicines.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.generic}, {m.strength})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label htmlFor="custom-med-name" className="med-label">
                          Medicine Brand Name
                        </label>
                        <input
                          id="custom-med-name"
                          type="text"
                          required={modalMode === "new"}
                          placeholder="e.g. Paracetamol 500"
                          value={customMedName}
                          onChange={(e) => setCustomMedName(e.target.value)}
                          className="med-input"
                        />
                      </div>

                      <div>
                        <label htmlFor="custom-med-generic" className="med-label">
                          Generic / Salt Formula
                        </label>
                        <input
                          id="custom-med-generic"
                          type="text"
                          required={modalMode === "new"}
                          placeholder="e.g. Paracetamol IP"
                          value={customMedGeneric}
                          onChange={(e) => setCustomMedGeneric(e.target.value)}
                          className="med-input"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="custom-med-strength" className="med-label">
                            Strength
                          </label>
                          <input
                            id="custom-med-strength"
                            type="text"
                            value={customMedStrength}
                            onChange={(e) => setCustomMedStrength(e.target.value)}
                            className="med-input"
                          />
                        </div>
                        <div>
                          <label htmlFor="custom-med-category" className="med-label">
                            Category
                          </label>
                          <select
                            id="custom-med-category"
                            value={customMedCategory}
                            onChange={(e) => setCustomMedCategory(e.target.value as any)}
                            className="med-select"
                          >
                            <option value="Pain relief">Pain relief</option>
                            <option value="Antibiotic">Antibiotic</option>
                            <option value="Allergy">Allergy</option>
                            <option value="Cold & flu">Cold &amp; flu</option>
                            <option value="Digestive">Digestive</option>
                          </select>
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer pt-1 font-medium">
                        <input
                          type="checkbox"
                          checked={customMedRx}
                          onChange={(e) => setCustomMedRx(e.target.checked)}
                          className="w-4 h-4 rounded accent-brand-600"
                        />
                        <span>Requires Doctor&apos;s Prescription (Rx)</span>
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="add-qty" className="med-label">
                        Initial Quantity
                      </label>
                      <input
                        id="add-qty"
                        type="number"
                        min="1"
                        required
                        value={addQuantity}
                        onChange={(e) => setAddQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        className="med-input tabular-nums"
                      />
                    </div>

                    <div>
                      <label htmlFor="add-price" className="med-label">
                        Counter Price (₹)
                      </label>
                      <input
                        id="add-price"
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={addPrice}
                        onChange={(e) => setAddPrice(Math.max(1, parseFloat(e.target.value) || 1))}
                        className="med-input tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="add-status" className="med-label">
                      Availability Status
                    </label>
                    <select
                      id="add-status"
                      value={addStatus}
                      onChange={(e) => setAddStatus(e.target.value as "Available" | "Low stock")}
                      className="med-select"
                    >
                      <option value="Available">Available (In Stock)</option>
                      <option value="Low stock">Low stock (&lt;5 units)</option>
                    </select>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200/70 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddModalOpen(false);
                      addBtnRef.current?.focus();
                    }}
                    className="btn-outline"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      modalMode === "directory"
                        ? !selectedMedToAdd && !selectedCatalogItem
                        : !customMedName.trim()
                    }
                    className="btn-teal flex-1"
                  >
                    {modalMode === "directory" ? "Add to Store Inventory" : "Create & Add to Store"}
                  </button>
                </div>
              </form>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </main>
  );
};
