import React, { useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Heart,
  ShoppingBag,
  Clock,
  MapPin,
  Phone,
  Trash2,
  ArrowRight,
  ShieldCheck,
  CheckCheck,
  Search,
  Bell,
  BellOff,
  Check,
  PackageCheck,
  ChevronDown,
  ChevronUp,
  Sparkles,
  ReceiptText,
  XCircle,
} from "lucide-react";
import { useApp, Reservation } from "../context/AppContext";
import { Badge, ReservationStatusBadge, RxBadge } from "../components/ui/Badge";
import { DialogModal } from "../components/ui/DialogModal";
import { CardSkeletonGrid, ErrorState } from "../components/ui/StateViews";
import { CounterHoldPass, MagneticButton, SpatialCard } from "../components/ui";
import { getHoldTimeInfo } from "../utils/holdTime";

const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.72 };
const PANEL_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Gentle ~500ms ease-out numeric counter for KPI tiles.
 * Renders final value immediately when prefers-reduced-motion is active.
 */
const AnimatedCounter: React.FC<{ value: number; className?: string }> = ({
  value,
  className = "",
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [display, setDisplay] = useState<number>(prefersReducedMotion ? value : 0);

  useEffect(() => {
    if (prefersReducedMotion || value === 0) {
      setDisplay(value);
      return;
    }
    const duration = 500;
    const start = performance.now();
    const from = 0;
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(elapsed / duration, 1);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, prefersReducedMotion]);

  return <span className={`tabular-nums ${className}`}>{display}</span>;
};

function computeHoldWindow(reservation: Reservation): {
  fraction: number;
  label: string;
  tone: "healthy" | "warning" | "critical";
  isParsed: boolean;
} {
  const info = getHoldTimeInfo(reservation);
  const tone =
    info.tone === "coral" || info.isExpired
      ? "critical"
      : info.tone === "amber"
      ? "warning"
      : "healthy";
  return {
    fraction: info.fraction,
    label: info.compactLabel,
    tone,
    isParsed: info.isParsed,
  };
}

const HoldRadialRing: React.FC<{ reservation: Reservation }> = ({ reservation }) => {
  const prefersReducedMotion = useReducedMotion();
  const hold = useMemo(() => computeHoldWindow(reservation), [reservation]);

  const size = 56;
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - hold.fraction);

  const ringColor =
    hold.tone === "critical"
      ? "#E14D43"
      : hold.tone === "warning"
      ? "#D97706"
      : "#0D9488";
  const trackColor =
    hold.tone === "critical"
      ? "rgba(225, 77, 67, 0.16)"
      : hold.tone === "warning"
      ? "rgba(217, 119, 6, 0.18)"
      : "rgba(13, 148, 136, 0.15)";
  const badgeClasses =
    hold.tone === "critical"
      ? "text-alert-coral-ink bg-alert-coral-bg border-alert-coral-border"
      : hold.tone === "warning"
      ? "text-alert-amber-ink bg-alert-amber-bg border-alert-amber-border"
      : "text-brand-800 bg-brand-50 border-brand-200/80";

  return (
    <div className="flex items-center gap-3 shrink-0">
      <div className="relative w-14 h-14 flex items-center justify-center">
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={trackColor}
            strokeWidth={stroke}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={prefersReducedMotion ? { strokeDashoffset: targetOffset } : { strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 0.7, ease: PANEL_EASE }}
          />
        </svg>
        <Clock
          size={16}
          aria-hidden="true"
          style={{ color: ringColor }}
          className="absolute"
        />
      </div>
      <div className="text-xs">
        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
          Hold Window
        </span>
        <span
          className={`inline-flex items-center px-2 py-0.5 mt-0.5 rounded-full border text-[11px] font-bold tabular-nums ${badgeClasses}`}
        >
          {hold.label}
        </span>
      </div>
    </div>
  );
};

const LayeredEmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  ctaLabel?: string;
  ctaTo?: string;
}> = ({ icon, title, description, ctaLabel, ctaTo }) => (
  <div className="surface-glass rounded-3xl p-8 sm:p-10 text-center space-y-4">
    <div className="relative w-20 h-20 mx-auto flex items-center justify-center" aria-hidden="true">
      <span className="absolute inset-0 rounded-3xl bg-brand-100/60 rotate-6 border border-brand-200/70" />
      <span className="absolute inset-1 rounded-3xl bg-clinical-50/70 -rotate-6 border border-clinical-100" />
      <span className="relative w-14 h-14 rounded-2xl bg-white shadow-contact-md border border-slate-200/80 specular-top-edge flex items-center justify-center text-brand-700">
        {icon}
      </span>
    </div>
    <div className="space-y-1.5 max-w-md mx-auto">
      <h3 className="text-base sm:text-lg font-extrabold text-navy-900">{title}</h3>
      <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">{description}</p>
    </div>
    {ctaLabel && ctaTo && (
      <div className="pt-1 flex justify-center">
        <MagneticButton to={ctaTo} variant="emerald" size="md" maxPull={4}>
          <Search size={14} aria-hidden="true" />
          <span>{ctaLabel}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </MagneticButton>
      </div>
    )}
  </div>
);

const HistoryTimelineItem: React.FC<{
  reservation: Reservation;
  onViewPass: (res: Reservation) => void;
}> = ({ reservation, onViewPass }) => {
  const [expanded, setExpanded] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const isPickedUp = reservation.status === "Picked Up";

  return (
    <li className="relative pl-8">
      {/* Timeline Node */}
      <span
        aria-hidden="true"
        className={`absolute left-0 top-3.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shadow-contact-sm ${
          isPickedUp
            ? "bg-emeraldTrust-50 border-emeraldTrust-600 text-emeraldTrust-700"
            : "bg-slate-100 border-slate-400 text-slate-600"
        }`}
      >
        {isPickedUp ? <Check size={11} /> : <XCircle size={11} />}
      </span>

      <div className="surface-elevated rounded-2xl p-3.5 sm:p-4 transition-colors hover:border-brand-200/80">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="w-full text-left flex items-center justify-between gap-3 flex-wrap"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <strong className="text-sm font-bold text-navy-900 truncate">
                {reservation.medicineName}
              </strong>
              {reservation.medicineStrength && (
                <span className="text-[11px] text-ink-muted font-medium">
                  {reservation.medicineStrength}
                </span>
              )}
              <ReservationStatusBadge status={reservation.status} />
            </div>
            <span className="text-xs text-ink-secondary block truncate">
              {reservation.pharmacyName} · {reservation.timeSlot || (reservation.createdAt || "").slice(0, 10)}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-sm font-extrabold text-navy-900 tabular-nums">
              ₹{reservation.totalPrice}
            </span>
            <span className="p-1.5 rounded-lg bg-surface-base border border-slate-200/80 text-ink-muted">
              {expanded ? (
                <ChevronUp size={14} aria-hidden="true" />
              ) : (
                <ChevronDown size={14} aria-hidden="true" />
              )}
            </span>
          </div>
        </button>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: PANEL_EASE }}
              className="mt-3 pt-3 border-t border-slate-100 text-xs space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-surface-base/80 rounded-xl p-3 border border-slate-200/70">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    Pass Code
                  </span>
                  <span className="font-mono font-bold text-navy-900 tabular-nums">
                    {reservation.code}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    Line Breakdown
                  </span>
                  <span className="font-semibold text-navy-900 tabular-nums">
                    {reservation.quantity} × ₹{reservation.unitPrice} = ₹{reservation.totalPrice}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    {isPickedUp ? "Verified At" : "Created At"}
                  </span>
                  <span className="font-semibold text-ink-secondary">
                    {(isPickedUp && reservation.verifiedAt
                      ? reservation.verifiedAt
                      : reservation.createdAt
                    ).slice(0, 16).replace("T", " ")}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-ink-muted flex items-center gap-1 min-w-0">
                  <MapPin size={12} className="text-brand-600 shrink-0" aria-hidden="true" />
                  <span className="truncate">{reservation.pharmacyAddress}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onViewPass(reservation)}
                  className="btn-outline btn-sm min-h-[32px]"
                >
                  <ReceiptText size={13} aria-hidden="true" />
                  <span>View Receipt / Pass</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </li>
  );
};

