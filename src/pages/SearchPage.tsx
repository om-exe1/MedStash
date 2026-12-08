import React, { useState, useMemo, useEffect } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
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
} from "lucide-react";
import { SearchBox } from "../components/SearchBox";
import { PharmacyCard } from "../components/PharmacyCard";
import { Medicine, ComparisonSort, PharmacyComparisonResponse } from "../types/domain";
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

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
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
  const [viewMode, setViewMode] = useState<"list" | "stores">("list");
  const [areaInput, setAreaInput] = useState<string>("");
  const [isSearchingArea, setIsSearchingArea] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const [focusedMedicineId, setFocusedMedicineId] = useState<string>("");
  const [comparisonData, setComparisonData] = useState<PharmacyComparisonResponse | null>(null);
  const [loadingComparison, setLoadingComparison] = useState<boolean>(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCategory(urlCategory);
  }, [urlCategory]);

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
                  ? "bg-navy-900 text-white font-bold shadow-xs"
                  : "text-slate-600 hover:text-navy-900"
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
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Search Header Banner */}
      <section className="med-section-panel space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
              Medicine &amp; Pharmacy Directory
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 mt-0.5">
              Search &amp; Compare Pharmacy Stock
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Check store-level availability, verify source provenance, and hold items for counter pickup.
            </p>
          </div>
          <Link to="/map" className="btn-outline btn-sm self-start md:self-auto">
            <MapPin size={14} className="text-teal-600" aria-hidden="true" />
            <span>Interactive Store Map</span>
          </Link>
        </div>

        <div className="max-w-3xl">
          <SearchBox
            defaultValue={urlQuery}
            placeholder="Search medicine (e.g. Paracetamol, Dolo 650, Soliris), salt, or symptom..."
            onSearchSubmit={(q) => {
              const newParams = new URLSearchParams(searchParams);
              if (q) newParams.set("q", q);
              else newParams.delete("q");
              setSearchParams(newParams);
            }}
          />
        </div>

        {/* Region Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-500 font-medium">Search Region:</span>
            <button
              type="button"
              onClick={() => detectLiveLocation(true)}
              disabled={isLocating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-navy-900 bg-teal-50 border border-teal-200 rounded-xl font-semibold hover:bg-teal-100/70 transition-colors"
            >
              <LocateFixed
                size={13}
                aria-hidden="true"
                className={`text-teal-700 ${isLocating ? "animate-spin" : ""}`}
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
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="search-area-input"
                type="text"
                placeholder="Change locality (e.g. Indiranagar)..."
                value={areaInput}
                onChange={(e) => setAreaInput(e.target.value)}
                className="w-full pl-8 pr-3 py-2 min-h-[38px] text-xs border border-slate-300 rounded-xl bg-surface-canvas focus:bg-white focus:outline-none focus:border-clinical-600"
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

        {/* Category Filter Chips */}
        <div
          role="group"
          aria-label="Filter by therapeutic category"
          className="flex flex-wrap items-center gap-1.5 pb-1"
        >
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={selectedCategory === cat}
              onClick={() => handleCategorySelect(cat)}
              className={`px-3.5 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? "bg-navy-900 text-white shadow-xs"
                  : "bg-surface-canvas text-slate-600 hover:text-navy-900 hover:bg-surface-subtle border border-slate-200/70"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Sidebar & Mobile Collapsible Filters */}
        <aside className="lg:col-span-3 med-card p-5 space-y-4 lg:sticky lg:top-20">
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

              <div className="inline-flex items-center rounded-xl bg-surface-canvas border border-slate-200 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    viewMode === "list"
                      ? "bg-navy-900 text-white shadow-xs"
                      : "text-slate-600 hover:text-navy-900"
                  }`}
                >
                  <LayoutGrid size={13} aria-hidden="true" />
                  <span>Catalog ({filteredMedicines.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("stores")}
                  aria-pressed={viewMode === "stores"}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    viewMode === "stores"
                      ? "bg-navy-900 text-white shadow-xs"
                      : "text-slate-600 hover:text-navy-900"
                  }`}
                >
                  <Store size={13} aria-hidden="true" />
                  <span>Compare Stores {currentMedicine ? `(${currentMedicine.name})` : ""}</span>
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

          {loadingMedicines && medicines.length === 0 ? (
            <CardSkeletonGrid count={4} columns="grid-cols-1 md:grid-cols-2" />
          ) : medicinesError && medicines.length === 0 ? (
            <ErrorState
              title="Unable to Load Medicine Catalog"
              message={medicinesError}
              onRetry={() => refreshData()}
            />
          ) : loadingPharmacies && viewMode === "stores" && pharmacies.length === 0 ? (
            <CardSkeletonGrid count={3} columns="grid-cols-1" />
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
            /* CATALOG MEDICINE CARDS */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredMedicines.map((med) => {
                const stockStoresCount = pharmacies.filter((p) => {
                  const st = p.inventory?.[med.id];
                  return Boolean(
                    st &&
                      st.status !== "Out of stock" &&
                      st.status !== "Unknown" &&
                      (st.quantity ?? 0) > 0
                  );
                }).length;
                const saved = isMedicineSaved(med.id);

                return (
                  <article
                    key={med.id}
                    className="med-card-interactive flex flex-col justify-between space-y-4 group"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-navy-900 bg-surface-canvas px-2.5 py-0.5 rounded-full border border-slate-200">
                            {med.category}
                          </span>
                          <span className="text-[11px] font-semibold text-clinical-700 bg-clinical-50 px-2.5 py-0.5 rounded-full border border-clinical-100">
                            {med.form}
                          </span>
                          <RxBadge prescriptionRequired={med.prescriptionRequired} />
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSaveMedicine(med.id)}
                          aria-pressed={saved}
                          aria-label={saved ? `Remove ${med.name} from saved` : `Save ${med.name}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        >
                          <Heart
                            size={16}
                            aria-hidden="true"
                            className={saved ? "text-rose-600 fill-rose-600" : ""}
                          />
                        </button>
                      </div>

                      <div>
                        <h2 className="text-base font-extrabold text-navy-900 group-hover:text-clinical-700 transition-colors">
                          <Link to={`/medicine/${med.id}`}>{med.name}</Link>
                        </h2>
                        <p className="text-xs text-slate-500 font-semibold mt-0.5">
                          {med.generic} · {med.strength}
                        </p>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {med.description}
                      </p>

                      {med.uses && med.uses.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {med.uses.slice(0, 3).map((use, uIdx) => (
                            <span
                              key={uIdx}
                              className="text-[11px] bg-surface-canvas text-slate-600 px-2 py-0.5 rounded-md border border-slate-200/80"
                            >
                              {use}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-sm font-extrabold text-navy-900 tabular-nums block">
                          From ₹{med.basePrice}
                        </span>
                        <span className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span
                            aria-hidden="true"
                            className={`w-2 h-2 rounded-full ${
                              stockStoresCount > 0 ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          {stockStoresCount > 0
                            ? `${stockStoresCount} local ${
                                stockStoresCount === 1 ? "store" : "stores"
                              } in stock`
                            : "No active stock listed"}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <Link to={`/medicine/${med.id}`} className="btn-outline btn-sm">
                          Clinical Info
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedMedicineId(med.id);
                            setViewMode("stores");
                          }}
                          className="btn-primary btn-sm"
                        >
                          <Store size={13} aria-hidden="true" /> Compare Stores
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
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
                            ? "border-navy-900 bg-navy-900 text-white shadow-sm"
                            : "border-slate-200 bg-white text-slate-700 hover:border-clinical-300"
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
                            isSelected ? "text-slate-300" : "text-slate-500"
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
                      <CardSkeletonGrid count={2} columns="grid-cols-1 sm:grid-cols-2" />
                    </div>
                  ) : comparisonError ? (
                    <div className="p-4">
                      <ErrorState
                        title="Smart Comparison Failed"
                        message={comparisonError}
                        onRetry={() => setFocusedMedicineId(currentMedicine.id)}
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
                      <PharmacyCard
                        key={pharmacy.id}
                        pharmacy={pharmacy}
                        medicine={currentMedicine}
                        bestMatch={index === 0 && sortBy === "smart"}
                      />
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
