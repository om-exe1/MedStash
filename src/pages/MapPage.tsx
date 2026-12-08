import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  MapPin,
  Star,
  Clock,
  Phone,
  LocateFixed,
  Navigation,
  Search,
  RefreshCw,
  ShoppingBag,
} from "lucide-react";
import { Pharmacy } from "../types/domain";
import { useApp } from "../context/AppContext";
import { api, isAbortError } from "../services/api";
import {
  StockStatusBadge,
  VerificationBadge,
  formatDataSourceLabel,
} from "../components/ui/Badge";
import { EmptyState, ErrorState } from "../components/ui/StateViews";

const DEFAULT_MAP_CENTER: [number, number] = [20.5937, 78.9629];

export const MapPage: React.FC = () => {
  const {
    medicines,
    pharmacies: defaultPharmacies,
    loadingPharmacies,
    pharmaciesError,
    openReservationModal,
    addToast,
    userLocation,
    locationName,
    isLocating,
    detectLiveLocation,
    setUserCustomLocation,
  } = useApp();

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const nearbyReqIdRef = useRef(0);
  const nearbyAbortRef = useRef<AbortController | null>(null);
  const lastNearbyKeyRef = useRef<string | null>(null);

  const [isLoadingStores, setIsLoadingStores] = useState<boolean>(false);
  const [storesError, setStoresError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchRadius, setSearchRadius] = useState<number>(5.0);

  const [nearbyPharmacies, setNearbyPharmacies] = useState<Pharmacy[]>(defaultPharmacies);
  const [selectedPharmacy, setSelectedPharmacy] = useState<Pharmacy | null>(
    defaultPharmacies[0] || null
  );
  const [filterMode, setFilterMode] = useState<"all" | "open24" | "verified">("all");
  const [activeMedicineId, setActiveMedicineId] = useState<string>(medicines[0]?.id || "");

  useEffect(() => {
    if (!activeMedicineId && medicines.length > 0) {
      setActiveMedicineId(medicines[0].id);
    }
  }, [medicines, activeMedicineId]);

  useEffect(() => {
    setNearbyPharmacies(defaultPharmacies);
    if (defaultPharmacies.length === 0) {
      setSelectedPharmacy(null);
    } else if (!selectedPharmacy || !defaultPharmacies.some((p) => p.id === selectedPharmacy.id)) {
      setSelectedPharmacy(defaultPharmacies[0]);
    }
  }, [defaultPharmacies]);

  const activeMedicine = medicines.find((m) => m.id === activeMedicineId) || medicines[0];

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const firstValid = defaultPharmacies.find((p) => p.lat != null && p.lng != null);
    const initialCenter: [number, number] = userLocation
      ? [userLocation.lat, userLocation.lng]
      : firstValid?.lat != null && firstValid?.lng != null
      ? [firstValid.lat, firstValid.lng]
      : DEFAULT_MAP_CENTER;
    const initialZoom = userLocation || firstValid ? 13 : 5;

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize();
    });
    resizeObserver.observe(mapContainerRef.current);

    setTimeout(() => map.invalidateSize(), 250);

    return () => {
      nearbyAbortRef.current?.abort();
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  const fetchPharmaciesAtLocation = async (
    lat: number,
    lng: number,
    radius: number = searchRadius,
    force: boolean = false
  ) => {
    const queryKey = `${lat.toFixed(5)}:${lng.toFixed(5)}:${radius}`;
    if (!force && lastNearbyKeyRef.current === queryKey) {
      return;
    }

    const reqId = ++nearbyReqIdRef.current;
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    nearbyAbortRef.current = controller;

    setIsLoadingStores(true);
    setStoresError(null);
    try {
      const data = await api.getNearbyPharmacies(lat, lng, radius, { signal: controller.signal });
      if (reqId !== nearbyReqIdRef.current) return;
      lastNearbyKeyRef.current = queryKey;
      setNearbyPharmacies(data);
      setSelectedPharmacy(data[0] || null);
    } catch (err) {
      if (isAbortError(err) || reqId !== nearbyReqIdRef.current) return;
      const msg = err instanceof Error ? err.message : "Could not fetch nearby pharmacies.";
      setStoresError(msg);
      addToast("Failed to Load Stores", msg, "error");
      setNearbyPharmacies([]);
      setSelectedPharmacy(null);
    } finally {
      if (reqId === nearbyReqIdRef.current) {
        setIsLoadingStores(false);
        setTimeout(() => mapInstanceRef.current?.invalidateSize(), 200);
      }
    }
  };

  const handleLocateMe = async () => {
    const ok = await detectLiveLocation(true);
    if (ok) {
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 400);
    }
  };

  useEffect(() => {
    if (mapInstanceRef.current && userLocation) {
      mapInstanceRef.current.flyTo([userLocation.lat, userLocation.lng], 14, { duration: 1.0 });
      fetchPharmaciesAtLocation(userLocation.lat, userLocation.lng, searchRadius);
    }
  }, [userLocation?.lat, userLocation?.lng]);

  const handleSearchAreaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    try {
      setIsLoadingStores(true);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          searchQuery.trim()
        )}&limit=1`
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          const targetLat = parseFloat(data[0].lat);
          const targetLng = parseFloat(data[0].lon);
          const friendlyName = data[0].display_name.split(",").slice(0, 2).join(",");
          await setUserCustomLocation({ lat: targetLat, lng: targetLng }, friendlyName);
          addToast(
            "Area Located",
            `Showing pharmacies around ${data[0].display_name.split(",")[0]}.`,
            "success"
          );
        } else {
          addToast(
            "Area Not Found",
            "Could not locate that neighborhood. Try another city or locality.",
            "error"
          );
        }
      }
    } catch {
      addToast("Search Error", "Could not connect to geocoding service.", "error");
    } finally {
      setIsLoadingStores(false);
    }
  };

  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    if (userLocation) {
      const userPulseIcon = L.divIcon({
        className: "custom-user-marker",
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-6 h-6 rounded-full bg-clinical-500/30 animate-ping absolute"></div>
            <div class="w-4 h-4 rounded-full bg-navy-900 border-2 border-white shadow-lg relative z-10"></div>
            <span class="absolute top-5 bg-navy-900 text-white text-[10px] font-bold px-2 py-0.5 rounded-md shadow whitespace-nowrap">Your Location</span>
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      L.marker([userLocation.lat, userLocation.lng], {
        icon: userPulseIcon,
        zIndexOffset: 1000,
      }).addTo(markersLayer);

      L.circle([userLocation.lat, userLocation.lng], {
        radius: searchRadius * 1000,
        color: "#1D4ED8",
        fillColor: "#1D4ED8",
        fillOpacity: 0.05,
        weight: 1.5,
        dashArray: "4, 6",
      }).addTo(markersLayer);
    }

    const displayedPharmacies = nearbyPharmacies.filter((p) => {
      if (p.lat == null || p.lng == null) return false;
      if (filterMode === "open24") return Boolean(p.openStatus && p.openStatus.includes("24"));
      if (filterMode === "verified") return p.verified;
      return true;
    });

    displayedPharmacies.forEach((pharmacy) => {
      const pLat = pharmacy.lat!;
      const pLng = pharmacy.lng!;
      const isSelected = selectedPharmacy?.id === pharmacy.id;

      const stock = activeMedicineId ? pharmacy.inventory?.[activeMedicineId] : undefined;
      const isStocked = Boolean(stock && stock.price !== null);
      const isOutOfStock =
        !isStocked ||
        stock?.status === "Out of stock" ||
        stock?.status === "Unknown" ||
        stock?.quantity === null ||
        stock?.quantity === 0;
      const badgeLabel = !stock
        ? "No Stock Info"
        : stock.status === "Out of stock" || stock.quantity === 0
        ? "Sold Out"
        : stock.price !== null
        ? `₹${stock.price}`
        : "Price ?";

      const markerHtml = `
        <div class="cursor-pointer transition-transform duration-150 hover:scale-105 flex flex-col items-center">
          <div class="px-2.5 py-1 rounded-lg text-[11px] font-bold shadow-md border flex items-center gap-1 whitespace-nowrap ${
            isSelected
              ? "bg-navy-900 text-teal-300 border-navy-950 ring-4 ring-clinical-500/25"
              : isOutOfStock
              ? "bg-slate-100 text-slate-600 border-slate-300"
              : "bg-white text-navy-900 border-clinical-600"
          }">
            <span>${badgeLabel}</span>
          </div>
          <span class="text-[10px] font-semibold text-navy-900 bg-white/95 px-1.5 py-0.5 rounded shadow-xs mt-0.5 max-w-[130px] truncate border border-slate-200">
            ${pharmacy.name}
          </span>
        </div>
      `;

      const storeIcon = L.divIcon({
        className: "custom-store-marker",
        html: markerHtml,
        iconSize: [100, 46],
        iconAnchor: [50, 23],
      });

      L.marker([pLat, pLng], { icon: storeIcon, zIndexOffset: isSelected ? 500 : 100 })
        .addTo(markersLayer)
        .on("click", () => {
          setSelectedPharmacy(pharmacy);
          mapInstanceRef.current?.panTo([pLat, pLng]);
        });
    });
  }, [userLocation, nearbyPharmacies, selectedPharmacy, filterMode, activeMedicineId, searchRadius]);

  const filteredPharmacies = nearbyPharmacies.filter((p) => {
    if (filterMode === "open24") return Boolean(p.openStatus && p.openStatus.includes("24"));
    if (filterMode === "verified") return p.verified;
    return true;
  });

  const selectedStock =
    selectedPharmacy && activeMedicine ? selectedPharmacy.inventory?.[activeMedicine.id] : undefined;
  const canReserveSelected = Boolean(
    activeMedicine &&
      selectedPharmacy &&
      selectedStock &&
      selectedStock.status !== "Out of stock" &&
      selectedStock.status !== "Unknown" &&
      selectedStock.quantity !== null &&
      selectedStock.quantity > 0 &&
      selectedStock.price !== null
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Control Card */}
      <section className="med-section-panel flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
            Spatial Pharmacy Discovery
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900">
            Neighborhood Pharmacy Map
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 flex items-center gap-1.5 flex-wrap">
            <MapPin size={14} className="text-teal-600 shrink-0" aria-hidden="true" />
            <span>
              Focused on: <strong className="text-navy-900">{locationName}</strong>
            </span>
            {isLoadingStores && (
              <RefreshCw size={13} className="animate-spin text-clinical-600 ml-1" aria-hidden="true" />
            )}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <form onSubmit={handleSearchAreaSubmit} className="flex items-center gap-2">
            <label htmlFor="map-area-search" className="visually-hidden">
              Search city or neighborhood
            </label>
            <div className="relative flex-1 sm:w-64">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="map-area-search"
                type="text"
                placeholder="Search locality (e.g. Indiranagar)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 min-h-[40px] text-xs border border-slate-300 rounded-xl bg-surface-canvas focus:bg-white focus:outline-none focus:border-clinical-600"
              />
            </div>
            <button type="submit" className="btn-primary btn-sm min-h-[40px] shrink-0">
              Search
            </button>
          </form>

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={isLocating}
            className="btn-secondary btn-sm min-h-[40px] shrink-0"
          >
            <LocateFixed
              size={14}
              aria-hidden="true"
              className={isLocating ? "animate-spin" : ""}
            />
            <span>{isLocating ? "Locating..." : "My GPS"}</span>
          </button>
        </div>
      </section>

      {/* Filter & Pin Bar */}
      <div className="med-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter map pharmacies" className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            aria-pressed={filterMode === "all"}
            onClick={() => setFilterMode("all")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
              filterMode === "all"
                ? "bg-navy-900 text-white shadow-xs"
                : "bg-surface-canvas text-slate-700 hover:bg-surface-subtle"
            }`}
          >
            All Stores ({nearbyPharmacies.length})
          </button>
          <button
            type="button"
            aria-pressed={filterMode === "open24"}
            onClick={() => setFilterMode("open24")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              filterMode === "open24"
                ? "bg-navy-900 text-white shadow-xs"
                : "bg-surface-canvas text-slate-700 hover:bg-surface-subtle"
            }`}
          >
            <Clock size={12} aria-hidden="true" /> Open 24/7
          </button>
          <button
            type="button"
            aria-pressed={filterMode === "verified"}
            onClick={() => setFilterMode("verified")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              filterMode === "verified"
                ? "bg-navy-900 text-white shadow-xs"
                : "bg-surface-canvas text-slate-700 hover:bg-surface-subtle"
            }`}
          >
            Verified Partners
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <label htmlFor="pin-med-select" className="font-semibold">
              Pin Price:
            </label>
            <select
              id="pin-med-select"
              value={activeMedicineId}
              onChange={(e) => setActiveMedicineId(e.target.value)}
              className="px-2.5 py-1.5 bg-surface-canvas border border-slate-300 rounded-xl text-xs font-semibold text-navy-900 max-w-[200px] truncate"
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.strength})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <label htmlFor="radius-select" className="font-semibold">
              Radius:
            </label>
            <select
              id="radius-select"
              value={searchRadius}
              onChange={(e) => {
                const r = parseFloat(e.target.value);
                setSearchRadius(r);
                if (userLocation) {
                  fetchPharmaciesAtLocation(userLocation.lat, userLocation.lng, r);
                }
              }}
              className="px-2.5 py-1.5 bg-surface-canvas border border-slate-300 rounded-xl text-xs font-semibold text-navy-900"
            >
              <option value="2.0">2 km</option>
              <option value="5.0">5 km</option>
              <option value="10.0">10 km</option>
              <option value="20.0">20 km</option>
              <option value="50.0">50 km</option>
            </select>
          </div>
        </div>
      </div>

      {/* Map + Inspector Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Map Canvas */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-card relative">
          <div
            ref={mapContainerRef}
            className="w-full relative z-10 h-[380px] sm:h-[480px] lg:h-[580px]"
          />
          <div className="absolute top-3 left-3 z-20 bg-white/95 backdrop-blur-sm border border-slate-200 px-3 py-1.5 rounded-xl shadow-sm text-xs flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-teal-600" aria-hidden="true" />
            <span className="font-bold text-navy-900 tabular-nums">
              {filteredPharmacies.length} Stores {userLocation ? `within ${searchRadius} km` : "Listed"}
            </span>
          </div>
        </div>

        {/* Store Inspector & Directory Rail */}
        <aside className="lg:col-span-4 space-y-4">
          {selectedPharmacy ? (
            <div className="med-card space-y-4">
              <div className="space-y-2 pb-3 border-b border-slate-100">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-extrabold text-navy-900 leading-snug">
                    {selectedPharmacy.name}
                  </h2>
                  <VerificationBadge pharmacy={selectedPharmacy} />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{selectedPharmacy.address}</p>
                <p className="text-[11px] text-slate-500">
                  Source: {formatDataSourceLabel(selectedPharmacy.dataSource)}
                  {selectedPharmacy.lastUpdatedAt
                    ? ` · Updated ${selectedPharmacy.lastUpdatedAt.slice(0, 10)}`
                    : ""}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-surface-canvas p-3 rounded-xl border border-slate-200/80 flex items-center gap-2">
                  <Clock size={15} className="text-clinical-700 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">
                      Hours
                    </span>
                    <span className="font-semibold text-navy-900 truncate block">
                      {selectedPharmacy.openStatus || "Unavailable"}
                    </span>
                  </div>
                </div>

                <div className="bg-surface-canvas p-3 rounded-xl border border-slate-200/80 flex items-center gap-2">
                  <Star size={15} className="text-amber-500 fill-amber-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">
                      Rating
                    </span>
                    <span className="font-semibold text-navy-900 truncate block tabular-nums">
                      {selectedPharmacy.rating != null
                        ? `${selectedPharmacy.rating} (${selectedPharmacy.reviewsCount ?? 0})`
                        : "Unavailable"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
                  Store Inventory
                </h3>
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {Object.keys(selectedPharmacy.inventory).length === 0 ? (
                    <p className="text-xs text-slate-500 bg-surface-canvas border border-slate-200 rounded-xl p-3 leading-relaxed">
                      {selectedPharmacy.dataSource === "openstreetmap"
                        ? "Map location imported from OpenStreetMap. Live stock and prices are unavailable until the pharmacy joins MedStash."
                        : "No inventory items published yet."}
                    </p>
                  ) : (
                    Object.entries(selectedPharmacy.inventory)
                      .slice(0, 8)
                      .map(([medId, stock]) => {
                        const med = medicines.find((m) => m.id === medId);
                        if (!med) return null;
                        return (
                          <div
                            key={medId}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-canvas border border-slate-200/70 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-navy-900 block truncate">
                                {med.name}
                              </span>
                              <span className="text-[10px] text-slate-500 block truncate">
                                {stock.isDemo
                                  ? "Demo"
                                  : stock.inventoryVerified
                                  ? "Owner-reported"
                                  : "Unverified"}{" "}
                                · {stock.lastUpdated}
                              </span>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <span className="font-extrabold text-navy-900 block tabular-nums">
                                {stock.price !== null ? `₹${stock.price}` : "Unavailable"}
                              </span>
                              <StockStatusBadge
                                stock={stock}
                                pharmacySource={selectedPharmacy.dataSource}
                              />
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>

              <div className="pt-2 space-y-2.5">
                <button
                  type="button"
                  disabled={!canReserveSelected}
                  onClick={() =>
                    activeMedicine && openReservationModal(activeMedicine, selectedPharmacy)
                  }
                  className="btn-primary w-full"
                >
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>
                    {canReserveSelected
                      ? `Reserve ${activeMedicine?.name}`
                      : `${activeMedicine?.name || "Medicine"} Unavailable`}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${
                      selectedPharmacy.lat != null && selectedPharmacy.lng != null
                        ? `${selectedPharmacy.lat},${selectedPharmacy.lng}`
                        : encodeURIComponent(selectedPharmacy.address)
                    }`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-outline btn-sm"
                  >
                    <Navigation size={13} aria-hidden="true" /> Directions
                  </a>

                  {selectedPharmacy.phone && (
                    <a
                      href={`tel:${selectedPharmacy.phone.replace(/[^0-9+]/g, "")}`}
                      className="btn-outline btn-sm"
                    >
                      <Phone size={13} aria-hidden="true" /> Call Store
                    </a>
                  )}
                </div>
              </div>
            </div>
          ) : isLoadingStores || loadingPharmacies ? (
            <div className="med-card p-8 text-center space-y-2">
              <RefreshCw size={26} className="mx-auto text-clinical-600 animate-spin" aria-hidden="true" />
              <p className="text-xs font-semibold text-navy-900">
                Loading nearby pharmacies...
              </p>
            </div>
          ) : storesError || pharmaciesError ? (
            <ErrorState
              title="Unable to Load Pharmacies"
              message={storesError || pharmaciesError || "Network error"}
              onRetry={
                userLocation
                  ? () => fetchPharmaciesAtLocation(userLocation.lat, userLocation.lng, searchRadius, true)
                  : undefined
              }
            />
          ) : (
            <EmptyState
              icon={<MapPin size={24} aria-hidden="true" />}
              title={
                filteredPharmacies.length === 0
                  ? "No Pharmacies in Radius"
                  : "Select a Store Marker"
              }
              description={
                filteredPharmacies.length === 0
                  ? "Try expanding your search radius or clearing the active filter."
                  : "Tap any pin on the map or store in the list below to inspect inventory."
              }
            />
          )}

          {/* Store Directory List */}
          <div className="med-card p-4 space-y-3">
            <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
              Nearby Directory ({filteredPharmacies.length})
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {filteredPharmacies.map((p) => {
                const isSelected = selectedPharmacy?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPharmacy(p);
                      if (mapInstanceRef.current && p.lat != null && p.lng != null) {
                        mapInstanceRef.current.panTo([p.lat, p.lng]);
                      }
                    }}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-colors ${
                      isSelected
                        ? "border-navy-900 bg-navy-50"
                        : "border-slate-200 hover:border-clinical-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-navy-900 truncate">{p.name}</span>
                      <span className="text-clinical-700 font-bold text-[11px] shrink-0 tabular-nums">
                        {p.distanceText || p.area}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{p.address}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
};
