import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
  Layers,
  X,
  WifiOff,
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
const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.72 };
const SHEET_SPRING = { type: "spring" as const, stiffness: 360, damping: 34, mass: 0.85 };

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getStockTier(
  pharmacy: Pharmacy,
  medicineId: string
): { tier: "available" | "low" | "out"; label: string } {
  const stock = medicineId ? pharmacy.inventory?.[medicineId] : undefined;
  if (!stock) {
    return { tier: "out", label: "No Feed" };
  }
  if (stock.status === "Out of stock" || stock.quantity === 0) {
    return { tier: "out", label: "Sold Out" };
  }
  if (stock.status === "Unknown" || stock.quantity === null) {
    return { tier: "out", label: "Unknown" };
  }
  const priceLabel = stock.price !== null ? `₹${stock.price}` : "In Stock";
  if (stock.status === "Low stock") {
    return { tier: "low", label: priceLabel };
  }
  return { tier: "available", label: priceLabel };
}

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

  const prefersReducedMotion = useReducedMotion();

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const nearbyReqIdRef = useRef(0);
  const nearbyAbortRef = useRef<AbortController | null>(null);
  const lastNearbyKeyRef = useRef<string | null>(null);
  const tileErrorCountRef = useRef(0);
  const tileLoadedOnceRef = useRef(false);
  const reducedMotionRef = useRef(Boolean(prefersReducedMotion));

  const [isLoadingStores, setIsLoadingStores] = useState<boolean>(false);
  const [storesError, setStoresError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchRadius, setSearchRadius] = useState<number>(5.0);

  const [nearbyPharmacies, setNearbyPharmacies] = useState<Pharmacy[]>(defaultPharmacies);
  const [selectedPharmacy, setSelectedPharmacy] = useState<Pharmacy | null>(
    defaultPharmacies[0] || null
  );
  const [hoveredPharmacyId, setHoveredPharmacyId] = useState<string | null>(null);
  const [overlayOpen, setOverlayOpen] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<"all" | "open24" | "verified">("all");
  const [activeMedicineId, setActiveMedicineId] = useState<string>(medicines[0]?.id || "");
  const [is3DView, setIs3DView] = useState<boolean>(() => !prefersReducedMotion);
  const [tilesFailed, setTilesFailed] = useState<boolean>(false);
  const [mapProviderLabel, setMapProviderLabel] = useState<string>("OSM Tiles");

  // Query backend /api/map/config safely (falls back to public OSM tiles if Mapbox unavailable)
  useEffect(() => {
    let active = true;
    api
      .getMapConfig()
      .then((cfg) => {
        if (!active) return;
        setMapProviderLabel(cfg.mapboxConfigured ? "Mapbox 3D Ready" : "OSM Fallback Tiles");
      })
      .catch(() => {
        if (!active) return;
        setMapProviderLabel("OSM Fallback Tiles");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    reducedMotionRef.current = Boolean(prefersReducedMotion);
    if (prefersReducedMotion) setIs3DView(false);
  }, [prefersReducedMotion]);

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

  const filteredPharmacies = useMemo(() => {
    return nearbyPharmacies.filter((p) => {
      if (filterMode === "open24") return Boolean(p.openStatus && p.openStatus.includes("24"));
      if (filterMode === "verified") return p.verified;
      return true;
    });
  }, [nearbyPharmacies, filterMode]);

  const focusMapOn = (lat: number, lng: number, targetZoom?: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const zoom = targetZoom ?? Math.max(map.getZoom(), 14);
    map.stop();
    if (reducedMotionRef.current) {
      map.setView([lat, lng], zoom, { animate: false });
    } else {
      map.flyTo([lat, lng], zoom, {
        duration: 0.65,
        easeLinearity: 0.25,
      });
    }
  };

  // Mount Leaflet map ONCE — never re-instantiate on filter/hover updates.
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const firstValid = defaultPharmacies.find(
      (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
    );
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
      fadeAnimation: !reducedMotionRef.current,
      zoomAnimation: !reducedMotionRef.current,
    });

    const tileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });

    const onTileLoad = () => {
      tileLoadedOnceRef.current = true;
      tileErrorCountRef.current = 0;
      setTilesFailed(false);
    };
    const onTileError = () => {
      tileErrorCountRef.current += 1;
      if (!tileLoadedOnceRef.current && tileErrorCountRef.current >= 4) {
        setTilesFailed(true);
      }
    };

    tileLayer.on("tileload", onTileLoad);
    tileLayer.on("tileerror", onTileError);
    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;

    L.control.zoom({ position: "bottomright" }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    });
    resizeObserver.observe(mapContainerRef.current);

    const initTimer = window.setTimeout(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    }, 260);

    return () => {
      window.clearTimeout(initTimer);
      nearbyAbortRef.current?.abort();
      resizeObserver.disconnect();
      tileLayer.off("tileload", onTileLoad);
      tileLayer.off("tileerror", onTileError);
      markersByIdRef.current.clear();
      map.stop();
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Refresh map layout smoothly when toggling 2D / 3D perspective.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    }, 540);
    return () => window.clearTimeout(timer);
  }, [is3DView]);

  const handleRetryTiles = () => {
    tileErrorCountRef.current = 0;
    tileLoadedOnceRef.current = false;
    setTilesFailed(false);
    tileLayerRef.current?.redraw();
    mapInstanceRef.current?.invalidateSize({ animate: false });
  };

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
        window.setTimeout(() => mapInstanceRef.current?.invalidateSize({ animate: false }), 200);
      }
    }
  };

  const handleLocateMe = async () => {
    const ok = await detectLiveLocation(true);
    if (ok) {
      window.setTimeout(() => mapInstanceRef.current?.invalidateSize({ animate: false }), 400);
    }
  };

  useEffect(() => {
    if (mapInstanceRef.current && userLocation) {
      focusMapOn(userLocation.lat, userLocation.lng, 14);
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
      if (!res.ok) {
        addToast(
          "Search Unavailable",
          `Geocoding service returned an error (HTTP ${res.status}). Please try again shortly.`,
          "error"
        );
        return;
      }
      const data = await res.json();
      if (data && data.length > 0) {
        const targetLat = parseFloat(data[0].lat);
        const targetLng = parseFloat(data[0].lon);
        if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
          addToast("Area Not Found", "Invalid coordinates returned for that location.", "error");
          return;
        }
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
    } catch {
      addToast("Search Error", "Could not connect to geocoding service.", "error");
    } finally {
      setIsLoadingStores(false);
    }
  };

  // Rebuild spatial markers ONLY when data/filters/radius/medicine change (not on hover/select).
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();
    markersByIdRef.current.clear();

    if (userLocation) {
      const userPulseIcon = L.divIcon({
        className: "custom-user-marker",
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-6 h-6 rounded-full bg-brand-500/35 ms-stock-pulse absolute"></div>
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
        color: "#0D9488",
        fillColor: "#0D9488",
        fillOpacity: 0.05,
        weight: 1.5,
        dashArray: "5, 7",
      }).addTo(markersLayer);
    }

    filteredPharmacies.forEach((pharmacy) => {
      if (!Number.isFinite(pharmacy.lat) || !Number.isFinite(pharmacy.lng)) return;
      const pLat = pharmacy.lat as number;
      const pLng = pharmacy.lng as number;

      const { tier, label } = getStockTier(pharmacy, activeMedicineId);
      const safeLabel = escapeHtml(label);
      const safeName = escapeHtml(pharmacy.name);

      const markerHtml = `
        <div class="ms-map-pin ms-map-pin--${tier}" data-pharmacy-id="${escapeHtml(pharmacy.id)}">
          <span class="ms-map-pin-label">${safeName}</span>
          <div class="ms-map-pin-pill">
            <span class="ms-map-pin-dot ms-map-pin-dot--${tier}">
              ${tier === "available" ? '<span class="ms-map-pin-pulse"></span>' : ""}
            </span>
            <span>${safeLabel}</span>
          </div>
          <span class="ms-map-pin-stem" aria-hidden="true"></span>
          <span class="ms-map-pin-shadow" aria-hidden="true"></span>
        </div>
      `;

      const storeIcon = L.divIcon({
        className: "custom-store-marker",
        html: markerHtml,
        iconSize: [110, 44],
        iconAnchor: [55, 44],
      });

      const marker = L.marker([pLat, pLng], {
        icon: storeIcon,
        zIndexOffset: tier === "available" ? 220 : 120,
      })
        .addTo(markersLayer)
        .on("click", () => {
          setSelectedPharmacy(pharmacy);
          setOverlayOpen(true);
          focusMapOn(pLat, pLng);
        });

      markersByIdRef.current.set(pharmacy.id, marker);
    });

    // Apply current selection/hover styling immediately after rebuild.
    markersByIdRef.current.forEach((marker, id) => {
      const el = marker.getElement()?.querySelector(".ms-map-pin");
      if (!el) return;
      const isSelected = selectedPharmacy?.id === id;
      const isHovered = hoveredPharmacyId === id;
      el.classList.toggle("is-selected", isSelected);
      el.classList.toggle("is-hovered", isHovered && !isSelected);
      marker.setZIndexOffset(isSelected ? 900 : isHovered ? 750 : 180);
    });
  }, [userLocation, filteredPharmacies, activeMedicineId, searchRadius]);

  // Lightweight O(1) pin highlight updates on hover / selection without rebuilding markers!
  useEffect(() => {
    markersByIdRef.current.forEach((marker, id) => {
      const el = marker.getElement()?.querySelector(".ms-map-pin");
      if (!el) return;
      const isSelected = selectedPharmacy?.id === id;
      const isHovered = hoveredPharmacyId === id;
      el.classList.toggle("is-selected", isSelected);
      el.classList.toggle("is-hovered", isHovered && !isSelected);
      marker.setZIndexOffset(isSelected ? 900 : isHovered ? 750 : 180);
    });
  }, [selectedPharmacy?.id, hoveredPharmacyId]);

  const handleSelectPharmacy = (pharmacy: Pharmacy, openCard = true) => {
    setSelectedPharmacy(pharmacy);
    if (openCard) setOverlayOpen(true);
    if (Number.isFinite(pharmacy.lat) && Number.isFinite(pharmacy.lng)) {
      focusMapOn(pharmacy.lat as number, pharmacy.lng as number);
    }
  };

  const selectedStock =
    selectedPharmacy && activeMedicine ? selectedPharmacy.inventory?.[activeMedicine.id] : undefined;
  const selectedIsOsmUnverified = Boolean(
    selectedPharmacy &&
      (selectedPharmacy.holdsEnabled === false ||
        selectedPharmacy.source === "osm_unverified" ||
        selectedPharmacy.dataSource === "openstreetmap")
  );
  const canReserveSelected = Boolean(
    activeMedicine &&
      selectedPharmacy &&
      !selectedIsOsmUnverified &&
      selectedStock &&
      selectedStock.status !== "Out of stock" &&
      selectedStock.status !== "Unknown" &&
      selectedStock.quantity !== null &&
      selectedStock.quantity > 0 &&
      selectedStock.price !== null
  );
  const hasDistantDemoStores = filteredPharmacies.some(
    (p) => (p.isDemo || p.source === "demo_seed") && (p.distanceKm ?? p.distance ?? 0) > 50
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-5">
      {/* Header Control Card */}
      <section className="surface-glass rounded-3xl p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
            Spatial Pharmacy Discovery
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 tracking-tight">
            Neighborhood Pharmacy Map
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary flex items-center gap-1.5 flex-wrap">
            <MapPin size={14} className="text-brand-600 shrink-0" aria-hidden="true" />
            <span>
              Focused on: <strong className="text-navy-900">{locationName}</strong>
            </span>
            {isLoadingStores && (
              <RefreshCw size={13} className="animate-spin text-brand-600 ml-1" aria-hidden="true" />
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
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                id="map-area-search"
                type="text"
                placeholder="Search locality (e.g. Indiranagar)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 min-h-[40px] text-xs border border-[#CBD5E1] rounded-xl bg-white text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60 transition-colors"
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
      <div className="surface-elevated rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter map pharmacies"
          className="flex items-center gap-1 p-1 bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl flex-wrap"
        >
          {(
            [
              { key: "all", label: `All Stores (${nearbyPharmacies.length})` },
              { key: "open24", label: "Open 24/7", icon: true },
              { key: "verified", label: "Verified Partners" },
            ] as const
          ).map((item) => {
            const active = filterMode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterMode(item.key)}
                className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                  active ? "text-white" : "text-ink-secondary hover:text-navy-900"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="map-filter-pill"
                    transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-[#0F766E] shadow-contact-sm"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  {"icon" in item && item.icon && <Clock size={12} aria-hidden="true" />}
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-ink-secondary">
            <label htmlFor="pin-med-select" className="font-semibold">
              Pin Price:
            </label>
            <select
              id="pin-med-select"
              value={activeMedicineId}
              onChange={(e) => setActiveMedicineId(e.target.value)}
              className="px-2.5 py-1.5 bg-surface-base border border-slate-300 rounded-xl text-xs font-semibold text-navy-900 max-w-[200px] truncate focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.strength})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-ink-secondary">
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
              className="px-2.5 py-1.5 bg-surface-base border border-slate-300 rounded-xl text-xs font-semibold text-navy-900 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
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
        {/* Spatial Map Viewport */}
        <div
          data-view-mode={is3DView ? "3d" : "2d"}
          className="lg:col-span-8 map-3d-viewport border border-slate-200/90 rounded-3xl shadow-contact-md relative h-[400px] sm:h-[500px] lg:h-[600px]"
        >
          {/* Tilted 3D Map Plane */}
          <div className="map-3d-plane">
            <div ref={mapContainerRef} className="w-full h-full relative z-10" />
          </div>

          {/* Horizon atmospheric depth fade in 3D mode */}
          <div
            aria-hidden="true"
            className="map-3d-atmosphere pointer-events-none absolute inset-0 z-[410]"
          />

          {/* Top-Left Store Count Pill (higher-contrast glass over bright map tiles) */}
          <div className="absolute top-3.5 left-3.5 z-[500] surface-glass-overlay px-3 py-1.5 rounded-full text-xs flex items-center gap-2">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="ms-stock-pulse absolute inline-flex h-full w-full rounded-full bg-emeraldTrust-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emeraldTrust-600" />
            </span>
            <span className="font-bold text-navy-900 tabular-nums">
              {filteredPharmacies.length} Stores {userLocation ? `within ${searchRadius} km` : "Listed"}
            </span>
          </div>

          {/* Top-Right 2D / 3D Tilt Toggle Pill */}
          <div className="absolute top-3.5 right-3.5 z-[500] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIs3DView((v) => !v)}
              aria-pressed={is3DView}
              className="surface-glass-overlay px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold text-navy-900 inline-flex items-center gap-1.5 hover:bg-white transition-colors active:scale-[0.97]"
              title={is3DView ? "Switch to flat top-down 2D map" : "Switch to tilted 3D perspective"}
            >
              <Layers size={14} className="text-brand-600" aria-hidden="true" />
              <span>{is3DView ? "3D View" : "2D View"}</span>
            </button>
          </div>

          {/* Floating Frosted Glass Detail Overlay (Desktop, shown when pin/store clicked) */}
          <AnimatePresence>
            {overlayOpen && selectedPharmacy && !tilesFailed && (
              <motion.div
                key={`desktop-overlay-${selectedPharmacy.id}`}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 14, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="hidden md:block absolute bottom-4 left-4 z-[520] w-[320px] surface-glass-overlay rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-extrabold text-navy-900 truncate">
                      {selectedPharmacy.name}
                    </h2>
                    <span className="text-[11px] font-semibold text-brand-700 tabular-nums">
                      {selectedPharmacy.distanceText || selectedPharmacy.area}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOverlayOpen(false)}
                    aria-label="Close floating pharmacy card"
                    className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <StockStatusBadge
                    stock={selectedStock}
                    pharmacySource={selectedPharmacy.dataSource}
                  />
                  <span className="text-sm font-extrabold text-navy-900 tabular-nums">
                    {selectedStock?.price != null ? `₹${selectedStock.price}` : "Unavailable"}
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!canReserveSelected}
                    onClick={() =>
                      activeMedicine && openReservationModal(activeMedicine, selectedPharmacy)
                    }
                    className="btn-primary btn-sm flex-1 min-h-[36px]"
                  >
                    <ShoppingBag size={13} aria-hidden="true" />
                    <span>{canReserveSelected ? "Hold at Counter" : "Unavailable"}</span>
                  </button>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${
                      selectedPharmacy.lat != null && selectedPharmacy.lng != null
                        ? `${selectedPharmacy.lat},${selectedPharmacy.lng}`
                        : encodeURIComponent(selectedPharmacy.address)
                    }`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Directions to ${selectedPharmacy.name}`}
                    className="btn-outline btn-sm min-h-[36px] px-2.5"
                  >
                    <Navigation size={13} aria-hidden="true" />
                  </a>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Graceful Tile-Error / Offline Fallback Card */}
          {tilesFailed && (
            <div className="absolute inset-0 z-[550] bg-surface-base/95 p-5 sm:p-6 flex flex-col gap-4 overflow-y-auto">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-alert-amber-bg border border-alert-amber-border text-alert-amber-ink flex items-center justify-center shrink-0">
                    <WifiOff size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-navy-900">
                      Map Tiles Unavailable — Directory View Active
                    </h2>
                    <p className="text-xs text-ink-secondary">
                      OpenStreetMap tiles could not load right now. Browse and hold from the sorted pharmacy list below.
                    </p>
                  </div>
                </div>
                <button type="button" onClick={handleRetryTiles} className="btn-secondary btn-sm shrink-0">
                  <RefreshCw size={13} aria-hidden="true" /> Retry Map Tiles
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredPharmacies.map((p) => {
                  const st = activeMedicine ? p.inventory?.[activeMedicine.id] : undefined;
                  const canHold = Boolean(
                    activeMedicine &&
                      st &&
                      st.status !== "Out of stock" &&
                      st.status !== "Unknown" &&
                      (st.quantity ?? 0) > 0 &&
                      st.price !== null
                  );
                  return (
                    <div
                      key={p.id}
                      className="surface-elevated rounded-2xl p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-navy-900 font-bold truncate">{p.name}</strong>
                        <span className="text-brand-700 font-bold tabular-nums shrink-0">
                          {p.distanceText || p.area}
                        </span>
                      </div>
                      <StockStatusBadge stock={st} pharmacySource={p.dataSource} />
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="font-extrabold text-navy-900 tabular-nums">
                          {st?.price != null ? `₹${st.price}` : "Unavailable"}
                        </span>
                        <button
                          type="button"
                          disabled={!canHold}
                          onClick={() => activeMedicine && openReservationModal(activeMedicine, p)}
                          className="btn-primary btn-sm min-h-[32px]"
                        >
                          {canHold ? "Hold" : "Unavailable"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Store Inspector & Directory Rail */}
        <aside className="lg:col-span-4 space-y-4">
          {selectedPharmacy ? (
            <div className="surface-elevated rounded-2xl p-5 space-y-4">
              <div className="space-y-2 pb-3 border-b border-slate-100">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-extrabold text-navy-900 leading-snug">
                    {selectedPharmacy.name}
                  </h2>
                  <VerificationBadge pharmacy={selectedPharmacy} />
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {selectedPharmacy.address}
                </p>
                <p className="text-[11px] text-ink-muted">
                  Source: {formatDataSourceLabel(selectedPharmacy.dataSource)}
                  {selectedPharmacy.lastUpdatedAt
                    ? ` · Updated ${selectedPharmacy.lastUpdatedAt.slice(0, 10)}`
                    : ""}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-surface-base p-3 rounded-xl border border-slate-200/80 flex items-center gap-2">
                  <Clock size={15} className="text-brand-600 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="text-[10px] text-ink-muted uppercase font-bold block">
                      Hours
                    </span>
                    <span className="font-semibold text-navy-900 truncate block">
                      {selectedPharmacy.openStatus || "Unavailable"}
                    </span>
                  </div>
                </div>

                <div className="bg-surface-base p-3 rounded-xl border border-slate-200/80 flex items-center gap-2">
                  <Star
                    size={15}
                    className="text-alert-amber fill-alert-amber shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span className="text-[10px] text-ink-muted uppercase font-bold block">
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
                    <p className="text-xs text-ink-muted bg-surface-base border border-slate-200 rounded-xl p-3 leading-relaxed">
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
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-base border border-slate-200/70 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-navy-900 block truncate">
                                {med.name}
                              </span>
                              <span className="text-[10px] text-ink-muted block truncate">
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
                    {selectedIsOsmUnverified
                      ? "OSM Unverified — Holds Disabled"
                      : canReserveSelected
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
            <div className="surface-elevated rounded-2xl p-8 text-center space-y-2">
              <RefreshCw
                size={26}
                className="mx-auto text-brand-600 animate-spin"
                aria-hidden="true"
              />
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
                  ? () =>
                      fetchPharmaciesAtLocation(userLocation.lat, userLocation.lng, searchRadius, true)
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

          {/* Synchronized Store Directory List (hover highlights pin; click flies map + opens overlay) */}
          <div className="surface-elevated rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-extrabold text-navy-900 uppercase tracking-wider">
                Nearby Directory ({filteredPharmacies.length})
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                {mapProviderLabel}
              </span>
            </div>
            {hasDistantDemoStores && (
              <div className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Sample Preview Stores (not near your GPS) — shown only because no live partner stores matched inside this radius.
              </div>
            )}
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {filteredPharmacies.map((p) => {
                const isSelected = selectedPharmacy?.id === p.id;
                const { tier } = getStockTier(p, activeMedicineId);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onMouseEnter={() => setHoveredPharmacyId(p.id)}
                    onMouseLeave={() => setHoveredPharmacyId((prev) => (prev === p.id ? null : prev))}
                    onFocus={() => setHoveredPharmacyId(p.id)}
                    onBlur={() => setHoveredPharmacyId((prev) => (prev === p.id ? null : prev))}
                    onClick={() => handleSelectPharmacy(p, true)}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-all ${
                      isSelected
                        ? "border-navy-900 bg-navy-50 shadow-contact-sm"
                        : "border-slate-200 hover:border-brand-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            tier === "available"
                              ? "bg-emeraldTrust-600"
                              : tier === "low"
                              ? "bg-alert-amber"
                              : "bg-slate-300"
                          }`}
                        />
                        <span className="font-bold text-navy-900 truncate">{p.name}</span>
                      </span>
                      <span className="text-brand-700 font-bold text-[11px] shrink-0 tabular-nums">
                        {p.distanceText || p.area}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-muted truncate mt-0.5 pl-3.5">
                      {p.address}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Draggable-Feel Spring Bottom Sheet */}
      <AnimatePresence>
        {overlayOpen && selectedPharmacy && (
          <>
            <motion.div
              key="mobile-map-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setOverlayOpen(false)}
              aria-hidden="true"
              className="md:hidden fixed inset-0 z-[1080] bg-navy-950/35"
            />
            <motion.aside
              key={`mobile-map-sheet-${selectedPharmacy.id}`}
              aria-label={`${selectedPharmacy.name} quick details`}
              initial={prefersReducedMotion ? { opacity: 0 } : { y: "100%" }}
              animate={prefersReducedMotion ? { opacity: 1 } : { y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { y: "100%" }}
              transition={prefersReducedMotion ? { duration: 0.12 } : SHEET_SPRING}
              drag={prefersReducedMotion ? false : "y"}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.45 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 90 || info.velocity.y > 420) {
                  setOverlayOpen(false);
                }
              }}
              className="md:hidden fixed inset-x-3 bottom-3 z-[1095] bg-white border border-[#E2E8F0] rounded-3xl p-4 space-y-3 shadow-contact-lg text-[#0F172A]"
            >
              <div
                aria-hidden="true"
                className="mx-auto w-10 h-1 rounded-full bg-slate-300"
              />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-navy-900 truncate">
                    {selectedPharmacy.name}
                  </h2>
                  <p className="text-xs text-ink-muted truncate">
                    {selectedPharmacy.distanceText || selectedPharmacy.area} ·{" "}
                    {selectedPharmacy.openStatus || "Hours unavailable"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOverlayOpen(false)}
                  aria-label="Dismiss pharmacy sheet"
                  className="p-2 rounded-xl text-[#475569] hover:text-[#0F172A] bg-[#F1F5F9] shrink-0"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <StockStatusBadge
                  stock={selectedStock}
                  pharmacySource={selectedPharmacy.dataSource}
                />
                <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                  {selectedStock?.price != null ? `₹${selectedStock.price}` : "Unavailable"}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!canReserveSelected}
                  onClick={() => {
                    if (activeMedicine) {
                      setOverlayOpen(false);
                      openReservationModal(activeMedicine, selectedPharmacy);
                    }
                  }}
                  className="btn-primary flex-1 min-h-[44px]"
                >
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span>{canReserveSelected ? "Hold at Counter" : "Unavailable"}</span>
                </button>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${
                    selectedPharmacy.lat != null && selectedPharmacy.lng != null
                      ? `${selectedPharmacy.lat},${selectedPharmacy.lng}`
                      : encodeURIComponent(selectedPharmacy.address)
                  }`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Directions to ${selectedPharmacy.name}`}
                  className="btn-outline min-h-[44px] px-3.5"
                >
                  <Navigation size={15} aria-hidden="true" />
                </a>
                {selectedPharmacy.phone && (
                  <a
                    href={`tel:${selectedPharmacy.phone.replace(/[^0-9+]/g, "")}`}
                    aria-label={`Call ${selectedPharmacy.name}`}
                    className="btn-outline min-h-[44px] px-3.5"
                  >
                    <Phone size={15} aria-hidden="true" />
                  </a>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </main>
  );
};
