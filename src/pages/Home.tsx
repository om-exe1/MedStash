import React from "react";
import { Link } from "react-router-dom";
import { MotionConfig } from "motion/react";
import {
  MapPin,
  ShieldCheck,
  Clock,
  ShoppingBag,
  ArrowRight,
  Pill,
  Heart,
  LocateFixed,
  ChevronRight,
  Stethoscope,
} from "lucide-react";
import { SearchBox } from "../components/SearchBox";
import { useApp } from "../context/AppContext";
import { RxBadge } from "../components/ui/Badge";
import { CardSkeletonGrid, ErrorState } from "../components/ui/StateViews";
import { Hero3DShowcase } from "../components/hero/Hero3DShowcase";
import { MotionSection, PerspectiveCard } from "../components/ui/PerspectiveCard";

export const Home: React.FC = () => {
  const {
    medicines,
    loadingMedicines,
    medicinesError,
    backendConnected,
    pharmacies,
    isMedicineSaved,
    toggleSaveMedicine,
    locationName,
    isLocating,
    detectLiveLocation,
    refreshData,
  } = useApp();

  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    medicines.forEach((m) => {
      counts[m.category] = (counts[m.category] || 0) + 1;
    });
    return counts;
  }, [medicines]);

  const categories = [
    { name: "Pain relief", count: categoryCounts["Pain relief"] || 0 },
    { name: "Antibiotic", count: categoryCounts["Antibiotic"] || 0 },
    { name: "Cold & flu", count: categoryCounts["Cold & flu"] || 0 },
    { name: "Allergy", count: categoryCounts["Allergy"] || 0 },
    { name: "Digestive", count: categoryCounts["Digestive"] || 0 },
    { name: "Cardiac", count: categoryCounts["Cardiac"] || 0 },
    { name: "Diabetes", count: categoryCounts["Diabetes"] || 0 },
    { name: "Nutritional", count: categoryCounts["Nutritional"] || 0 },
    { name: "Rare & Orphan", count: categoryCounts["Rare & Orphan"] || 0 },
  ];

  const popularMedicines = medicines.slice(0, 4);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative overflow-x-clip">
        {/* Subtle Ambient Healthcare Depth Orbs */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/4 w-96 h-96 rounded-full bg-clinical-100/60 blur-3xl -z-10 ms-float-slow"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-40 -right-24 w-80 h-80 rounded-full bg-teal-100/50 blur-3xl -z-10"
        />

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-16">
          {/* 3D Hero Section */}
          <section className="glass-panel rounded-3xl p-6 sm:p-10 relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-white via-white/95 to-clinical-50/60 pointer-events-none"
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center relative z-10">
              {/* Left Column: Readable Search & Discovery */}
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-clinical-700 bg-clinical-50/90 px-3.5 py-1.5 rounded-full border border-clinical-100 shadow-xs">
                  <Stethoscope size={14} className="text-teal-600" aria-hidden="true" />
                  <span>Next-Gen Community Pharmacy Intelligence</span>
                </div>

                <div className="space-y-3">
                  <h1 className="text-3xl sm:text-4xl lg:text-[2.85rem] font-extrabold text-navy-900 tracking-tight leading-[1.12]">
                    Verify nearby medicine stock.
                    <span className="block bg-gradient-to-r from-clinical-700 to-teal-600 bg-clip-text text-transparent mt-1">
                      Reserve &amp; pick up effortlessly.
                    </span>
                  </h1>
                  <p className="text-slate-600 text-sm sm:text-base leading-relaxed max-w-xl">
                    Discover verified pharmacy stock, compare transparent counter prices, and place an atomic 24-hour pickup hold before leaving home.
                  </p>
                </div>

                {/* Simple High-Clarity Search Control */}
                <div className="pt-1">
                  <SearchBox
                    large
                    placeholder="Search medicine (e.g. Dolo 650, Paracetamol), salt, or symptom..."
                  />
                </div>

                {/* Location & Map Actions */}
                <div className="flex items-center gap-3 text-xs pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => detectLiveLocation(true)}
                    disabled={isLocating}
                    className="inline-flex items-center gap-2 font-semibold text-navy-900 bg-white hover:bg-clinical-50 px-3.5 py-2 min-h-[40px] rounded-xl border border-slate-200 hover:border-clinical-100 shadow-xs transition-colors"
                    title="Detect your live GPS coordinates"
                  >
                    <LocateFixed
                      size={14}
                      aria-hidden="true"
                      className={`text-teal-600 shrink-0 ${isLocating ? "animate-spin" : ""}`}
                    />
                    <span>{isLocating ? "Detecting location..." : locationName}</span>
                    <span className="text-[10px] text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded font-bold uppercase">
                      GPS
                    </span>
                  </button>

                  <Link
                    to="/map"
                    className="inline-flex items-center gap-1.5 text-clinical-700 hover:text-navy-900 font-bold px-2.5 py-2 rounded-xl transition-colors"
                  >
                    <MapPin size={14} className="text-teal-600" aria-hidden="true" />
                    <span>Open 3D-Ready Map</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* Right Column: Interactive 3D Healthcare Showcase */}
              <div className="lg:col-span-5">
                <Hero3DShowcase
                  backendConnected={backendConnected}
                  medicines={medicines}
                  pharmacies={pharmacies}
                  loadingMedicines={loadingMedicines}
                />
              </div>
            </div>
          </section>

          {/* Health Categories with Subtle 3D Perspective Depth */}
          <MotionSection className="space-y-5">
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div>
                <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
                  Therapeutic Directory
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-navy-900 mt-0.5">
                  Browse by Health Category
                </h2>
              </div>
              <Link
                to="/search"
                className="text-xs sm:text-sm font-bold text-clinical-700 hover:text-navy-900 inline-flex items-center gap-1"
              >
                View complete catalog <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              {categories.map((cat) => (
                <PerspectiveCard key={cat.name} maxTiltDeg={4}>
                  <Link
                    to={`/search?category=${encodeURIComponent(cat.name)}`}
                    className="p-4 h-full flex flex-col justify-between group block"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="w-9 h-9 rounded-xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center shrink-0 group-hover:bg-navy-900 group-hover:text-teal-300 group-hover:border-navy-900 transition-colors">
                        <Pill size={16} aria-hidden="true" />
                      </span>
                      <span className="text-[11px] font-bold text-slate-600 tabular-nums bg-surface-canvas px-2.5 py-0.5 rounded-full border border-slate-200/70">
                        {cat.count}
                      </span>
                    </div>
                    <div className="mt-3.5">
                      <strong className="text-sm font-bold text-navy-900 group-hover:text-clinical-700 block transition-colors">
                        {cat.name}
                      </strong>
                      <span className="text-xs text-slate-500 inline-flex items-center gap-1 mt-0.5">
                        Explore <ChevronRight size={12} aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                </PerspectiveCard>
              ))}
            </div>
          </MotionSection>

          {/* Interactive 3D Medicine Cards */}
          <MotionSection className="space-y-5" delay={0.05}>
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div>
                <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
                  Frequent Formulations
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-navy-900 mt-0.5">
                  Most Searched Medicines
                </h2>
              </div>
              <Link
                to="/search"
                className="text-xs sm:text-sm font-bold text-clinical-700 hover:text-navy-900 inline-flex items-center gap-1"
              >
                Compare all stores <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {loadingMedicines && medicines.length === 0 ? (
              <CardSkeletonGrid count={4} columns="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" />
            ) : medicinesError && medicines.length === 0 ? (
              <ErrorState
                title="Unable to Load Medicines"
                message={medicinesError}
                onRetry={() => refreshData()}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {popularMedicines.map((med) => {
                  const saved = isMedicineSaved(med.id);
                  const inStockCount = pharmacies.filter((p) => {
                    const st = p.inventory?.[med.id];
                    return Boolean(
                      st &&
                        st.status !== "Out of stock" &&
                        st.status !== "Unknown" &&
                        (st.quantity ?? 0) > 0
                    );
                  }).length;

                  return (
                    <PerspectiveCard key={med.id} maxTiltDeg={5}>
                      <article className="p-5 h-full flex flex-col justify-between">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <RxBadge prescriptionRequired={med.prescriptionRequired} />
                            <button
                              type="button"
                              onClick={() => toggleSaveMedicine(med.id)}
                              aria-pressed={saved}
                              aria-label={
                                saved ? `Remove ${med.name} from saved` : `Save ${med.name}`
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            >
                              <Heart
                                size={16}
                                aria-hidden="true"
                                className={saved ? "text-rose-600 fill-rose-600" : ""}
                              />
                            </button>
                          </div>

                          <div>
                            <span className="text-[11px] font-semibold text-clinical-700">
                              {med.category} · {med.form}
                            </span>
                            <h3 className="text-base font-extrabold text-navy-900 mt-0.5">
                              <Link
                                to={`/medicine/${med.id}`}
                                className="hover:text-clinical-700 transition-colors"
                              >
                                {med.name}
                              </Link>
                            </h3>
                            <p className="text-xs text-slate-500 font-medium mt-0.5">
                              {med.generic} · {med.strength}
                            </p>
                            <p className="text-xs text-slate-600 line-clamp-2 pt-1.5 leading-relaxed">
                              {med.description}
                            </p>
                          </div>
                        </div>

                        <div className="border-t border-slate-100 pt-3.5 mt-4 flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">
                              From
                            </span>
                            <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                              ₹{med.basePrice}
                            </span>
                            <span className="block text-[11px] text-slate-500">
                              {inStockCount > 0 ? `${inStockCount} stores stocked` : "Check catalog"}
                            </span>
                          </div>

                          <Link to={`/medicine/${med.id}`} className="btn-secondary btn-sm">
                            Check Stock <ArrowRight size={12} aria-hidden="true" />
                          </Link>
                        </div>
                      </article>
                    </PerspectiveCard>
                  );
                })}
              </div>
            )}
          </MotionSection>

          {/* Layered Clinical Workflow Panel */}
          <MotionSection className="glass-panel rounded-3xl p-6 sm:p-10 space-y-7" delay={0.08}>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200/70 pb-6">
              <div className="space-y-1.5 max-w-xl">
                <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
                  Patient Workflow
                </span>
                <h2 className="text-2xl font-extrabold text-navy-900">
                  How MedStash Saves Pharmacy Trips
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  Verify stock before travelling, compare transparent counter rates, and collect with a digital pass code.
                </p>
              </div>
              <Link to="/search" className="btn-primary btn-sm self-start md:self-auto">
                Start Medication Search <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="med-depth-card bg-surface-canvas/90 space-y-2.5">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-navy-900 text-teal-300 font-extrabold text-xs tabular-nums shadow-xs">
                  01
                </span>
                <h3 className="text-sm font-bold text-navy-900">Search Brand or Molecule</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Query by brand name, active generic chemical salt, or symptom to surface neighborhood stock immediately.
                </p>
              </div>

              <div className="med-depth-card bg-surface-canvas/90 space-y-2.5">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-clinical-700 text-white font-extrabold text-xs tabular-nums shadow-xs">
                  02
                </span>
                <h3 className="text-sm font-bold text-navy-900">Compare Stores Transparently</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Inspect verified pharmacy status, unit counts, distance from GPS, data source, and counter prices side by side.
                </p>
              </div>

              <div className="med-depth-card bg-surface-canvas/90 space-y-2.5">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-teal-600 text-white font-extrabold text-xs tabular-nums shadow-xs">
                  03
                </span>
                <h3 className="text-sm font-bold text-navy-900">24-Hour Counter Hold</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Atomically lock your units with zero prepayment. Present your pass code at the chemist counter to collect.
                </p>
              </div>
            </div>
          </MotionSection>

          {/* Trust & Prescription Notice */}
          <MotionSection className="space-y-4" delay={0.1}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="med-depth-card flex items-center gap-3.5 p-4">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 border border-teal-100 flex items-center justify-center shrink-0">
                  <ShieldCheck size={20} aria-hidden="true" />
                </div>
                <div className="text-xs">
                  <strong className="text-navy-900 font-bold block text-sm">
                    Verified Transparency
                  </strong>
                  <span className="text-slate-600">
                    Clear separation of verified, OSM, and demo records
                  </span>
                </div>
              </div>

              <div className="med-depth-card flex items-center gap-3.5 p-4">
                <div className="w-10 h-10 rounded-xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center shrink-0">
                  <Clock size={20} aria-hidden="true" />
                </div>
                <div className="text-xs">
                  <strong className="text-navy-900 font-bold block text-sm">
                    Atomic Stock Holds
                  </strong>
                  <span className="text-slate-600">
                    Server-validated quantities prevent overselling
                  </span>
                </div>
              </div>

              <div className="med-depth-card flex items-center gap-3.5 p-4">
                <div className="w-10 h-10 rounded-xl bg-navy-50 text-navy-900 border border-navy-100 flex items-center justify-center shrink-0">
                  <ShoppingBag size={20} aria-hidden="true" />
                </div>
                <div className="text-xs">
                  <strong className="text-navy-900 font-bold block text-sm">
                    Pay at Counter
                  </strong>
                  <span className="text-slate-600">
                    No online booking fees; pay directly on pickup
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-clinical-50/80 border border-clinical-100 rounded-2xl p-4 sm:p-5 flex items-start gap-3 text-xs text-slate-700">
              <ShieldCheck
                size={18}
                className="text-clinical-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                <strong className="text-navy-900 font-bold">
                  Clinical &amp; Prescription Compliance:
                </strong>{" "}
                MedStash provides pharmacy stock discovery and pickup holds without selling medications online. Schedule H/Rx items require presenting a valid registered doctor&apos;s prescription at the chemist counter.
              </p>
            </div>
          </MotionSection>
        </main>
      </div>
    </MotionConfig>
  );
};
