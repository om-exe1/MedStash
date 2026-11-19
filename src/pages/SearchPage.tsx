import React, { useState, useMemo, useEffect } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import {
  RotateCcw,
  SlidersHorizontal,
  Pill,
  Heart,
  ArrowRight,
  AlertCircle,
  MapPin,
  LocateFixed,
  LayoutGrid,
  Store,
  CheckCircle2,
  Clock,
  Search,
  Sparkles,
  TrendingDown
} from "lucide-react";
import { SearchBox } from "../components/SearchBox";
import { PharmacyCard } from "../components/PharmacyCard";
import { Medicine, Pharmacy } from "../data/mockData";
import { useApp } from "../context/AppContext";
import { haversineDistance } from "../services/api";

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    medicines,
    pharmacies,
    isMedicineSaved,
    toggleSaveMedicine,
    addToast,
    userLocation,
    locationName,
    isLocating,
    detectLiveLocation,
    setUserCustomLocation
  } = useApp();

  const urlQuery = searchParams.get("q") || "";
  const urlCategory = searchParams.get("category") || "All";

  // Filter states
  const [selectedCategory, setSelectedCategory] = useState<string>(urlCategory);
  const [maxDistance, setMaxDistance] = useState<number>(25.0);
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [open24Only, setOpen24Only] = useState<boolean>(false);
  const [prescriptionType, setPrescriptionType] = useState<"all" | "otc" | "rx">("all");
  const [sortBy, setSortBy] = useState<"best" | "price" | "distance" | "rating">("best");
  const [viewMode, setViewMode] = useState<"list" | "stores">("list");
  const [areaInput, setAreaInput] = useState<string>("");
  const [isSearchingArea, setIsSearchingArea] = useState<boolean>(false);

  // Keep state synced with URL changes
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
    "Endocrine",
    "Nutritional",
    "Respiratory",
    "Neurology",
    "Oncology",
    "Immunology",
    "Rare & Orphan"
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

  // Filtered medicines
  const filteredMedicines = useMemo(() => {
    const q = urlQuery.trim().toLowerCase();
    const result = medicines.filter((m) => {
      const matchesQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.generic.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.uses.some((u) => u.toLowerCase().includes(q));

      const matchesCat =
        selectedCategory === "All" || m.category.toLowerCase() === selectedCategory.toLowerCase();

      const matchesRx =
        prescriptionType === "all" ||
        (prescriptionType === "otc" && !m.prescriptionRequired) ||
        (prescriptionType === "rx" && m.prescriptionRequired);

      return matchesQuery && matchesCat && matchesRx;
    });

    return result.sort((a, b) => {
      if (sortBy === "price") return a.basePrice - b.basePrice;
      if (sortBy === "rating") return (b.popular ? 1 : 0) - (a.popular ? 1 : 0);
      return (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || a.name.localeCompare(b.name);
    });
  }, [medicines, urlQuery, selectedCategory, prescriptionType, sortBy]);

  // Focused medicine
  const [focusedMedicineId, setFocusedMedicineId] = useState<string | null>(null);

  useEffect(() => {
    if (filteredMedicines.length > 0) {
      if (!focusedMedicineId || !filteredMedicines.some((m) => m.id === focusedMedicineId)) {
        setFocusedMedicineId(filteredMedicines[0].id);
      }
    } else {
      setFocusedMedicineId(null);
    }
  }, [filteredMedicines, focusedMedicineId]);

  const currentMedicine = medicines.find((m) => m.id === focusedMedicineId) || filteredMedicines[0] || medicines[0];

  // Matching pharmacies offering this medicine
  const matchingPharmacies = useMemo(() => {
    if (!currentMedicine) return [];
    return pharmacies
      .map((p) => {
        const computedDist =
          p.lat && p.lng && userLocation
            ? haversineDistance(userLocation.lat, userLocation.lng, p.lat, p.lng)
            : p.distance || 0.8;
        return {
          ...p,
          distance: computedDist,
          distanceText: `${computedDist} km away`
        };
      })
      .filter((p) => {
        if (p.distance > maxDistance) return false;
        if (inStockOnly) {
          const stock = p.inventory?.[currentMedicine.id];
          if (!stock || stock.status !== "Available") return false;
        }
        if (open24Only) {
          if (!p.openStatus.includes("24")) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const priceA = a.inventory?.[currentMedicine.id]?.price ?? currentMedicine.basePrice;
        const priceB = b.inventory?.[currentMedicine.id]?.price ?? currentMedicine.basePrice;
        if (sortBy === "price") return priceA - priceB;
        if (sortBy === "distance") return a.distance - b.distance;
        if (sortBy === "rating") return b.rating - a.rating;
        return a.distance - b.distance;
      });
  }, [maxDistance, inStockOnly, open24Only, sortBy, currentMedicine, pharmacies, userLocation]);

  const handleResetFilters = () => {
    setSelectedCategory("All");
    setMaxDistance(25.0);
    setInStockOnly(false);
    setOpen24Only(false);
    setPrescriptionType("all");
    setSortBy("best");
    setSearchParams(new URLSearchParams());
    if (filteredMedicines.length > 0) {
      setFocusedMedicineId(filteredMedicines[0].id);
    }
    addToast("Filters Reset", "Search distance set to 25 km, showing all available medicines.", "info");
  };

  // Change search locality by text
  const handleAreaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaInput.trim()) return;

    try {
      setIsSearchingArea(true);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(areaInput.trim())}&limit=1`
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          const targetLat = parseFloat(data[0].lat);
          const targetLng = parseFloat(data[0].lon);
          const friendlyName = data[0].display_name.split(",").slice(0, 2).join(",");
          setUserCustomLocation({ lat: targetLat, lng: targetLng }, friendlyName);
          setAreaInput("");
          addToast("Area Updated", `Now showing pharmacies around ${data[0].display_name.split(",")[0]}.`, "success");
        } else {
          addToast("Area Not Found", "Could not locate that neighborhood. Try another locality.", "error");
        }
      }
    } catch {
      addToast("Geocoding Error", "Could not search area at this time.", "error");
    } finally {
      setIsSearchingArea(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Search Header Banner */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div>
          <span className="text-xs font-semibold text-teal-700 uppercase tracking-wider block">
            Medicine Search
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Find & Compare Medicine Stocks
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Check local pharmacy availability, retail prices, and reserve online.
          </p>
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

        {/* Live Area Selector Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-gray-100 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-gray-500">Search Region:</span>
            <button
              type="button"
              onClick={() => detectLiveLocation(true)}
              disabled={isLocating}
              className="flex items-center gap-1.5 px-2.5 py-1 text-teal-800 bg-teal-50 border border-teal-200 rounded-lg font-semibold hover:bg-teal-100 transition-colors"
              title="Click to re-detect your live location via GPS"
            >
              <LocateFixed size={13} className={`text-teal-600 ${isLocating ? "animate-spin" : ""}`} />
              <span>{isLocating ? "Locating..." : locationName}</span>
              <span className="text-[10px] text-teal-700 bg-teal-200/60 px-1 py-0.2 rounded font-bold">
                Live
              </span>
            </button>
          </div>

          <form onSubmit={handleAreaSubmit} className="relative flex items-center">
            <input
              type="text"
              placeholder="Change area (e.g. Indiranagar, Mumbai)..."
              value={areaInput}
              onChange={(e) => setAreaInput(e.target.value)}
              className="pl-7 pr-16 py-1.5 text-xs border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-teal-500 w-full sm:w-60"
            />
            <Search size={13} className="absolute left-2 text-gray-400" />
            <button
              type="submit"
              disabled={isSearchingArea}
              className="absolute right-1 px-2 py-0.5 text-[11px] font-semibold bg-teal-600 text-white rounded hover:bg-teal-700 disabled:opacity-50"
            >
              {isSearchingArea ? "..." : "Change"}
            </button>
          </form>
        </div>

        {/* Category Pills Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleCategorySelect(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? "bg-teal-600 text-white font-semibold"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Main Grid: Sidebar Filters + Results */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar Filters */}
        <aside className="lg:col-span-3 bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div className="flex items-center gap-1.5 font-bold text-sm text-gray-900">
              <SlidersHorizontal size={16} className="text-teal-600" />
              <span>Filter Results</span>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-teal-600 hover:underline flex items-center gap-1 font-semibold"
              title="Reset all filters to default"
            >
              <RotateCcw size={11} /> Reset
            </button>
          </div>

          {/* Maximum Distance Slider */}
          <div>
            <div className="flex justify-between text-xs font-semibold text-gray-700 mb-1.5">
              <span>Max Distance</span>
              <span className="text-teal-700 font-bold">{maxDistance} km</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="25.0"
              step="0.5"
              value={maxDistance}
              onChange={(e) => setMaxDistance(parseFloat(e.target.value))}
              className="w-full accent-teal-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-gray-400 mt-1">
              <span>0.5 km</span>
              <span>10 km</span>
              <span>25 km</span>
            </div>
          </div>

          {/* Stock Filter Checkbox */}
          <div className="space-y-2 text-xs">
            <span className="font-semibold text-gray-700 block">Availability</span>
            <label className="flex items-center gap-2 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="rounded text-teal-600 focus:ring-teal-500 accent-teal-600"
              />
              <span>In Stock Only</span>
            </label>

            {/* Night SOS Emergency Filter */}
            <label className="flex items-center gap-2 cursor-pointer text-gray-700 pt-1">
              <input
                type="checkbox"
                checked={open24Only}
                onChange={(e) => setOpen24Only(e.target.checked)}
                className="rounded text-teal-600 focus:ring-teal-500 accent-teal-600"
              />
              <span className="flex items-center gap-1">
                <Clock size={12} className="text-teal-600" /> Open 24/7 (Night SOS)
              </span>
            </label>
          </div>

          {/* Prescription Type */}
          <div className="space-y-2 text-xs">
            <span className="font-semibold text-gray-700 block">Prescription Required</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 rounded-lg text-center font-medium">
              {(["all", "otc", "rx"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPrescriptionType(t)}
                  className={`py-1 rounded text-xs transition-colors ${
                    prescriptionType === t
                      ? "bg-white text-gray-900 font-bold shadow-xs"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                >
                  {t.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Results Area */}
        <div className="lg:col-span-9 space-y-6">
          {/* Results Toolbar with View Mode & Sort */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-gray-200 rounded-xl px-4 py-3 shadow-sm text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-gray-600">
                Showing <strong className="text-gray-900">{filteredMedicines.length}</strong> medicines
                {urlQuery && <span> for "<strong>{urlQuery}</strong>"</span>}
              </span>

              {/* View Switcher Pills */}
              <div className="flex items-center rounded-lg bg-gray-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                    viewMode === "list"
                      ? "bg-white text-teal-700 font-bold shadow-xs"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  <LayoutGrid size={13} />
                  <span>All Medicines ({filteredMedicines.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("stores")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                    viewMode === "stores"
                      ? "bg-white text-teal-700 font-bold shadow-xs"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  <Store size={13} />
                  <span>Store Stock {currentMedicine ? `(${currentMedicine.name})` : ""}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sort-select" className="text-gray-500 shrink-0">
                Sort by:
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-800 font-medium focus:outline-none focus:ring-1 focus:ring-teal-500"
              >
                <option value="best">Best Match & Popular</option>
                <option value="price">Lowest Price</option>
                <option value="distance">Nearest Distance</option>
                <option value="rating">Highest Rated</option>
              </select>
            </div>
          </div>

          {filteredMedicines.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center mx-auto">
                <Pill size={24} />
              </div>
              <h3 className="text-base font-bold text-gray-900">No Medicines Found</h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto">
                No medications matched your search keywords or filter criteria. Try resetting your filters.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="btn-primary btn-sm mx-auto"
              >
                Reset All Filters
              </button>
            </div>
          ) : viewMode === "list" ? (
            /* ALL MEDICINES SEARCH LIST VIEW */
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMedicines.map((med) => {
                  const stockStoresCount = pharmacies.filter(
                    (p) => p.inventory?.[med.id]?.status === "Available"
                  ).length;
                  return (
                    <div
                      key={med.id}
                      className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-3 group"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded">
                              {med.category}
                            </span>
                            <span className="text-[10px] font-medium text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-100">
                              {med.form}
                            </span>
                            {med.prescriptionRequired ? (
                              <span className="badge-rx">Rx</span>
                            ) : (
                              <span className="badge-otc">OTC</span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleSaveMedicine(med.id)}
                            className="p-1 text-gray-400 hover:text-rose-500 transition-colors"
                            aria-label="Save medicine"
                          >
                            <Heart
                              size={15}
                              className={isMedicineSaved(med.id) ? "text-rose-500 fill-rose-500" : ""}
                            />
                          </button>
                        </div>

                        <div>
                          <h3 className="text-base font-bold text-gray-900 group-hover:text-teal-700 transition-colors">
                            {med.name}
                          </h3>
                          <p className="text-xs text-gray-500 font-medium">
                            {med.generic} · {med.strength}
                          </p>
                        </div>

                        <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                          {med.description}
                        </p>

                        {med.uses && med.uses.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap pt-0.5">
                            {med.uses.slice(0, 3).map((use, uIdx) => (
                              <span
                                key={uIdx}
                                className="text-[10px] bg-slate-50 text-slate-600 px-2 py-0.5 rounded border border-slate-200"
                              >
                                {use}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <span className="text-xs font-bold text-teal-700 block">
                            from ₹{med.basePrice}
                          </span>
                          <span className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${stockStoresCount > 0 ? "bg-emerald-500" : "bg-amber-500"}`}></span>
                            {stockStoresCount > 0 ? `${stockStoresCount} local stores in stock` : "Limited stock"}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <Link
                            to={`/medicine/${med.id}`}
                            className="btn-outline btn-sm py-1.5 px-3 text-xs"
                          >
                            Clinical Info
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setFocusedMedicineId(med.id);
                              setViewMode("stores");
                            }}
                            className="btn-primary btn-sm py-1.5 px-3 text-xs inline-flex items-center gap-1"
                          >
                            <Store size={13} /> Check Stores
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* LOCAL PHARMACY STORES VIEW */
            <>
              {/* Back to all medicines bar */}
              <div className="flex items-center justify-between bg-teal-50 border border-teal-200 rounded-xl p-3 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className="inline-flex items-center gap-1.5 text-teal-800 hover:text-teal-900 font-semibold"
                >
                  <LayoutGrid size={13} /> ← View All {filteredMedicines.length} Medicines in Search List
                </button>
                <span className="text-teal-700 font-medium hidden sm:inline">
                  Viewing stock near <strong>{locationName}</strong> for <strong>{currentMedicine?.name}</strong>
                </span>
              </div>

              {/* Medicine Selector Pills */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-gray-700 block">
                  Quick Switch Medicine ({filteredMedicines.length} items):
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-2">
                  {filteredMedicines.map((med) => {
                    const isSelected = med.id === currentMedicine?.id;
                    return (
                      <button
                        key={med.id}
                        type="button"
                        onClick={() => setFocusedMedicineId(med.id)}
                        className={`px-3.5 py-2 rounded-xl text-left border transition-all shrink-0 text-xs ${
                          isSelected
                            ? "border-teal-600 bg-teal-50/70 text-teal-900 font-semibold ring-1 ring-teal-500"
                            : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1.5">
                          <span>{med.name}</span>
                          <span
                            className={`text-[10px] px-1 py-0.2 rounded font-normal ${
                              med.prescriptionRequired
                                ? "bg-red-50 text-red-700"
                                : "bg-blue-50 text-blue-700"
                            }`}
                          >
                            {med.prescriptionRequired ? "Rx" : "OTC"}
                          </span>
                        </div>
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          {med.generic} · from ₹{med.basePrice}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Medicine Highlight Card */}
              {currentMedicine && (
                <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[11px] font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded">
                          {currentMedicine.category}
                        </span>
                        {currentMedicine.prescriptionRequired ? (
                          <span className="badge-rx">Rx Required</span>
                        ) : (
                          <span className="badge-otc">Over-the-Counter</span>
                        )}
                      </div>
                      <h2 className="text-xl font-bold text-gray-900">
                        {currentMedicine.name}
                      </h2>
                      <p className="text-xs text-gray-500">
                        Active Ingredient: <strong>{currentMedicine.generic}</strong> ({currentMedicine.strength}) · Form: {currentMedicine.form}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to={`/medicine/${currentMedicine.id}`}
                        className="btn-secondary btn-sm"
                      >
                        Clinical Details <ArrowRight size={12} />
                      </Link>
                      <button
                        type="button"
                        onClick={() => toggleSaveMedicine(currentMedicine.id)}
                        className="btn-outline btn-sm"
                      >
                        <Heart
                          size={14}
                          className={isMedicineSaved(currentMedicine.id) ? "text-rose-500 fill-rose-500" : ""}
                        />
                        {isMedicineSaved(currentMedicine.id) ? "Saved" : "Save"}
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-gray-600 leading-relaxed">
                    {currentMedicine.description}
                  </p>

                  {/* Generic Alternative Cost-Saver Callout */}
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 flex items-center justify-between text-xs text-emerald-900">
                    <div className="flex items-center gap-2">
                      <TrendingDown size={15} className="text-emerald-700 shrink-0" />
                      <span>
                        <strong>Generic Option:</strong> Jan Aushadhi generic <strong>{currentMedicine.generic}</strong> saves ~55% (approx ₹{Math.max(10, Math.round(currentMedicine.basePrice * 0.45))}).
                      </span>
                    </div>
                    <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded whitespace-nowrap">
                      Affordable Health
                    </span>
                  </div>
                </div>
              )}

              {/* Pharmacies Carrying This Medicine */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-gray-900">
                    Pharmacies Carrying {currentMedicine?.name}
                  </h3>
                  <span className="text-xs text-gray-500">
                    {matchingPharmacies.length} {matchingPharmacies.length === 1 ? "store" : "stores"} within {maxDistance} km
                  </span>
                </div>

                {matchingPharmacies.length === 0 ? (
                  <div className="bg-white border border-gray-200 rounded-xl p-8 text-center space-y-3 text-xs">
                    <AlertCircle size={26} className="text-amber-500 mx-auto" />
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">No Stores Found Within {maxDistance} km</h4>
                      <p className="text-gray-500 mt-1 max-w-md mx-auto">
                        No pharmacies around <strong>{locationName}</strong> currently match these filters.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="btn-primary btn-sm inline-flex items-center gap-1.5"
                      >
                        <RotateCcw size={13} /> Reset Filters & Expand to 25 km
                      </button>
                      <button
                        type="button"
                        onClick={() => detectLiveLocation(true)}
                        disabled={isLocating}
                        className="btn-secondary btn-sm inline-flex items-center gap-1.5"
                      >
                        <LocateFixed size={13} className={isLocating ? "animate-spin" : ""} />
                        {isLocating ? "Locating..." : "Detect Live GPS"}
                      </button>
                      <Link to="/map" className="btn-outline btn-sm inline-flex items-center gap-1.5">
                        <MapPin size={13} /> View on Map
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {matchingPharmacies.map((pharmacy, index) => (
                      <PharmacyCard
                        key={pharmacy.id}
                        pharmacy={pharmacy}
                        medicine={currentMedicine}
                        bestMatch={index === 0 && sortBy === "best"}
                      />
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
};