export const Dashboard: React.FC = () => {
  const {
    currentUser,
    medicines,
    pharmacies,
    reservations,
    loadingReservations,
    reservationsError,
    refreshData,
    cancelReservation,
    savedMedicineIds,
    savedMedicinesList,
    toggleSaveMedicine,
    toggleMedicineAlert,
    alertPreferences,
    updateAlertPreferences,
    notifications,
    unreadNotifsCount,
    markNotificationsAsRead,
    markNotificationRead,
    openReservationModal,
    addToast,
  } = useApp();

  const prefersReducedMotion = useReducedMotion();

  const [activeTab, setActiveTab] = useState<"reservations" | "saved" | "alerts">("reservations");
  const [selectedPass, setSelectedPass] = useState<Reservation | null>(null);
  const [busyReservationId, setBusyReservationId] = useState<string | null>(null);
  const [notifFilter, setNotifFilter] = useState<"all" | "availability_alert">("all");
  const [draftPrefs, setDraftPrefs] = useState(alertPreferences);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const passDialogTitleId = useId();

  useEffect(() => {
    setDraftPrefs(alertPreferences);
  }, [alertPreferences]);

  if (!currentUser) {
    return (
      <main id="main-content" className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="med-card p-8 space-y-4">
          <h1 className="text-xl font-extrabold text-[#0F172A]">Sign in required</h1>
          <p className="text-sm text-[#475569]">
            Your session expired or was signed out. Please sign in again to view your dashboard.
          </p>
          <Link to="/login?redirect=/dashboard" className="btn-primary inline-flex justify-center">
            Go to Sign In
          </Link>
        </div>
      </main>
    );
  }

  // Strictly real dashboard records (no fabricated data)
  const activeHolds = reservations.filter(
    (r) => r.status === "Confirmed" || r.status === "Ready for pickup"
  );
  const completedPickups = reservations.filter((r) => r.status === "Picked Up");
  const cancelledHolds = reservations.filter((r) => r.status === "Cancelled");
  const historyItems = [...completedPickups, ...cancelledHolds];
  const savedMedicines = medicines.filter((m) => savedMedicineIds.includes(m.id));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Patient Portal Header */}
      <section className="surface-glass rounded-3xl p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold text-brand-700 uppercase tracking-wider block">
            Patient Workspace
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900 tracking-tight">
            Welcome, {currentUser.name}
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary">
            Track your active counter holds, digital pickup passes, and saved medications.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-3 bg-white/90 border border-slate-200/90 rounded-2xl px-4 py-2 text-xs shadow-contact-sm">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white font-extrabold flex items-center justify-center text-xs shrink-0">
              {(currentUser.name || "PT").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <strong className="block text-navy-900 font-bold truncate">{currentUser.name}</strong>
              <span className="text-ink-muted truncate block">{currentUser.email}</span>
            </div>
          </div>

          <MagneticButton to="/search" variant="emerald" size="sm" maxPull={3.5}>
            <Search size={14} aria-hidden="true" />
            <span>Find Medicine</span>
          </MagneticButton>
        </div>
      </section>

      {/* Spatial Bento KPI Strip (asymmetric on desktop, compact scannable on mobile) */}
      <section aria-label="Account summary" className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Hero Bento Tile: Active Holds */}
        <div className="lg:col-span-5">
          <SpatialCard
            surface="glass"
            maxTiltDeg={4}
            className="p-5 sm:p-6 flex items-center justify-between gap-4 bg-gradient-to-br from-white/95 via-white/90 to-brand-50/70"
          >
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-700">
                <Sparkles size={12} aria-hidden="true" /> Active Holds
              </span>
              <span className="text-3xl sm:text-4xl font-extrabold text-navy-900 block leading-none">
                <AnimatedCounter value={activeHolds.length} />
              </span>
              <span className="text-xs text-ink-secondary block">
                {activeHolds.length > 0
                  ? "Ready for counter verification & pickup"
                  : "No live holds right now"}
              </span>
            </div>
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-tactile specular-top-edge flex items-center justify-center shrink-0">
              <ShoppingBag size={24} aria-hidden="true" />
            </div>
          </SpatialCard>
        </div>

        {/* Supporting Bento Tiles */}
        <div className="lg:col-span-7 grid grid-cols-3 gap-3 sm:gap-4">
          <SpatialCard surface="elevated" maxTiltDeg={4} className="p-3.5 sm:p-5 flex flex-col justify-between gap-3">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-br from-emeraldTrust-50 to-white text-emeraldTrust-700 border border-emeraldTrust-100 shadow-contact-sm flex items-center justify-center shrink-0">
              <PackageCheck size={18} aria-hidden="true" />
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-extrabold text-navy-900 block leading-none">
                <AnimatedCounter value={completedPickups.length} />
              </span>
              <span className="text-[11px] sm:text-xs text-ink-secondary font-semibold mt-1 block">
                Completed Pickups
              </span>
            </div>
          </SpatialCard>

          <SpatialCard surface="elevated" maxTiltDeg={4} className="p-3.5 sm:p-5 flex flex-col justify-between gap-3">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-br from-alert-coral-bg to-white text-alert-coral border border-alert-coral-border shadow-contact-sm flex items-center justify-center shrink-0">
              <Heart size={18} aria-hidden="true" />
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-extrabold text-navy-900 block leading-none">
                <AnimatedCounter value={savedMedicines.length} />
              </span>
              <span className="text-[11px] sm:text-xs text-ink-secondary font-semibold mt-1 block">
                Saved Medicines
              </span>
            </div>
          </SpatialCard>

          <SpatialCard surface="elevated" maxTiltDeg={4} className="p-3.5 sm:p-5 flex flex-col justify-between gap-3">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-br from-clinical-50 to-white text-clinical-700 border border-clinical-100 shadow-contact-sm flex items-center justify-center shrink-0">
              <ShieldCheck size={18} aria-hidden="true" />
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-extrabold text-navy-900 block leading-none">
                <AnimatedCounter value={pharmacies.length} />
              </span>
              <span className="text-[11px] sm:text-xs text-ink-secondary font-semibold mt-1 block">
                Listed Pharmacies
              </span>
            </div>
          </SpatialCard>
        </div>
      </section>

      {/* Morphing Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Patient dashboard sections"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0]"
      >
        {(
          [
            {
              key: "reservations",
              label: `My Holds (${activeHolds.length})`,
              icon: ShoppingBag,
            },
            {
              key: "saved",
              label: `Saved Medicines (${savedMedicines.length})`,
              icon: Heart,
            },
            {
              key: "alerts",
              label: "Availability Alerts",
              icon: Bell,
              badge: unreadNotifsCount,
            },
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
                  layoutId="dashboard-tab-pill"
                  transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-xl bg-[#0F766E] shadow-contact-sm specular-top-edge"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <Icon size={15} aria-hidden="true" />
                <span>{tab.label}</span>
                {"badge" in tab && tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 text-[11px] font-bold rounded-full tabular-nums leading-none ${
                      active ? "bg-white text-[#0F766E]" : "bg-[#0F766E] text-white"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Active Holds & Pickup History Timeline */}
      {activeTab === "reservations" && (
        <div role="tabpanel" className="space-y-6">
          {/* Active Holds Interactive Stack */}
          <section className="space-y-3.5">
            {loadingReservations && reservations.length === 0 ? (
              <CardSkeletonGrid count={2} columns="grid-cols-1" variant="store" showColdStartHint />
            ) : reservationsError && reservations.length === 0 ? (
              <ErrorState
                title="Could Not Load Reservations"
                message={reservationsError}
                onRetry={() => refreshData()}
              />
            ) : activeHolds.length === 0 ? (
              <LayeredEmptyState
                icon={<ShoppingBag size={24} />}
                title="No Active Medicine Holds"
                description="Search nearby pharmacies to place a free counter hold without prepayment and unlock your instant pickup pass."
                ctaLabel="Find & Reserve Medicine"
                ctaTo="/search"
              />
            ) : (
              <div className="space-y-4">
                {activeHolds.map((res, idx) => (
                  <motion.div
                    key={res.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.26,
                      delay: prefersReducedMotion ? 0 : Math.min(idx * 0.05, 0.25),
                      ease: PANEL_EASE,
                    }}
                  >
                    <SpatialCard
                      surface="elevated"
                      maxTiltDeg={2.5}
                      className="p-5 sm:p-6 space-y-4 border-brand-200/80"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[11px] text-ink-muted uppercase font-bold tracking-wider">
                              Counter Hold Pass
                            </span>
                            <strong className="font-mono text-base font-extrabold text-navy-900 bg-surface-base px-3 py-1 rounded-xl border border-slate-200 tabular-nums">
                              {res.code}
                            </strong>
                            <ReservationStatusBadge status={res.status} />
                          </div>
                        </div>

                        <HoldRadialRing reservation={res} />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div className="space-y-1">
                          <span className="text-ink-muted uppercase font-bold text-[10px] tracking-wider block">
                            Medication
                          </span>
                          <strong className="text-sm text-navy-900 block font-extrabold">
                            {res.medicineName}
                          </strong>
                          <span className="text-ink-secondary block">
                            {res.medicineStrength} · Qty:{" "}
                            <strong className="text-navy-900 tabular-nums">{res.quantity}</strong>
                          </span>
                        </div>

                        <div className="space-y-1">
                          <span className="text-ink-muted uppercase font-bold text-[10px] tracking-wider block">
                            Pickup Pharmacy
                          </span>
                          <strong className="text-sm text-navy-900 block font-extrabold">
                            {res.pharmacyName}
                          </strong>
                          <span className="text-ink-secondary flex items-start gap-1">
                            <MapPin
                              size={12}
                              className="text-brand-600 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{res.pharmacyAddress}</span>
                          </span>
                        </div>

                        <div className="sm:text-right space-y-0.5">
                          <span className="text-ink-muted uppercase font-bold text-[10px] tracking-wider block">
                            Pay at Counter
                          </span>
                          <strong className="text-2xl font-extrabold text-navy-900 tabular-nums block">
                            ₹{res.totalPrice}
                          </strong>
                          <span className="text-ink-muted text-[11px] tabular-nums">
                            ₹{res.unitPrice} per unit
                          </span>
                        </div>
                      </div>

                      <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                        {res.pharmacyPhone ? (
                          <a
                            href={`tel:${res.pharmacyPhone.replace(/[^0-9+]/g, "")}`}
                            className="btn-outline btn-sm"
                          >
                            <Phone size={13} aria-hidden="true" /> Call Store
                          </a>
                        ) : (
                          <span />
                        )}

                        <div className="flex items-center gap-2 flex-wrap">
                          <MagneticButton
                            type="button"
                            variant="emerald"
                            size="sm"
                            maxPull={3}
                            onClick={() => setSelectedPass(res)}
                          >
                            <ReceiptText size={13} aria-hidden="true" />
                            <span>Show Pickup Pass</span>
                          </MagneticButton>

                          <button
                            type="button"
                            disabled={busyReservationId === res.id}
                            onClick={async () => {
                              if (busyReservationId) return;
                              setBusyReservationId(res.id);
                              try {
                                await cancelReservation(res.id);
                              } catch {
                                // Toast handled by AppContext
                              } finally {
                                setBusyReservationId(null);
                              }
                            }}
                            className="btn-danger btn-sm"
                          >
                            {busyReservationId === res.id ? "Cancelling..." : "Cancel Hold"}
                          </button>
                        </div>
                      </div>
                    </SpatialCard>
                  </motion.div>
                ))}
              </div>
            )}
          </section>

          {/* Interactive Pickup History Vertical Timeline */}
          {historyItems.length > 0 && (
            <section className="space-y-3.5 pt-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-navy-900">
                  Pickup &amp; Hold History ({historyItems.length})
                </h2>
                <span className="text-[11px] font-medium text-ink-muted">
                  Tap any row for receipt details
                </span>
              </div>

              <div className="relative">
                {/* Vertical Timeline Spine */}
                <div
                  aria-hidden="true"
                  className="absolute left-[9px] top-4 bottom-4 w-[2px] bg-gradient-to-b from-emeraldTrust-200 via-slate-200 to-transparent"
                />
                <ul className="space-y-3">
                  {historyItems.map((item) => (
                    <HistoryTimelineItem
                      key={item.id}
                      reservation={item}
                      onViewPass={(res) => setSelectedPass(res)}
                    />
                  ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: Saved Medicines */}
      {activeTab === "saved" && (
        <div role="tabpanel">
          {savedMedicines.length === 0 ? (
            <LayeredEmptyState
              icon={<Heart size={24} />}
              title="No Saved Medications Yet"
              description="Save routine prescriptions or household medicines to compare nearby counter prices in one tap."
              ctaLabel="Browse Medicines"
              ctaTo="/search"
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {savedMedicines.map((med) => {
                const knownPrices = pharmacies
                  .map((p) => p.inventory[med.id]?.price)
                  .filter((p): p is number => typeof p === "number");
                const lowest = knownPrices.length > 0 ? Math.min(...knownPrices) : med.basePrice;
                const stockedPharmacy = pharmacies.find((p) => {
                  const st = p.inventory[med.id];
                  return Boolean(
                    st &&
                      st.status !== "Out of stock" &&
                      st.status !== "Unknown" &&
                      (st.quantity ?? 0) > 0 &&
                      st.price !== null
                  );
                });

                return (
                  <SpatialCard
                    key={med.id}
                    surface="elevated"
                    maxTiltDeg={4}
                    className="p-5 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-navy-900 bg-surface-base px-2.5 py-0.5 rounded-full border border-slate-200">
                            {med.category}
                          </span>
                          <RxBadge prescriptionRequired={med.prescriptionRequired} />
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSaveMedicine(med.id)}
                          className="text-[#64748B] hover:text-[#991B1B] hover:bg-[#FEF2F2] p-1.5 rounded-lg transition-colors"
                          aria-label={`Remove ${med.name} from saved medicines`}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>

                      <div>
                        <h2 className="text-base font-extrabold text-navy-900">
                          <Link
                            to={`/medicine/${med.id}`}
                            className="hover:text-brand-700 transition-colors"
                          >
                            {med.name}
                          </Link>
                        </h2>
                        <p className="text-xs text-ink-muted font-medium">
                          {med.generic} · {med.strength}
                        </p>
                        <p className="text-xs text-ink-secondary line-clamp-2 pt-1 leading-relaxed">
                          {med.description}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-[10px] text-ink-muted block uppercase font-bold tracking-wider">
                          Price From
                        </span>
                        <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                          ₹{lowest}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(() => {
                          const savedRec = savedMedicinesList.find((s) => s.medicineId === med.id);
                          const alertOn = savedRec ? savedRec.alertEnabled : true;
                          return (
                            <button
                              type="button"
                              aria-pressed={alertOn}
                              onClick={() => toggleMedicineAlert(med.id, !alertOn).catch(() => {})}
                              className={`btn-outline btn-sm ${
                                alertOn ? "text-brand-800 border-brand-200 bg-brand-50/70" : ""
                              }`}
                              title={alertOn ? "Pause stock alerts" : "Enable stock alerts"}
                            >
                              {alertOn ? (
                                <Bell size={13} aria-hidden="true" />
                              ) : (
                                <BellOff size={13} aria-hidden="true" />
                              )}
                              <span>{alertOn ? "Alerts On" : "Paused"}</span>
                            </button>
                          );
                        })()}
                        <Link to={`/medicine/${med.id}`} className="btn-outline btn-sm">
                          Details
                        </Link>
                        <button
                          type="button"
                          disabled={!stockedPharmacy}
                          onClick={() =>
                            stockedPharmacy && openReservationModal(med, stockedPharmacy)
                          }
                          className="btn-primary btn-sm"
                        >
                          Reserve
                        </button>
                      </div>
                    </div>
                  </SpatialCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Availability Alerts & Preferences */}
      {activeTab === "alerts" && (
        <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Notification History */}
          <section className="lg:col-span-7 surface-elevated rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-extrabold text-navy-900">
                  Notification History ({notifications.length})
                </h2>
                <p className="text-xs text-ink-secondary">
                  Real-time alerts emitted when participating pharmacies update stock or pricing.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter notifications"
                  value={notifFilter}
                  onChange={(e) =>
                    setNotifFilter(e.target.value as "all" | "availability_alert")
                  }
                  className="px-2.5 py-1.5 bg-white border border-[#CBD5E1] rounded-xl text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#99F6E4]/60"
                >
                  <option value="all">All Notifications</option>
                  <option value="availability_alert">Availability Alerts Only</option>
                </select>
                {unreadNotifsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markNotificationsAsRead()}
                    className="btn-outline btn-sm"
                  >
                    <CheckCheck size={13} aria-hidden="true" /> Mark All Read
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const filtered = notifications.filter((n) =>
                notifFilter === "all" ? true : n.category === "availability_alert"
              );
              if (filtered.length === 0) {
                return (
                  <LayeredEmptyState
                    icon={<Bell size={24} />}
                    title="No Availability Alerts Yet"
                    description="Save medicines you track and keep alerts enabled to be notified when participating pharmacies restock."
                    ctaLabel="Explore Medicine Catalog"
                    ctaTo="/search"
                  />
                );
              }
              return (
                <div className="space-y-2.5">
                  {filtered.map((n) => (
                    <article
                      key={n.id}
                      className={`p-4 rounded-2xl border text-xs flex items-start justify-between gap-3 ${
                        n.read
                          ? "bg-surface-base/70 border-slate-200"
                          : "bg-brand-50/55 border-brand-200/80"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            tone={n.category === "availability_alert" ? "teal" : "blue"}
                          >
                            {n.category === "availability_alert" ? "Stock Alert" : "Reservation"}
                          </Badge>
                          {!n.read && <Badge tone="warning">Unread</Badge>}
                          <span className="text-[11px] text-ink-muted">{n.time}</span>
                        </div>
                        <strong className="text-sm font-bold text-navy-900 block">
                          {n.title}
                        </strong>
                        <p className="text-ink-secondary leading-relaxed">{n.message}</p>
                      </div>

                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className="btn-outline btn-sm shrink-0"
                          title="Mark notification as read"
                        >
                          <Check size={12} aria-hidden="true" /> Read
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              );
            })()}
          </section>

          {/* Alert Preferences */}
          <aside className="lg:col-span-5 surface-elevated rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-base font-extrabold text-navy-900">Alert Preferences</h2>
              <p className="text-xs text-ink-secondary mt-0.5">
                Choose which real stock changes trigger alerts for your saved medicines.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingPrefs(true);
                try {
                  await updateAlertPreferences(draftPrefs);
                } catch {
                  // Handled via toast
                } finally {
                  setSavingPrefs(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-base border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.inAppAlertsEnabled}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, inAppAlertsEnabled: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-brand-600"
                />
                <div>
                  <strong className="text-navy-900 block">Enable In-App Availability Alerts</strong>
                  <span className="text-ink-muted">Master toggle for stock notifications.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-base border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyRestock}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyRestock: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-brand-600"
                />
                <div>
                  <strong className="text-navy-900 block">Restock Notifications</strong>
                  <span className="text-ink-muted">
                    Alert when an out-of-stock medicine becomes available.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-base border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyLowStock}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyLowStock: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-brand-600"
                />
                <div>
                  <strong className="text-navy-900 block">Low Stock Warnings</strong>
                  <span className="text-ink-muted">
                    Alert when inventory drops below 5 units at a pharmacy.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-base border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyPriceDrop}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyPriceDrop: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-brand-600"
                />
                <div>
                  <strong className="text-navy-900 block">Counter Price Drops</strong>
                  <span className="text-ink-muted">
                    Alert when a pharmacy lowers the unit price on a stocked item.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-brand-50/70 border border-brand-200/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.verifiedStoresOnly}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, verifiedStoresOnly: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-brand-600"
                />
                <div>
                  <strong className="text-navy-900 block">Verified Pharmacies Only</strong>
                  <span className="text-ink-secondary">
                    Ignore unverified or demonstration store updates.
                  </span>
                </div>
              </label>

              <button type="submit" disabled={savingPrefs} className="btn-primary w-full">
                {savingPrefs ? "Saving Preferences..." : "Save Alert Preferences"}
              </button>
            </form>
          </aside>
        </div>
      )}

      {/* Interactive 3D Holographic Digital Pickup Pass Modal */}
      <DialogModal
        open={Boolean(selectedPass)}
        onClose={() => setSelectedPass(null)}
        titleId={passDialogTitleId}
        maxWidthClass="max-w-md"
        closeLabel="Close pickup pass"
      >
        {selectedPass && (() => {
          const matchedMed = medicines.find((m) => m.id === selectedPass.medicineId);
          return (
            <div className="space-y-4">
              <div className="text-center space-y-0.5 pr-6">
                <span className="text-[11px] font-bold text-brand-700 uppercase tracking-wider block">
                  Digital Pickup Pass
                </span>
                <h1 id={passDialogTitleId} className="text-xl font-extrabold text-navy-900">
                  Present at Pharmacy Counter
                </h1>
              </div>

              <CounterHoldPass
                reservation={selectedPass}
                genericName={matchedMed?.generic}
                prescriptionRequired={matchedMed?.prescriptionRequired}
                onCopy={(code) =>
                  addToast("Pass Code Copied", `${code} copied to clipboard`, "info")
                }
                cancelling={busyReservationId === selectedPass.id}
                onCancel={async (reservationId) => {
                  if (busyReservationId) return;
                  setBusyReservationId(reservationId);
                  try {
                    await cancelReservation(reservationId);
                    setSelectedPass(null);
                  } catch {
                    // Toast handled by AppContext
                  } finally {
                    setBusyReservationId(null);
                  }
                }}
                onClose={() => setSelectedPass(null)}
              />
            </div>
          );
        })()}
      </DialogModal>
    </main>
  );
};
