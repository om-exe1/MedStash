import React, { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  RotateCcw,
  SlidersHorizontal,
  Pill,
  Heart,
  ArrowRight,
  MapPin,
  LocateFixed,
  LayoutGrid,
  Store,
  Clock,
  Search,
  TrendingDown,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  History,
  X,
  CheckCircle2,
} from "lucide-react";
import { SearchBox } from "../components/SearchBox";
import { PharmacyCard } from "../components/PharmacyCard";
import { MedicineFlipCard } from "../components/MedicineFlipCard";
import {
  Medicine,
  CatalogAutocompleteItem,
  CatalogPageResponse,
  ComparisonSort,
  PharmacyComparisonResponse,
} from "../types/domain";
import { useApp } from "../context/AppContext";
import { api, haversineDistance, isAbortError } from "../services/api";
import {
  Badge,
  FreshnessBadge,
  RxBadge,
  StockStatusBadge,
  VerificationBadge,
} from "../components/ui/Badge";
import {
  CardSkeletonGrid,
  EmptyState,
  ErrorState,
} from "../components/ui/StateViews";

const RECENT_SEARCHES_KEY = "medstash_recent_searches";
const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.72 };

function loadRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 4)
      : [];
  } catch {
    return [];
  }
}

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();
  const commandSentinelRef = useRef<HTMLDivElement>(null);
  const [isCommandSticky, setIsCommandSticky] = useState(false);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches());
  const {
    medicines,
    pharmacies,
    loadingMedicines,
    loadingPharmacies,
    medicinesError,
    pharmaciesError,
    refreshData,
    isMedicineSaved,
    toggleSaveMedicine,
    addToast,
    userLocation,
    locationName,
    isLocating,
    detectLiveLocation,
    setUserCustomLocation,
    openReservationModal,
  } = useApp();

  const urlQuery = searchParams.get("q") || "";
  const urlCategory = searchParams.get("category") || "All";

  const [selectedCategory, setSelectedCategory] = useState<string>(urlCategory);
  const [maxDistance, setMaxDistance] = useState<number>(25.0);
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);
  const [open24Only, setOpen24Only] = useState<boolean>(false);
  const [prescriptionType, setPrescriptionType] = useState<"all" | "otc" | "rx">("all");
  const [sortBy, setSortBy] = useState<ComparisonSort>("smart");
  const [viewMode, setViewMode] = useState<"list" | "stores" | "directory">("list");
  const [directoryLetter, setDirectoryLetter] = useState<string>("All");
  const [directoryPage, setDirectoryPage] = useState<number>(1);
  const [directoryData, setDirectoryData] = useState<CatalogPageResponse | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState<boolean>(false);
  const [catalogAutoInput, setCatalogAutoInput] = useState<string>(urlQuery);
  const [catalogAutoItems, setCatalogAutoItems] = useState<CatalogAutocompleteItem[]>([]);
  const [catalogAutoDisclaimer, setCatalogAutoDisclaimer] = useState<string>("");
  const [catalogAutoOpen, setCatalogAutoOpen] = useState<boolean>(false);
  const [catalogAutoLoading, setCatalogAutoLoading] = useState<boolean>(false);
  const [areaInput, setAreaInput] = useState<string>("");
  const [isSearchingArea, setIsSearchingArea] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const [focusedMedicineId, setFocusedMedicineId] = useState<string>("");
  const [comparisonData, setComparisonData] = useState<PharmacyComparisonResponse | null>(null);
  const [loadingComparison, setLoadingComparison] = useState<boolean>(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);
  const [comparisonRetryTick, setComparisonRetryTick] = useState<number>(0);

  useEffect(() => {
    setSelectedCategory(urlCategory);
  }, [urlCategory]);

  useEffect(() => {
    setCatalogAutoInput(urlQuery);
  }, [urlQuery]);

  // Debounced (260ms) catalog autocomplete suggestions (clearly separate from store stock)
  useEffect(() => {
    const q = catalogAutoInput.trim();
    if (q.length < 2 || !catalogAutoOpen) {
      if (q.length < 2) setCatalogAutoItems([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCatalogAutoLoading(true);
      try {
        const res = await api.autocompleteMedicines(q, 8, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setCatalogAutoItems(res.items);
          setCatalogAutoDisclaimer(res.disclaimer);
        }
      } catch (err) {
        if (!isAbortError(err) && !controller.signal.aborted) {
          setCatalogAutoItems([]);
        }
      } finally {
        if (!controller.signal.aborted) setCatalogAutoLoading(false);
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [catalogAutoInput, catalogAutoOpen]);

  // Paginated Master Medicine Catalog A-Z directory query
  useEffect(() => {
    if (viewMode !== "directory") return;
    const controller = new AbortController();
    setLoadingDirectory(true);
    api
      .getCatalogMedicines(
        {
          q: urlQuery || undefined,
          category: selectedCategory !== "All" ? selectedCategory : undefined,
          letter: directoryLetter !== "All" ? directoryLetter : undefined,
          page: directoryPage,
          limit: 12,
          sort: "name_asc",
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (!controller.signal.aborted) setDirectoryData(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDirectoryData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDirectory(false);
      });
    return () => controller.abort();
  }, [viewMode, urlQuery, selectedCategory, directoryLetter, directoryPage]);

  // Lightweight sentinel observer to raise frosted command bar shadow when stuck.
  useEffect(() => {
    const sentinel = commandSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsCommandSticky(!entry.isIntersecting);
      },
      { rootMargin: "-82px 0px 0px 0px", threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const recordRecentQuery = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setRecentQueries((prev) => {
      const next = [trimmed, ...prev.filter((q) => q.toLowerCase() !== trimmed.toLowerCase())].slice(0, 4);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota/privacy mode failures.
      }
      return next;
    });
  };

  const applySearchQuery = (q: string) => {
    const trimmed = q.trim();
    if (trimmed) recordRecentQuery(trimmed);
    const newParams = new URLSearchParams(searchParams);
    if (trimmed) newParams.set("q", trimmed);
    else newParams.delete("q");
    setSearchParams(newParams);
  };

  const clearRecentQueries = () => {
    setRecentQueries([]);
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Ignore storage errors.
    }
  };

  const categories = [
    "All",
    "Pain relief",
    "Antibiotic",
    "Cold & flu",
    "Allergy",
    "Digestive",
    "Cardiac",
    "Diabetes",
    "Nutritional",
    "Rare & Orphan",
  ];

  const handleCategorySelect = (cat: string) => {
    setSelectedCategory(cat);
    const newParams = new URLSearchParams(searchParams);
    if (cat === "All") {
      newParams.delete("category");
    } else {
      newParams.set("category", cat);
    }
    setSearchParams(newParams);
  };

  const filteredMedicines = useMemo(() => {
    const q = urlQuery.trim().toLowerCase();
    return medicines.filter((m) => {
      const matchesQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.generic.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.uses.some((u) => u.toLowerCase().includes(q));

      const matchesCategory = selectedCategory === "All" || m.category === selectedCategory;
      const matchesRx =
        prescriptionType === "all" ||
        (prescriptionType === "rx" && m.prescriptionRequired) ||
        (prescriptionType === "otc" && !m.prescriptionRequired);

      return matchesQuery && matchesCategory && matchesRx;
    });
  }, [medicines, urlQuery, selectedCategory, prescriptionType]);

  useEffect(() => {
    if (filteredMedicines.length > 0) {
      const stillPresent = filteredMedicines.some((m) => m.id === focusedMedicineId);
      if (!stillPresent) {
        setFocusedMedicineId(filteredMedicines[0].id);
      }
    }
  }, [filteredMedicines, focusedMedicineId]);

  const currentMedicine: Medicine | undefined = useMemo(() => {
    return (
      filteredMedicines.find((m) => m.id === focusedMedicineId) ||
      filteredMedicines[0] ||
      medicines[0]
    );
  }, [filteredMedicines, focusedMedicineId, medicines]);

  const matchingPharmacies = useMemo(() => {
    if (!currentMedicine) return [];

    return pharmacies
      .map((p) => {
        const computedDist =
          p.lat != null && p.lng != null && userLocation
            ? haversineDistance(userLocation.lat, userLocation.lng, p.lat, p.lng)
            : p.distance;
        return {
          ...p,
          distance: computedDist,
          distanceText: userLocation && p.lat != null ? `${computedDist} km away` : p.area,
        };
      })
      .filter((p) => {
        if (userLocation && p.lat != null && p.distance != null && p.distance > maxDistance)
          return false;
        if (inStockOnly) {
          const stock = p.inventory?.[currentMedicine.id];
          if (!stock || stock.status !== "Available" || (stock.quantity ?? 0) <= 0) return false;
        }
        if (verifiedOnly) {
          const stock = p.inventory?.[currentMedicine.id];
          if (!stock || !stock.inventoryVerified || p.isDemo) return false;
        }
        if (open24Only) {
          if (!p.openStatus || !p.openStatus.includes("24")) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const stA = a.inventory?.[currentMedicine.id];
        const stB = b.inventory?.[currentMedicine.id];
        const priceA = stA?.price ?? Number.POSITIVE_INFINITY;
        const priceB = stB?.price ?? Number.POSITIVE_INFINITY;
        const distA = a.distance ?? Number.POSITIVE_INFINITY;
        const distB = b.distance ?? Number.POSITIVE_INFINITY;
        if (sortBy === "price") return priceA - priceB;
        if (sortBy === "distance") return distA - distB;
        if (sortBy === "freshness") {
          return (stA?.ageMinutes ?? Number.POSITIVE_INFINITY) - (stB?.ageMinutes ?? Number.POSITIVE_INFINITY);
        }
        if (sortBy === "availability") {
          return (stB?.quantity ?? -1) - (stA?.quantity ?? -1);
        }
        return distA - distB;
      });
  }, [maxDistance, inStockOnly, verifiedOnly, open24Only, sortBy, currentMedicine, pharmacies, userLocation]);

  useEffect(() => {
    if (viewMode !== "stores" || !currentMedicine) return;
    const controller = new AbortController();
    setLoadingComparison(true);
    setComparisonError(null);

    api
      .comparePharmacies(
        {
          medicineId: currentMedicine.id,
          lat: userLocation?.lat,
          lng: userLocation?.lng,
          maxDistance,
          sortBy,
          inStockOnly,
          verifiedOnly,
        },
        { signal: controller.signal }
      )
      .then((res) => {
        setComparisonData(res);
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        setComparisonError(
          err instanceof Error ? err.message : "Could not load smart comparison data."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingComparison(false);
        }
      });

    return () => controller.abort();
  }, [
    viewMode,
    currentMedicine?.id,
    userLocation?.lat,
    userLocation?.lng,
    maxDistance,
    sortBy,
    inStockOnly,
    verifiedOnly,
    pharmacies,
    comparisonRetryTick,
  ]);

  const handleResetFilters = () => {
    setSelectedCategory("All");
    setMaxDistance(25.0);
    setInStockOnly(false);
    setVerifiedOnly(false);
    setOpen24Only(false);
    setPrescriptionType("all");
    setSortBy("smart");
    setSearchParams(new URLSearchParams());
    if (filteredMedicines.length > 0) {
      setFocusedMedicineId(filteredMedicines[0].id);
    }
    addToast("Filters Reset", "Distance expanded to 25 km with all categories shown.", "info");
  };

  const handleAreaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaInput.trim()) return;

    try {
      setIsSearchingArea(true);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          areaInput.trim()
        )}&limit=1`
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          const targetLat = parseFloat(data[0].lat);
          const targetLng = parseFloat(data[0].lon);
          const friendlyName = data[0].display_name.split(",").slice(0, 2).join(",");
          await setUserCustomLocation({ lat: targetLat, lng: targetLng }, friendlyName);
          setAreaInput("");
          addToast(
            "Area Updated",
            `Now showing pharmacies around ${data[0].display_name.split(",")[0]}.`,
            "success"
          );
        } else {
          addToast(
            "Area Not Found",
            "Could not locate that neighborhood. Try another locality.",
            "error"
          );
        }
      }
    } catch {
      addToast("Geocoding Error", "Could not search area at this time.", "error");
    } finally {
      setIsSearchingArea(false);
    }
  };

  const comparisonItems = comparisonData?.items ?? [];

  const filtersBody = (
    <div className="space-y-5">
      <div>
        <div className="flex justify-between text-xs font-semibold text-navy-900 mb-2">
          <label htmlFor="distance-range">Maximum Distance</label>
          <span className="text-clinical-700 font-bold tabular-nums">{maxDistance} km</span>
        </div>
        <input
          id="distance-range"
          type="range"
          min="0.5"
          max="25.0"
          step="0.5"
          value={maxDistance}
          onChange={(e) => setMaxDistance(parseFloat(e.target.value))}
          className="w-full accent-clinical-700 cursor-pointer"
        />
        <div className="flex justify-between text-[11px] text-slate-500 mt-1 tabular-nums">
          <span>0.5 km</span>
          <span>10 km</span>
          <span>25 km</span>
        </div>
      </div>

      <fieldset className="space-y-2.5 text-xs pt-2 border-t border-slate-100">
        <legend className="font-bold text-navy-900 block mb-1">Store Availability</legend>
        <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 py-1">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => setInStockOnly(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 accent-clinical-700"
          />
          <span className="font-medium">In Stock Only</span>
        </label>

        <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 py-1">
          <input
            type="checkbox"
            checked={verifiedOnly}
            onChange={(e) => setVerifiedOnly(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 accent-clinical-700"
          />
          <span className="font-medium">Verified Stock Only</span>
        </label>

        <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 py-1">
          <input
            type="checkbox"
            checked={open24Only}
            onChange={(e) => setOpen24Only(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 accent-clinical-700"
          />
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Clock size={13} className="text-teal-600" aria-hidden="true" /> Open 24/7
          </span>
        </label>
      </fieldset>

      <div className="space-y-2 text-xs pt-2 border-t border-slate-100">
        <span className="font-bold text-navy-900 block">Prescription Requirement</span>
        <div className="grid grid-cols-3 gap-1 p-1 bg-surface-canvas border border-slate-200 rounded-xl text-center font-semibold">
          {(["all", "otc", "rx"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPrescriptionType(t)}
              aria-pressed={prescriptionType === t}
              className={`py-1.5 rounded-lg text-xs transition-colors ${
                prescriptionType === t
                  ? "bg-[#0F766E] text-white font-bold shadow-xs"
                  : "text-[#334155] hover:text-[#0F172A] hover:bg-white"
              }`}
            >
              {t.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-5">
      {/* Compact Directory Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-3 px-1">
        <div>
          <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
            Medicine &amp; Pharmacy Directory
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 mt-0.5 tracking-tight">
            Search &amp; Compare Pharmacy Stock
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Check store-level availability, flip cards for generic salts &amp; substitutes, and hold items for counter pickup.
          </p>
        </div>
        <Link to="/map" className="btn-outline btn-sm self-start md:self-auto shrink-0">
          <MapPin size={14} className="text-brand-600" aria-hidden="true" />
          <span>Interactive Store Map</span>
        </Link>
      </section>

      {/* Scroll Sentinel for Sticky Command Search Bar */}
      <div ref={commandSentinelRef} aria-hidden="true" className="h-px -mt-4" />

      {/* Elevated Sticky Frosted Command Search Bar */}
      <section
        data-scrolled={isCommandSticky ? "true" : "false"}
        aria-label="Medicine search and quick filters"
        className="surface-glass-dock sticky top-[5.25rem] z-[900] rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex-1 min-w-0 relative">
            <div onFocus={() => setCatalogAutoOpen(true)}>
              <SearchBox
                defaultValue={urlQuery}
                hideInternalDropdown
                placeholder="Search medicine (e.g. Paracetamol, Dolo 650), salt, or symptom..."
                onQueryChange={(val) => {
                  setCatalogAutoInput(val);
                  setCatalogAutoOpen(val.trim().length >= 2);
                }}
                onSearchSubmit={(q) => {
                  setCatalogAutoOpen(false);
                  setCatalogAutoInput(q);
                  applySearchQuery(q);
                }}
              />
            </div>

            {catalogAutoOpen && catalogAutoItems.length > 0 && (
              <div
                role="listbox"
                aria-label="Medicines in Catalog suggestions"
                className="absolute left-0 right-0 mt-1.5 z-[950] max-h-72 overflow-y-auto rounded-2xl bg-white border border-[#CBD5E1] shadow-xl divide-y divide-[#E2E8F0]"
              >
                <div className="px-3.5 py-2 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-bold text-[#475569]">
                  <span>Medicines in Catalog (Reference List)</span>
                  <button
                    type="button"
                    onClick={() => setCatalogAutoOpen(false)}
                    className="text-[#0F766E] hover:underline font-semibold"
                  >
                    Close
                  </button>
                </div>
                {catalogAutoItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    onClick={() => {
                      setCatalogAutoOpen(false);
                      applySearchQuery(item.brandName || item.name);
                      setViewMode("directory");
                    }}
                    className="w-full text-left px-3.5 py-2.5 bg-white hover:bg-[#F1F5F9] transition-colors flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-[#0F172A] truncate">
                        {item.brandName} {item.strength ? `· ${item.strength}` : ""}
                      </span>
                      <span className="block text-[11px] text-[#475569] truncate">
                        {item.genericSalt}
                        {item.manufacturer ? ` · ${item.manufacturer}` : ""}
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F4F1] text-[#115E59] border border-[#99F6E4]">
                      {item.source === "rxnorm"
                        ? "RxNorm"
                        : item.source === "openfda"
                        ? "OpenFDA"
                        : "Catalog"}
                    </span>
                  </button>
                ))}
                {catalogAutoLoading && (
                  <div className="px-3.5 py-2 text-[11px] text-[#64748B]">Searching catalog...</div>
                )}
                {catalogAutoDisclaimer && (
                  <div className="px-3.5 py-2 bg-[#F8FAFC] text-[10px] text-[#64748B]">
                    {catalogAutoDisclaimer}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Smooth Quick-Filter & Sort Pills */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              aria-pressed={inStockOnly}
              onClick={() => setInStockOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border transition-colors ${
                inStockOnly
                  ? "bg-[#047857] text-white border-[#065F46] shadow-contact-sm"
                  : "bg-white/90 text-ink-secondary border-slate-200/90 hover:border-brand-200 hover:text-navy-900"
              }`}
            >
              <CheckCircle2 size={13} aria-hidden="true" />
              <span>In Stock</span>
            </button>

            <button
              type="button"
              aria-pressed={open24Only}
              onClick={() => setOpen24Only((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border transition-colors ${
                open24Only
                  ? "bg-[#0F766E] text-white border-[#115E59] shadow-contact-sm"
                  : "bg-white text-[#334155] border-[#CBD5E1] hover:border-[#99F6E4] hover:text-[#0F172A]"
              }`}
            >
              <Clock size={13} aria-hidden="true" />
              <span>Open 24/7</span>
            </button>

            {/* Sliding layoutId Sort Indicator */}
            <div
              role="group"
              aria-label="Quick sort"
              className="inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] text-xs font-semibold"
            >
              {(
                [
                  { key: "smart", label: "Smart" },
                  { key: "distance", label: "Distance" },
                  { key: "price", label: "Price" },
                ] as const
              ).map((opt) => {
                const active = sortBy === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSortBy(opt.key)}
                    className={`relative px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                      active ? "text-white" : "text-ink-secondary hover:text-navy-900"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="search-sort-pill"
                        transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Active / Recent Query Chips */}
        {(urlQuery || recentQueries.length > 0) && (
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            {urlQuery && (
              <button
                type="button"
                onClick={() => applySearchQuery("")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-50 text-brand-800 border border-brand-200/80 font-semibold hover:bg-brand-100 transition-colors"
                aria-label={`Clear active search ${urlQuery}`}
              >
                <span>Query: &ldquo;{urlQuery}&rdquo;</span>
                <X size={11} aria-hidden="true" />
              </button>
            )}

            {recentQueries.length > 0 && (
              <>
                <span className="inline-flex items-center gap-1 text-ink-muted font-medium ml-1">
                  <History size={11} aria-hidden="true" /> Recent:
                </span>
                {recentQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => applySearchQuery(q)}
                    className="px-2.5 py-1 rounded-full bg-white/90 text-ink-secondary border border-slate-200/80 hover:border-brand-300 hover:text-navy-900 font-medium transition-colors"
                  >
                    {q}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearRecentQueries}
                  className="text-ink-muted hover:text-navy-900 font-semibold px-1.5 py-0.5 rounded transition-colors"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {/* Region Bar & Therapeutic Category Pills */}
      <section className="surface-elevated rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-ink-muted font-medium">Search Region:</span>
            <button
              type="button"
              onClick={() => detectLiveLocation(true)}
              disabled={isLocating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-navy-900 bg-brand-50 border border-brand-200/80 rounded-xl font-semibold hover:bg-brand-100/70 transition-colors"
            >
              <LocateFixed
                size={13}
                aria-hidden="true"
                className={`text-brand-700 ${isLocating ? "animate-spin" : ""}`}
              />
              <span>{isLocating ? "Locating..." : locationName}</span>
            </button>
          </div>

          <form onSubmit={handleAreaSubmit} className="flex items-center gap-2 w-full sm:w-auto">
            <label htmlFor="search-area-input" className="visually-hidden">
              Change search locality
            </label>
            <div className="relative flex-1 sm:w-64">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                id="search-area-input"
                type="text"
                placeholder="Change locality (e.g. Indiranagar)..."
                value={areaInput}
                onChange={(e) => setAreaInput(e.target.value)}
                className="w-full pl-8 pr-3 py-2 min-h-[38px] text-xs border border-[#CBD5E1] rounded-xl bg-white text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60 transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={isSearchingArea}
              className="btn-secondary btn-sm min-h-[38px] shrink-0"
            >
              {isSearchingArea ? "Finding..." : "Set Area"}
            </button>
          </form>
        </div>

        <div
          role="group"
          aria-label="Filter by therapeutic category"
          className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100"
        >
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => handleCategorySelect(cat)}
                className={`relative px-3.5 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? "text-white"
                    : "bg-surface-base text-ink-secondary hover:text-navy-900 hover:bg-surface-subtle border border-slate-200/70"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="search-category-pill"
                    transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-[#0F766E] shadow-contact-sm"
                  />
                )}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Sidebar & Mobile Collapsible Filters */}
        <aside className="lg:col-span-3 surface-elevated rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              aria-expanded={mobileFiltersOpen}
              className="flex items-center gap-2 font-bold text-sm text-navy-900 lg:cursor-default"
            >
              <SlidersHorizontal size={16} className="text-clinical-700" aria-hidden="true" />
              <span>Filter Results</span>
              <span className="lg:hidden text-slate-500">
                {mobileFiltersOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </span>
            </button>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-clinical-700 hover:underline inline-flex items-center gap-1 font-bold"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset
            </button>
          </div>

          <div className={`${mobileFiltersOpen ? "block" : "hidden"} lg:block`}>
            {filtersBody}
          </div>
        </aside>

        {/* Results Column */}
        <div className="lg:col-span-9 space-y-5">
          {/* Toolbar */}
          <div className="med-card p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-slate-600 font-medium">
                Showing <strong className="text-navy-900 tabular-nums">{filteredMedicines.length}</strong>{" "}
                medicines{urlQuery && <> for &ldquo;<strong>{urlQuery}</strong>&rdquo;</>}
              </span>

              <div className="inline-flex items-center rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    viewMode === "list"
                      ? "text-white"
                      : "text-ink-secondary hover:text-navy-900"
                  }`}
                >
                  {viewMode === "list" && (
                    <motion.span
                      layoutId="search-view-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <LayoutGrid size={13} aria-hidden="true" />
                    <span>Catalog ({filteredMedicines.length})</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("stores")}
                  aria-pressed={viewMode === "stores"}
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    viewMode === "stores"
                      ? "text-white"
                      : "text-ink-secondary hover:text-navy-900"
                  }`}
                >
                  {viewMode === "stores" && (
                    <motion.span
                      layoutId="search-view-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Store size={13} aria-hidden="true" />
                    <span>Compare Stores {currentMedicine ? `(${currentMedicine.name})` : ""}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("directory");
                    setDirectoryPage(1);
                  }}
                  aria-pressed={viewMode === "directory"}
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    viewMode === "directory"
                      ? "text-white"
                      : "text-ink-secondary hover:text-navy-900"
                  }`}
                >
                  {viewMode === "directory" && (
                    <motion.span
                      layoutId="search-view-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Pill size={13} aria-hidden="true" />
                    <span>A–Z Directory</span>
                  </span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sort-select" className="text-slate-500 font-semibold shrink-0">
                Sort Preference:
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ComparisonSort)}
                className="px-3 py-1.5 min-h-[36px] bg-surface-canvas border border-slate-300 rounded-xl text-xs text-navy-900 font-semibold focus:outline-none focus:border-clinical-600"
              >
                <option value="smart">Smart Overall Score</option>
                <option value="price">Lowest Counter Price</option>
                <option value="distance">Nearest Distance</option>
                <option value="freshness">Freshest Stock Update</option>
                <option value="availability">Highest Stock Quantity</option>
              </select>
            </div>
          </div>

          {pharmaciesError && viewMode === "stores" && (
            <ErrorState
              title="Store Inventory Refresh Failed"
              message={pharmaciesError}
              onRetry={() => refreshData()}
            />
          )}

          {viewMode === "directory" ? (
            <section aria-label="All Medicines A to Z Directory" className="space-y-4">
              {/* A-Z Letter Bar */}
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 flex items-center gap-1 overflow-x-auto">
                {["All", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((ch) => {
                  const active = directoryLetter === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setDirectoryLetter(ch);
                        setDirectoryPage(1);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-colors ${
                        active
                          ? "bg-[#0F766E] text-white"
                          : "bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0] hover:bg-[#E6F4F1] hover:text-[#115E59]"
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] px-3.5 py-2.5 text-[11px] text-[#1E40AF]">
                <strong>Active-ingredient reference only.</strong> Catalog entries do not indicate live pharmacy stock. Always verify exact formulation, strength, and dosage with a licensed pharmacist or doctor.
              </div>

              {loadingDirectory ? (
                <CardSkeletonGrid count={4} columns="grid-cols-1 md:grid-cols-2" variant="catalog" />
              ) : !directoryData || directoryData.items.length === 0 ? (
                <EmptyState
                  icon={<Pill size={24} aria-hidden="true" />}
                  title="No Catalog Entries Found"
                  description="Try choosing another letter or clearing your active search query."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {directoryData.items.map((item) => (
                      <article
                        key={item.id}
                        className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-extrabold text-[#0F172A] leading-snug">
                              {item.brandName}
                              {item.strength ? (
                                <span className="font-semibold text-[#475569]"> · {item.strength}</span>
                              ) : null}
                            </h3>
                            <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F4F1] text-[#115E59] border border-[#99F6E4]">
                              {item.source === "rxnorm"
                                ? "RxNorm"
                                : item.source === "openfda"
                                ? "OpenFDA"
                                : item.source === "dataset_import"
                                ? "Imported"
                                : item.source === "pharmacy_submitted"
                                ? "Custom"
                                : "Catalog"}
                            </span>
                          </div>
                          <p className="text-xs text-[#475569]">{item.genericSalt}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {[
                              item.form,
                              item.packSize,
                              item.manufacturer,
                              item.category,
                              (item.mrpINR ?? 0) > 0 ? `MRP ₹${item.mrpINR}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 pt-2 border-t border-[#F1F5F9] flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              applySearchQuery(item.brandName);
                              setFocusedMedicineId(item.id);
                              setViewMode("stores");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold transition-colors"
                          >
                            <MapPin size={12} aria-hidden="true" />
                            Check Nearby Stock
                          </button>
                          <Link
                            to={`/medicine/${encodeURIComponent(item.id)}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] text-[#0F172A] text-xs font-semibold transition-colors"
                          >
                            Salt Alternatives
                            <ArrowRight size={12} aria-hidden="true" />
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Pagination */}
                  <div className="flex items-center justify-between gap-2 bg-white border border-[#E2E8F0] rounded-2xl px-4 py-3 text-xs">
                    <span className="text-[#475569] font-medium">
                      Page <strong className="text-[#0F172A]">{directoryData.pagination.page}</strong> of{" "}
                      <strong className="text-[#0F172A]">{directoryData.pagination.totalPages}</strong> (
                      {directoryData.pagination.total} medicines)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={directoryPage <= 1}
                        onClick={() => setDirectoryPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg bg-[#F1F5F9] border border-[#CBD5E1] text-[#0F172A] font-semibold disabled:opacity-50"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={!directoryData.pagination.hasMore}
                        onClick={() => setDirectoryPage((p) => p + 1)}
                        className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white font-semibold disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          ) : loadingMedicines && medicines.length === 0 ? (
            <CardSkeletonGrid
              count={4}
              columns="grid-cols-1 md:grid-cols-2"
              variant="catalog"
              showColdStartHint
            />
          ) : medicinesError && medicines.length === 0 ? (
            <ErrorState
              title="Unable to Load Medicine Catalog"
              message={medicinesError}
              onRetry={() => refreshData()}
            />
          ) : loadingPharmacies && viewMode === "stores" && pharmacies.length === 0 ? (
            <CardSkeletonGrid
              count={3}
              columns="grid-cols-1"
              variant="store"
              showColdStartHint
            />
          ) : filteredMedicines.length === 0 ? (
            <EmptyState
              icon={<Pill size={24} aria-hidden="true" />}
              title="No Medicines Match These Filters"
              description="Adjust your search query, therapeutic category, or Rx filter to see more catalog entries."
              action={
                <button type="button" onClick={handleResetFilters} className="btn-primary btn-sm">
                  <RotateCcw size={13} aria-hidden="true" /> Reset All Filters
                </button>
              }
            />
          ) : viewMode === "list" ? (
            /* CATALOG 3D FLIP MEDICINE CARDS (capped stagger ~40ms) */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredMedicines.map((med, idx) => (
                <motion.div
                  key={med.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.28,
                    delay: prefersReducedMotion ? 0 : Math.min(idx * 0.04, 0.28),
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="h-full"
                >
                  <MedicineFlipCard
                    medicine={med}
                    allMedicines={medicines}
                    pharmacies={pharmacies}
                    saved={isMedicineSaved(med.id)}
                    onToggleSave={toggleSaveMedicine}
                    onCompareStores={(medicineId) => {
                      setFocusedMedicineId(medicineId);
                      setViewMode("stores");
                    }}
                  />
                </motion.div>
              ))}
            </div>
          ) : (
            /* STORE COMPARISON & PHARMACY RESULTS VIEW */
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3 bg-clinical-50 border border-clinical-100 rounded-2xl px-4 py-3 text-xs flex-wrap">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className="inline-flex items-center gap-1.5 text-clinical-700 hover:text-navy-900 font-bold"
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Back to Catalog ({filteredMedicines.length} medicines)</span>
                </button>
                <span className="text-slate-700">
                  Comparing stores near <strong className="text-navy-900">{locationName}</strong>
                </span>
              </div>

              {/* Quick Switch Medicine Strip */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-navy-900 block">
                  Select Medicine to Compare ({filteredMedicines.length})
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-2">
                  {filteredMedicines.map((med) => {
                    const isSelected = med.id === currentMedicine?.id;
                    return (
                      <button
                        key={med.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setFocusedMedicineId(med.id)}
                        className={`px-3.5 py-2 rounded-xl text-left border transition-all shrink-0 text-xs ${
                          isSelected
                            ? "border-[#115E59] bg-[#0F766E] text-white shadow-sm"
                            : "border-[#CBD5E1] bg-white text-[#334155] hover:border-[#0F766E]"
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1.5">
                          <span>{med.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                              isSelected
                                ? "bg-white/15 text-white"
                                : med.prescriptionRequired
                                ? "bg-rose-50 text-rose-800"
                                : "bg-clinical-50 text-clinical-700"
                            }`}
                          >
                            {med.prescriptionRequired ? "Rx" : "OTC"}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            isSelected ? "text-[#E6F4F1]" : "text-[#64748B]"
                          }`}
                        >
                          {med.generic} · ₹{med.basePrice}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Focused Medicine Summary Card */}
              {currentMedicine && (
                <section className="med-card space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <span className="text-[11px] font-semibold text-navy-900 bg-surface-canvas px-2.5 py-0.5 rounded-full border border-slate-200">
                          {currentMedicine.category}
                        </span>
                        <RxBadge prescriptionRequired={currentMedicine.prescriptionRequired} />
                      </div>
                      <h2 className="text-xl font-extrabold text-navy-900">
                        {currentMedicine.name}
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Salt: <strong className="text-navy-900">{currentMedicine.generic}</strong> (
                        {currentMedicine.strength}) · {currentMedicine.form}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to={`/medicine/${currentMedicine.id}`}
                        className="btn-secondary btn-sm"
                      >
                        Clinical Details <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => toggleSaveMedicine(currentMedicine.id)}
                        aria-pressed={isMedicineSaved(currentMedicine.id)}
                        className="btn-outline btn-sm"
                      >
                        <Heart
                          size={14}
                          aria-hidden="true"
                          className={
                            isMedicineSaved(currentMedicine.id)
                              ? "text-rose-600 fill-rose-600"
                              : ""
                          }
                        />
                        <span>{isMedicineSaved(currentMedicine.id) ? "Saved" : "Save"}</span>
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {currentMedicine.description}
                  </p>

                  <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-950">
                    <div className="flex items-center gap-2">
                      <TrendingDown size={16} className="text-emerald-700 shrink-0" aria-hidden="true" />
                      <span>
                        <strong>Generic Bio-Equivalent:</strong> Generic{" "}
                        <strong>{currentMedicine.generic}</strong> is typically ~55% lower at Jan
                        Aushadhi counters (est. ₹
                        {Math.max(10, Math.round(currentMedicine.basePrice * 0.45))}).
                      </span>
                    </div>
                    <span className="text-[11px] font-bold bg-emerald-100 text-emerald-900 px-2.5 py-0.5 rounded-full self-start sm:self-center shrink-0">
                      Generic Option
                    </span>
                  </div>
                </section>
              )}

              {/* Smart Side-by-Side Comparison Matrix */}
              {currentMedicine && (
                <section className="med-card p-0 overflow-hidden">
                  <div className="px-5 py-3.5 bg-surface-canvas border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="text-sm font-extrabold text-navy-900">
                        Smart Pharmacy Comparison ({comparisonItems.length})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Ranked by{" "}
                        <strong className="text-navy-900">
                          {sortBy === "smart"
                            ? "Price + Distance + Freshness"
                            : sortBy}
                        </strong>
                        {comparisonData?.lowestPrice != null && (
                          <> · Lowest Price: ₹{comparisonData.lowestPrice}</>
                        )}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-full tabular-nums">
                      {comparisonData?.inStockCount ?? 0} in stock
                    </span>
                  </div>

                  {loadingComparison ? (
                    <div className="p-5">
                      <CardSkeletonGrid
                        count={2}
                        columns="grid-cols-1"
                        variant="store"
                        showColdStartHint
                      />
                    </div>
                  ) : comparisonError ? (
                    <div className="p-4">
                      <ErrorState
                        title="Smart Comparison Failed"
                        message={comparisonError}
                        onRetry={() => setComparisonRetryTick((n) => n + 1)}
                      />
                    </div>
                  ) : comparisonItems.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No stores match your comparison filters for {currentMedicine.name}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <caption className="visually-hidden">
                          Smart comparison of price, distance, availability, and freshness for{" "}
                          {currentMedicine.name}
                        </caption>
                        <thead className="bg-white border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                          <tr>
                            <th scope="col" className="py-3 px-4">Pharmacy</th>
                            <th scope="col" className="py-3 px-3">Verification</th>
                            <th scope="col" className="py-3 px-3">Distance</th>
                            <th scope="col" className="py-3 px-3">Availability</th>
                            <th scope="col" className="py-3 px-3">Freshness &amp; Source</th>
                            <th scope="col" className="py-3 px-3">Counter Price</th>
                            <th scope="col" className="py-3 px-4 text-right">Hold</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {comparisonItems.map((item) => {
                            const matchedPharmacy = pharmacies.find((p) => p.id === item.pharmacyId);
                            return (
                              <tr
                                key={item.pharmacyId}
                                className="hover:bg-surface-canvas/70 transition-colors"
                              >
                                <th scope="row" className="py-3.5 px-4 font-bold text-navy-900">
                                  <span className="block">{item.pharmacyName}</span>
                                  <span className="block text-[11px] text-slate-500 font-normal">
                                    {item.area}
                                  </span>
                                  {item.highlights.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {item.highlights.map((h) => (
                                        <Badge key={h} tone={h === "Lowest Price" ? "teal" : "blue"}>
                                          {h}
                                        </Badge>
                                      ))}
                                    </div>
                                  )}
                                </th>
                                <td className="py-3.5 px-3">
                                  {matchedPharmacy ? (
                                    <VerificationBadge pharmacy={matchedPharmacy} />
                                  ) : (
                                    <span className="text-slate-500">{item.verificationStatus}</span>
                                  )}
                                </td>
                                <td className="py-3.5 px-3 text-slate-700 font-semibold tabular-nums">
                                  {item.distanceText || item.area}
                                </td>
                                <td className="py-3.5 px-3">
                                  <StockStatusBadge
                                    stock={item.stock}
                                    pharmacySource={item.dataSource}
                                  />
                                </td>
                                <td className="py-3.5 px-3 space-y-1">
                                  <FreshnessBadge stock={item.stock} />
                                  <span className="block text-[10px] text-slate-500">
                                    {item.updateSourceLabel}
                                  </span>
                                </td>
                                <td className="py-3.5 px-3 font-extrabold text-navy-900 tabular-nums">
                                  {item.price != null ? `₹${item.price}` : "Unavailable"}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <button
                                    type="button"
                                    disabled={!item.canReserve || !matchedPharmacy}
                                    onClick={() =>
                                      matchedPharmacy &&
                                      openReservationModal(currentMedicine, matchedPharmacy)
                                    }
                                    className="btn-primary btn-sm"
                                  >
                                    {item.canReserve ? "Reserve" : "Unavailable"}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* Full Pharmacy Cards List */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-navy-900">
                    All Nearby Stores for {currentMedicine?.name}
                  </h3>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {matchingPharmacies.length}{" "}
                    {matchingPharmacies.length === 1 ? "store" : "stores"} within {maxDistance} km
                  </span>
                </div>

                {matchingPharmacies.length === 0 ? (
                  <EmptyState
                    icon={<MapPin size={24} aria-hidden="true" />}
                    title={`No Pharmacies Found Within ${maxDistance} km`}
                    description={`No listed stores around ${locationName} matched your active radius or availability filters.`}
                    action={
                      <>
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="btn-primary btn-sm"
                        >
                          <RotateCcw size={13} aria-hidden="true" /> Reset Filters (25 km)
                        </button>
                        <button
                          type="button"
                          onClick={() => detectLiveLocation(true)}
                          disabled={isLocating}
                          className="btn-secondary btn-sm"
                        >
                          <LocateFixed
                            size={13}
                            aria-hidden="true"
                            className={isLocating ? "animate-spin" : ""}
                          />
                          {isLocating ? "Locating..." : "Detect GPS"}
                        </button>
                        <Link to="/map" className="btn-outline btn-sm">
                          <MapPin size={13} aria-hidden="true" /> Open Map
                        </Link>
                      </>
                    }
                  />
                ) : (
                  <div className="space-y-3">
                    {matchingPharmacies.map((pharmacy, index) => (
                      <motion.div
                        key={pharmacy.id}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.26,
                          delay: prefersReducedMotion ? 0 : Math.min(index * 0.04, 0.28),
                          ease: [0.22, 1, 0.36, 1],
                        }}
                      >
                        <PharmacyCard
                          pharmacy={pharmacy}
                          medicine={currentMedicine}
                          bestMatch={index === 0 && sortBy === "smart"}
                        />
                      </motion.div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </main>
  );
};
