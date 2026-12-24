import React, { useRef } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion, useScroll, useSpring } from "motion/react";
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
  Search,
  PackageCheck,
} from "lucide-react";
import { SearchBox } from "../components/SearchBox";
import { useApp } from "../context/AppContext";
import { RxBadge } from "../components/ui/Badge";
import { CardSkeletonGrid, ErrorState } from "../components/ui/StateViews";
import { Hero3DShowcase } from "../components/hero/Hero3DShowcase";
import { MotionSection } from "../components/ui/PerspectiveCard";
import { MagneticButton, SpatialCard } from "../components/ui";

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Search Brand or Molecule",
    description:
      "Query by brand name, active generic chemical salt, or symptom to surface neighborhood stock immediately.",
    icon: Search,
    badgeBg: "bg-[#0F766E] text-white border-[#115E59]",
    wellBg: "from-brand-50 to-white border-brand-200/80 text-brand-700",
  },
  {
    step: "02",
    title: "Hold at Counter",
    description:
      "Compare verified pharmacy status, unit counts, distance, and counter prices, then atomically lock your units with zero prepayment.",
    icon: ShieldCheck,
    badgeBg: "bg-[#0F766E] text-white border-[#115E59]",
    wellBg: "from-emeraldTrust-50 to-white border-emeraldTrust-100 text-emeraldTrust-700",
  },
  {
    step: "03",
    title: "Pick Up Effortlessly",
    description:
      "Present your digital pickup pass code at the chemist counter within your 24-hour hold window and pay directly on collection.",
    icon: PackageCheck,
    badgeBg: "bg-clinical-700 text-white border-clinical-600/60",
    wellBg: "from-clinical-50 to-white border-clinical-100 text-clinical-700",
  },
] as const;

