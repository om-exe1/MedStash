import React, { useState, useMemo, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  MapPin,
  Heart,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Pill,
  Info,
  TrendingDown,
  ChevronRight,
} from "lucide-react";
import { PharmacyCard } from "../components/PharmacyCard";
import { useApp } from "../context/AppContext";
import { Medicine, Pharmacy } from "../types/domain";
import { api, haversineDistance, isAbortError } from "../services/api";
import { RxBadge } from "../components/ui/Badge";
import {
  CardSkeletonGrid,
  EmptyState,
  ErrorState,
} from "../components/ui/StateViews";

export const MedicineDetails: React.FC = () => {
  const { id } = useParams<{ id: string }>();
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
    userLocation,
    locationName,
  } = useApp();

  const [sortOption, setSortOption] = useState<"price" | "distance" | "rating">("price");
  const [fetchedMedicine, setFetchedMedicine] = useState<Medicine | null>(null);
  const [fetchingMedicine, setFetchingMedicine] = useState<boolean>(false);
  const [fetchMedicineError, setFetchMedicineError] = useState<string | null>(null);
  const [medicinePharmacies, setMedicinePharmacies] = useState<Pharmacy[] | null>(null);
  const [loadingMedPharmacies, setLoadingMedPharmacies] = useState<boolean>(false);

  const contextMedicine = medicines.find((m) => m.id === id);
  const medicine = contextMedicine || (fetchedMedicine?.id === id ? fetchedMedicine : undefined);

  // Load any medicine outside the initial 120 popular items (all 12,000+ catalog medicines)
  useEffect(() => {
    if (!id || contextMedicine) {
      setFetchMedicineError(null);
      setFetchingMedicine(false);
      return;
    }
    const controller = new AbortController();
    setFetchingMedicine(true);
    setFetchMedicineError(null);
    api
      .getMedicineById(id, { signal: controller.signal })
      .then((med) => {
        if (!controller.signal.aborted) {
          setFetchedMedicine(med);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setFetchedMedicine(null);
        setFetchMedicineError(err instanceof Error ? err.message : "Could not load medicine record");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setFetchingMedicine(false);
        }
      });
    return () => controller.abort();
  }, [id, contextMedicine]);

  // Fetch per-medicine pharmacy stock so all 12,000+ catalog items show live availability in demo stores
  useEffect(() => {
    if (!id) {
      setMedicinePharmacies(null);
      return;
    }
    const controller = new AbortController();
    setLoadingMedPharmacies(true);
    api
      .getPharmacies(userLocation, { signal: controller.signal, medicineId: id })
      .then((pharms) => {
        if (!controller.signal.aborted) {
          setMedicinePharmacies(pharms);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMedicinePharmacies(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingMedPharmacies(false);
        }
      });
    return () => controller.abort();
  }, [id, userLocation?.lat, userLocation?.lng]);

  const effectivePharmacies = useMemo(() => {
    if (!medicinePharmacies) return pharmacies;
    if (!id) return medicinePharmacies;
    const contextById = new Map(pharmacies.map((p) => [p.id, p]));
    return medicinePharmacies.map((mp) => {
      const ctx = contextById.get(mp.id);
      const ctxStock = ctx?.inventory?.[id];
      if (!ctxStock) return mp;
      return {
        ...mp,
        inventory: {
          ...mp.inventory,
          [id]: ctxStock,
        },
      };
    });
  }, [medicinePharmacies, pharmacies, id]);

  const sortedPharmacies = useMemo(() => {
    if (!medicine) return [];
    const list = effectivePharmacies.map((p) => {
      const dist =
        p.lat != null && p.lng != null && userLocation
          ? haversineDistance(userLocation.lat, userLocation.lng, p.lat, p.lng)
          : p.distance;
      return {
        ...p,
        distance: dist,
        distanceText: userLocation && p.lat != null ? `${dist} km away` : p.area,
      };
    });

    return list.sort((a, b) => {
      const stockA = a.inventory?.[medicine.id]?.price ?? Number.POSITIVE_INFINITY;
      const stockB = b.inventory?.[medicine.id]?.price ?? Number.POSITIVE_INFINITY;
      const distA = a.distance ?? Number.POSITIVE_INFINITY;
      const distB = b.distance ?? Number.POSITIVE_INFINITY;
      if (sortOption === "price") return stockA - stockB;
      if (sortOption === "distance") return distA - distB;
      return (b.rating ?? -1) - (a.rating ?? -1);
    });
  }, [effectivePharmacies, medicine, userLocation, sortOption]);

  const lowestPrice = useMemo(() => {
    if (!medicine) return 0;
    const prices = sortedPharmacies
      .map((p) => p.inventory?.[medicine.id]?.price)
      .filter((p): p is number => typeof p === "number");
    return prices.length > 0 ? Math.min(...prices) : medicine.basePrice;
  }, [sortedPharmacies, medicine]);

  const isResolvingMedicine = Boolean(
    id && !medicine && !fetchMedicineError && (loadingMedicines || fetchingMedicine || fetchedMedicine?.id !== id)
  );

  if (isResolvingMedicine) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <CardSkeletonGrid count={2} columns="grid-cols-1" variant="store" showColdStartHint />
      </main>
    );
  }

  if ((medicinesError || fetchMedicineError) && !medicine) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-12">
        <ErrorState
          title="Unable to Load Medication Record"
          message={fetchMedicineError || medicinesError || "Could not load medicine record."}
          onRetry={() => refreshData()}
        />
      </main>
    );
  }

  if (!medicine) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-14">
        <EmptyState
          icon={<AlertCircle size={26} className="text-rose-600" aria-hidden="true" />}
          title="Medicine Record Not Found"
          description="We could not locate this medication in the active MedStash catalog."
          action={
            <Link to="/search" className="btn-primary btn-sm">
              <ArrowLeft size={14} aria-hidden="true" /> Return to Search
            </Link>
          }
        />
      </main>
    );
  }

  const saved = isMedicineSaved(medicine.id);
  const genericPriceEstimate = Math.max(10, Math.round(medicine.basePrice * 0.45));
  const estimatedSavingsPercent = Math.round(
    ((medicine.basePrice - genericPriceEstimate) / medicine.basePrice) * 100
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
        <Link
          to="/search"
          className="hover:text-navy-900 inline-flex items-center gap-1 font-semibold transition-colors"
        >
          <ArrowLeft size={13} aria-hidden="true" /> Back to Search
        </Link>
        <ChevronRight size={12} aria-hidden="true" className="text-[#64748B]" />
        <Link
          to={`/search?category=${encodeURIComponent(medicine.category)}`}
          className="hover:text-[#0F172A] font-medium transition-colors"
        >
          {medicine.category}
        </Link>
        <ChevronRight size={12} aria-hidden="true" className="text-[#64748B]" />
        <span className="font-bold text-navy-900" aria-current="page">
          {medicine.name}
        </span>
      </nav>

      {/* Main Clinical Glass Header Card */}
      <section className="surface-glass rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#0F766E] text-white border border-[#115E59]/30 specular-top-edge flex items-center justify-center shrink-0 shadow-contact-sm">
              <Pill size={26} aria-hidden="true" />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-navy-900 bg-surface-base px-2.5 py-0.5 rounded-full border border-slate-200/80">
                  {medicine.category}
                </span>
                <span className="text-xs font-semibold text-brand-700 bg-brand-50 px-2.5 py-0.5 rounded-full border border-brand-200/80">
                  {medicine.form}
                </span>
                <RxBadge prescriptionRequired={medicine.prescriptionRequired} />
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 tracking-tight">
                {medicine.name}
              </h1>

              <p className="text-xs sm:text-sm text-ink-secondary">
                Active Salt: <strong className="text-navy-900">{medicine.generic}</strong> · Strength:{" "}
                <strong className="text-navy-900">{medicine.strength}</strong>
              </p>

              <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed max-w-2xl">
                {medicine.description}
              </p>
            </div>
          </div>

          {/* Right Pricing & Action Rail */}
          <div className="flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 md:border-l border-slate-200/70 pt-4 md:pt-0 md:pl-6 gap-4 shrink-0">
            <div className="text-left md:text-right">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted block">
                Counter Price From
              </span>
              <span className="text-2xl sm:text-3xl font-extrabold text-navy-900 tabular-nums">
                ₹{lowestPrice}
              </span>
              <span className="text-[11px] text-ink-muted block mt-0.5">
                across {sortedPharmacies.length} listed stores
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                aria-pressed={saved}
                onClick={() => toggleSaveMedicine(medicine.id)}
                className={`btn-outline btn-sm min-h-[38px] ${
                  saved ? "text-alert-coral-ink border-alert-coral-border bg-alert-coral-bg hover:bg-rose-100" : ""
                }`}
              >
                <Heart
                  size={14}
                  aria-hidden="true"
                  className={saved ? "text-alert-coral fill-alert-coral" : ""}
                />
                <span>{saved ? "Saved" : "Save"}</span>
              </button>

              <Link to="/map" className="btn-secondary btn-sm min-h-[38px]">
                <MapPin size={14} aria-hidden="true" />
                <span>View on Map</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Generic Alternative Recommendation Banner */}
        <div className="bg-emeraldTrust-50/85 border border-emeraldTrust-100 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white border border-emeraldTrust-100 text-emeraldTrust-700 shadow-contact-sm flex items-center justify-center shrink-0 mt-0.5">
              <TrendingDown size={18} aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xs font-extrabold text-brand-900 uppercase tracking-wider">
                  Generic Molecule Alternative
                </h2>
                <span className="text-[11px] bg-emeraldTrust-100 text-brand-900 font-bold px-2.5 py-0.5 rounded-full tabular-nums">
                  Save ~{estimatedSavingsPercent}%
                </span>
              </div>
              <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
                Bio-equivalent generic <strong>{medicine.generic}</strong> ({medicine.strength}) is typically available at government Jan Aushadhi outlets for approximately{" "}
                <strong className="text-navy-900 tabular-nums">₹{genericPriceEstimate}</strong>.
              </p>
            </div>
          </div>
          <span className="text-[11px] text-emeraldTrust-700 font-bold bg-white border border-emeraldTrust-100 px-3 py-1.5 rounded-xl whitespace-nowrap self-start sm:self-center shadow-contact-sm">
            Ask pharmacist for generic salt
          </span>
        </div>
      </section>

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Pharmacy Availability & Pricing */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-navy-900">
                Pharmacies Carrying {medicine.name}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Distances calculated from <strong className="text-navy-900">{locationName}</strong>.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="details-sort" className="text-slate-600 font-semibold">
                Sort by:
              </label>
              <select
                id="details-sort"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as "price" | "distance" | "rating")}
                className="px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-navy-900 font-semibold focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              >
                <option value="price">Lowest Counter Price</option>
                <option value="distance">Nearest Distance</option>
                <option value="rating">Top Rated Store</option>
              </select>
            </div>
          </div>

          {pharmaciesError && sortedPharmacies.length === 0 ? (
            <ErrorState
              title="Unable to Load Nearby Pharmacies"
              message={pharmaciesError}
              onRetry={() => refreshData()}
            />
          ) : (loadingPharmacies || loadingMedPharmacies) && sortedPharmacies.length === 0 ? (
            <CardSkeletonGrid count={3} columns="grid-cols-1" variant="store" showColdStartHint />
          ) : sortedPharmacies.length === 0 ? (
            <EmptyState
              icon={<MapPin size={24} aria-hidden="true" />}
              title="No Pharmacies Found Nearby"
              description="No listed pharmacy records were returned. Try updating your location on the Pharmacy Map."
              action={
                <Link to="/map" className="btn-primary btn-sm">
                  Open Pharmacy Map
                </Link>
              }
            />
          ) : (
            <div className="space-y-4">
              {(() => {
                const verifiedList = sortedPharmacies.filter(
                  (p) => Boolean(p.inventory?.[medicine.id]?.inventoryVerified && !p.isDemo)
                );
                const unverifiedList = sortedPharmacies.filter(
                  (p) => !Boolean(p.inventory?.[medicine.id]?.inventoryVerified && !p.isDemo)
                );
                return (
                  <>
                    {verifiedList.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-extrabold text-teal-800 uppercase tracking-wider">
                            Verified Store Stock ({verifiedList.length})
                          </h3>
                        </div>
                        {verifiedList.map((pharmacy, i) => (
                          <PharmacyCard
                            key={pharmacy.id}
                            pharmacy={pharmacy}
                            medicine={medicine}
                            bestMatch={i === 0 && sortOption === "price"}
                          />
                        ))}
                      </div>
                    )}

                    {unverifiedList.length > 0 && (
                      <div className="space-y-3 pt-1">
                        <h3 className="text-xs font-extrabold text-slate-600 uppercase tracking-wider">
                          Unverified, Demo &amp; Directory Pharmacies ({unverifiedList.length})
                        </h3>
                        {unverifiedList.map((pharmacy, i) => (
                          <PharmacyCard
                            key={pharmacy.id}
                            pharmacy={pharmacy}
                            medicine={medicine}
                            bestMatch={verifiedList.length === 0 && i === 0 && sortOption === "price"}
                          />
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </section>

        {/* Right: Clinical Reference Sidebar */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-24">
          <div className="surface-elevated rounded-2xl p-5 sm:p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-700 border border-brand-200/80 flex items-center justify-center">
                <Info size={16} aria-hidden="true" />
              </span>
              <h2 className="font-extrabold text-sm text-navy-900">Clinical Reference</h2>
            </div>

            <div className="space-y-2">
              <h3 className="font-bold text-navy-900 text-xs uppercase tracking-wider">
                Primary Uses
              </h3>
              <ul className="space-y-1.5 text-slate-600">
                {medicine.uses.map((use, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2
                      size={14}
                      className="text-teal-600 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{use}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-slate-100">
              <h3 className="font-bold text-navy-900 text-xs uppercase tracking-wider">
                Dosage Guidance
              </h3>
              <p className="text-slate-600 leading-relaxed">{medicine.dosage}</p>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100">
              <h3 className="font-bold text-navy-900 text-xs uppercase tracking-wider">
                Common Side Effects
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {medicine.sideEffects.map((effect, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-surface-canvas border border-slate-200 text-slate-700 text-[11px] font-medium"
                  >
                    {effect}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-slate-100">
              <h3 className="font-bold text-navy-900 text-xs uppercase tracking-wider">
                Storage Instructions
              </h3>
              <p className="text-slate-600 leading-relaxed">{medicine.storage}</p>
            </div>
          </div>

          <div className="bg-surface-canvas border border-slate-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-600">
            <ShieldCheck size={18} className="text-clinical-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong className="text-navy-900">Medical Disclaimer:</strong> For educational and availability reference only. Consult a registered medical practitioner or pharmacist before taking any medication.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
};