const HowItWorksSection: React.FC = () => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start 0.85", "end 0.55"],
  });

  const progressScale = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 26,
    restDelta: 0.001,
  });

  return (
    <section
      ref={sectionRef}
      className="surface-glass rounded-3xl p-6 sm:p-10 space-y-8 relative"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200/70 pb-6">
        <div className="space-y-1.5 max-w-xl">
          <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
            Patient Workflow
          </span>
          <h2 className="text-2xl font-extrabold text-navy-900">
            How MedStash Saves Pharmacy Trips
          </h2>
          <p className="text-xs sm:text-sm text-ink-secondary">
            Verify stock before travelling, compare transparent counter rates, and collect with a digital pass code.
          </p>
        </div>
        <MagneticButton to="/search" variant="primary" size="sm" maxPull={3.5} className="self-start md:self-auto">
          Start Medication Search <ArrowRight size={13} aria-hidden="true" />
        </MagneticButton>
      </div>

      {/* Step Cards with Animated Connecting Depth Track */}
      <div className="relative">
        {/* Desktop horizontal connecting track */}
        <div
          aria-hidden="true"
          className="hidden md:block absolute top-[3.15rem] left-[16%] right-[16%] h-[3px] rounded-full bg-slate-200/80 overflow-hidden z-0"
        >
          <motion.div
            className="h-full w-full origin-left bg-gradient-to-r from-navy-800 via-brand-500 to-clinical-600 rounded-full"
            style={prefersReducedMotion ? { scaleX: 1 } : { scaleX: progressScale }}
          />
        </div>

        {/* Mobile vertical connecting track */}
        <div
          aria-hidden="true"
          className="md:hidden absolute top-6 bottom-6 left-[2.15rem] w-[3px] rounded-full bg-slate-200/80 overflow-hidden z-0"
        >
          <motion.div
            className="w-full h-full origin-top bg-gradient-to-b from-navy-800 via-brand-500 to-clinical-600 rounded-full"
            style={prefersReducedMotion ? { scaleY: 1 } : { scaleY: progressScale }}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 relative z-10">
          {HOW_IT_WORKS_STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.step}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  duration: 0.42,
                  delay: prefersReducedMotion ? 0 : idx * 0.09,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="h-full"
              >
                <SpatialCard
                  surface="elevated"
                  maxTiltDeg={5}
                  className="p-5 sm:p-6 flex flex-col gap-4 group"
                >
                  <div className="flex items-center justify-between gap-3">
                    {/* Raised frosted icon well */}
                    <div
                      className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${item.wellBg} border shadow-contact-sm specular-top-edge flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-0.5`}
                    >
                      <Icon size={20} aria-hidden="true" />
                    </div>
                    <span
                      className={`inline-flex items-center justify-center px-2.5 py-1 rounded-full border font-extrabold text-[11px] tabular-nums shadow-contact-sm ${item.badgeBg}`}
                    >
                      Step {item.step}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-navy-900 group-hover:text-brand-700 transition-colors">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-ink-secondary leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </SpatialCard>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export const Home: React.FC = () => {
  const {
    medicines,
    loadingMedicines,
    medicinesError,
    backendConnected,
    connectionState,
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
    <div className="relative overflow-x-clip">
      {/* Subtle Ambient Healthcare Depth Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/4 w-96 h-96 rounded-full bg-brand-100/55 blur-3xl -z-10 ms-float-slow"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-44 -right-24 w-80 h-80 rounded-full bg-clinical-100/50 blur-3xl -z-10"
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-10 space-y-14 sm:space-y-16">
        {/* Interactive 3D Hero Stage — balanced to fit cleanly above the fold */}
        <section className="relative surface-glass rounded-3xl p-5 sm:p-8 lg:p-9 lg:pb-12">
          {/* Clipped soft gradient backdrop inside rounded frame */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none"
          >
            <div className="absolute inset-0 bg-gradient-to-br from-white/95 via-white/85 to-brand-50/55" />
            <div className="absolute -top-28 -left-24 w-72 h-72 rounded-full bg-brand-100/45 blur-3xl" />
            <div className="absolute -bottom-28 right-1/4 w-72 h-72 rounded-full bg-clinical-100/40 blur-3xl" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-center relative z-10">
            {/* Left Column: High-Contrast Copy, Focus-Plane Quick Search & Primary CTAs */}
            <div className="lg:col-span-6 xl:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-brand-800 bg-brand-50/90 px-3.5 py-1.5 rounded-full border border-brand-200/80 shadow-contact-sm">
                <Stethoscope size={14} className="text-brand-600" aria-hidden="true" />
                <span>Next-Gen Community Pharmacy Intelligence</span>
              </div>

              <div className="space-y-2.5">
                <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] xl:text-[2.9rem] font-extrabold text-[#0F172A] tracking-tight leading-[1.12]">
                  Verify nearby medicine stock.
                  <span className="block bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#1D4ED8] bg-clip-text text-transparent mt-1 pb-1.5">
                    Reserve &amp; pick up effortlessly.
                  </span>
                </h1>
                <p className="text-ink-secondary text-sm sm:text-base leading-relaxed max-w-xl">
                  Discover verified pharmacy stock, compare transparent counter prices, and place an atomic 24-hour pickup hold before leaving home.
                </p>
              </div>

              {/* Instant Medicine Quick-Search elevated on a glowing focus plane */}
              <div className="relative pt-1 max-w-2xl">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1.5 rounded-[22px] bg-gradient-to-r from-brand-300/35 via-brand-200/25 to-clinical-200/35 blur-md"
                />
                <div className="relative bg-white/95 rounded-2xl p-1.5 border border-white shadow-contact-md ring-1 ring-brand-500/10">
                  <SearchBox
                    large
                    placeholder="Search medicine (e.g. Dolo 650, Paracetamol), salt, or symptom..."
                  />
                </div>
              </div>

              {/* Primary CTA, GPS Location & Map Links */}
              <div className="flex items-center gap-2.5 sm:gap-3 text-xs pt-0.5 flex-wrap">
                <MagneticButton to="/search" variant="emerald" size="md" maxPull={4}>
                  <Search size={15} aria-hidden="true" />
                  <span>Find Medicine</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </MagneticButton>

                <button
                  type="button"
                  onClick={() => detectLiveLocation(true)}
                  disabled={isLocating}
                  className="inline-flex items-center gap-2 font-semibold text-navy-900 bg-white hover:bg-brand-50 px-3.5 py-2 min-h-[40px] rounded-xl border border-slate-200/90 hover:border-brand-200 shadow-contact-sm transition-colors"
                  title="Detect your live GPS coordinates"
                >
                  <LocateFixed
                    size={14}
                    aria-hidden="true"
                    className={`text-brand-600 shrink-0 ${isLocating ? "animate-spin" : ""}`}
                  />
                  <span className="max-w-[140px] truncate">
                    {isLocating ? "Detecting..." : locationName}
                  </span>
                  <span className="text-[10px] text-brand-800 bg-brand-50 border border-brand-200/80 px-1.5 py-0.5 rounded font-bold uppercase">
                    GPS
                  </span>
                </button>

                <Link
                  to="/map"
                  className="inline-flex items-center gap-1.5 text-clinical-700 hover:text-navy-900 font-bold px-2.5 py-2 rounded-xl transition-colors"
                >
                  <MapPin size={14} className="text-brand-600" aria-hidden="true" />
                  <span>Open Map</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Right Column: Interactive Lazy-Loaded 3D Showcase + Floating Sample Preview */}
            <div className="lg:col-span-6 xl:col-span-5">
              <Hero3DShowcase
                backendConnected={backendConnected}
                connectionState={connectionState}
                medicines={medicines}
                pharmacies={pharmacies}
                loadingMedicines={loadingMedicines}
              />
            </div>
          </div>
        </section>

        {/* Health Categories with SpatialCard Tilt */}
        <MotionSection className="space-y-5">
          <div className="flex items-end justify-between gap-4 flex-wrap">
            <div>
              <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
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
              <SpatialCard key={cat.name} maxTiltDeg={4} surface="elevated">
                <Link
                  to={`/search?category=${encodeURIComponent(cat.name)}`}
                  className="p-4 h-full flex flex-col justify-between group block"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#E6F4F1] to-white text-[#0F766E] border border-[#99F6E4] shadow-contact-sm flex items-center justify-center shrink-0 group-hover:bg-none group-hover:bg-[#0F766E] group-hover:text-white group-hover:border-[#0F766E] transition-colors">
                      <Pill size={16} aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-bold text-ink-secondary tabular-nums bg-surface-base px-2.5 py-0.5 rounded-full border border-slate-200/70">
                      {cat.count}
                    </span>
                  </div>
                  <div className="mt-3.5">
                    <strong className="text-sm font-bold text-navy-900 group-hover:text-brand-700 block transition-colors">
                      {cat.name}
                    </strong>
                    <span className="text-xs text-ink-muted inline-flex items-center gap-1 mt-0.5">
                      Explore <ChevronRight size={12} aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </SpatialCard>
            ))}
          </div>
        </MotionSection>

        {/* Interactive 3D Medicine Cards */}
        <MotionSection className="space-y-5" delay={0.04}>
          <div className="flex items-end justify-between gap-4 flex-wrap">
            <div>
              <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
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
                  <SpatialCard key={med.id} maxTiltDeg={5} surface="elevated">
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
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#991B1B] hover:bg-[#FEF2F2] transition-colors"
                          >
                            <Heart
                              size={16}
                              aria-hidden="true"
                              className={saved ? "text-alert-coral fill-alert-coral" : ""}
                            />
                          </button>
                        </div>

                        <div>
                          <span className="text-[11px] font-semibold text-brand-700">
                            {med.category} · {med.form}
                          </span>
                          <h3 className="text-base font-extrabold text-navy-900 mt-0.5">
                            <Link
                              to={`/medicine/${med.id}`}
                              className="hover:text-brand-700 transition-colors"
                            >
                              {med.name}
                            </Link>
                          </h3>
                          <p className="text-xs text-ink-muted font-medium mt-0.5">
                            {med.generic} · {med.strength}
                          </p>
                          <p className="text-xs text-ink-secondary line-clamp-2 pt-1.5 leading-relaxed">
                            {med.description}
                          </p>
                        </div>
                      </div>

                      <div className="border-t border-slate-100 pt-3.5 mt-4 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] text-ink-muted block uppercase font-bold tracking-wider">
                            From
                          </span>
                          <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                            ₹{med.basePrice}
                          </span>
                          <span className="block text-[11px] text-ink-muted">
                            {inStockCount > 0 ? `${inStockCount} stores stocked` : "Check catalog"}
                          </span>
                        </div>

                        <Link to={`/medicine/${med.id}`} className="btn-secondary btn-sm">
                          Check Stock <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      </div>
                    </article>
                  </SpatialCard>
                );
              })}
            </div>
          )}
        </MotionSection>

        {/* Scroll-Linked "How It Works" Section */}
        <HowItWorksSection />

        {/* Trust & Prescription Notice with Raised Frosted Icon Wells */}
        <MotionSection className="space-y-4" delay={0.06}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SpatialCard surface="elevated" maxTiltDeg={4} className="p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-brand-50 to-white text-brand-700 border border-brand-200/80 shadow-contact-sm specular-top-edge flex items-center justify-center shrink-0">
                <ShieldCheck size={20} aria-hidden="true" />
              </div>
              <div className="text-xs">
                <strong className="text-navy-900 font-bold block text-sm">
                  Verified Transparency
                </strong>
                <span className="text-ink-secondary">
                  Clear separation of verified, OSM, and demo records
                </span>
              </div>
            </SpatialCard>

            <SpatialCard surface="elevated" maxTiltDeg={4} className="p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emeraldTrust-50 to-white text-emeraldTrust-700 border border-emeraldTrust-100 shadow-contact-sm specular-top-edge flex items-center justify-center shrink-0">
                <Clock size={20} aria-hidden="true" />
              </div>
              <div className="text-xs">
                <strong className="text-navy-900 font-bold block text-sm">
                  Atomic Stock Holds
                </strong>
                <span className="text-ink-secondary">
                  Server-validated quantities prevent overselling
                </span>
              </div>
            </SpatialCard>

            <SpatialCard surface="elevated" maxTiltDeg={4} className="p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-navy-50 to-white text-navy-900 border border-navy-100 shadow-contact-sm specular-top-edge flex items-center justify-center shrink-0">
                <ShoppingBag size={20} aria-hidden="true" />
              </div>
              <div className="text-xs">
                <strong className="text-navy-900 font-bold block text-sm">
                  Pay at Counter
                </strong>
                <span className="text-ink-secondary">
                  No online booking fees; pay directly on pickup
                </span>
              </div>
            </SpatialCard>
          </div>

          <div className="bg-clinical-50/80 border border-clinical-100 rounded-2xl p-4 sm:p-5 flex items-start gap-3 text-xs text-ink-secondary">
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
  );
};
