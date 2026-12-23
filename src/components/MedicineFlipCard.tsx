import React, { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Heart,
  MapPin,
  RotateCw,
  Store,
  TrendingDown,
  FlaskConical,
  ArrowLeft,
} from "lucide-react";
import { Medicine, Pharmacy } from "../types/domain";
import { RxBadge } from "./ui/Badge";
import { SpatialCard } from "./ui/SpatialCard";

interface MedicineFlipCardProps {
  medicine: Medicine;
  allMedicines: Medicine[];
  pharmacies: Pharmacy[];
  saved: boolean;
  onToggleSave: (medicineId: string) => void;
  onCompareStores: (medicineId: string) => void;
}

const FLIP_SPRING = { type: "spring" as const, stiffness: 260, damping: 28, mass: 0.72 };

function inertAttr(isInert: boolean): Record<string, string> {
  return isInert ? { inert: "" } : {};
}

export const MedicineFlipCard: React.FC<MedicineFlipCardProps> = ({
  medicine,
  allMedicines,
  pharmacies,
  saved,
  onToggleSave,
  onCompareStores,
}) => {
  const [flipped, setFlipped] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const frontBtnRef = useRef<HTMLButtonElement>(null);
  const backBtnRef = useRef<HTMLButtonElement>(null);

  const stockStats = useMemo(() => {
    let availableStores = 0;
    let lowStockStores = 0;
    let outOfStockStores = 0;
    let bestPrice: number | null = null;
    let nearestKm: number | null = null;

    pharmacies.forEach((p) => {
      const st = p.inventory?.[medicine.id];
      if (!st) return;
      const qty = st.quantity ?? 0;
      if (st.status === "Available" && qty > 0) {
        availableStores += 1;
        if (st.price != null && (bestPrice === null || st.price < bestPrice)) {
          bestPrice = st.price;
        }
        if (p.distance != null && (nearestKm === null || p.distance < nearestKm)) {
          nearestKm = p.distance;
        }
      } else if (st.status === "Low stock" && qty > 0) {
        lowStockStores += 1;
        if (st.price != null && (bestPrice === null || st.price < bestPrice)) {
          bestPrice = st.price;
        }
        if (p.distance != null && (nearestKm === null || p.distance < nearestKm)) {
          nearestKm = p.distance;
        }
      } else if (st.status === "Out of stock" || qty === 0) {
        outOfStockStores += 1;
      }
    });

    const totalInStock = availableStores + lowStockStores;
    const statusTier: "available" | "low" | "out" | "unknown" =
      availableStores > 0
        ? "available"
        : lowStockStores > 0
        ? "low"
        : outOfStockStores > 0
        ? "out"
        : "unknown";

    return { totalInStock, availableStores, lowStockStores, bestPrice, nearestKm, statusTier };
  }, [pharmacies, medicine.id]);

  // Exact same active generic salt alternatives from the real catalog
  const saltSubstitutes = useMemo(() => {
    const salt = medicine.generic.trim().toLowerCase();
    if (!salt) return [];
    return allMedicines
      .filter(
        (m) => m.id !== medicine.id && m.generic.trim().toLowerCase() === salt
      )
      .slice(0, 3);
  }, [allMedicines, medicine.id, medicine.generic]);

  const estimatedGenericPrice = Math.max(10, Math.round(medicine.basePrice * 0.45));

  const flipTo = (next: boolean) => {
    setFlipped(next);
    window.setTimeout(() => {
      if (next) backBtnRef.current?.focus({ preventScroll: true });
      else frontBtnRef.current?.focus({ preventScroll: true });
    }, 90);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && flipped) {
      e.stopPropagation();
      flipTo(false);
    }
  };

  return (
    <div className="flip-stage h-full" onKeyDown={handleKeyDown}>
      <motion.div
        animate={{ rotateY: prefersReducedMotion ? 0 : flipped ? 180 : 0 }}
        transition={prefersReducedMotion ? { duration: 0.1 } : FLIP_SPRING}
        style={{ transformStyle: "preserve-3d" }}
        className="grid h-full"
      >
        {/* FRONT FACE */}
        <div
          aria-hidden={flipped}
          {...inertAttr(flipped)}
          className={`col-start-1 row-start-1 flip-face h-full ${
            prefersReducedMotion && flipped ? "opacity-0 pointer-events-none" : ""
          }`}
        >
          <SpatialCard
            surface="elevated"
            maxTiltDeg={4.5}
            disableTilt={flipped}
            className="p-5 flex flex-col justify-between gap-4 group"
          >
            <div className="space-y-2.5">
              {/* Top Meta Badges & Save */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-navy-900 bg-surface-base px-2.5 py-0.5 rounded-full border border-slate-200/80">
                    {medicine.category}
                  </span>
                  <span className="text-[11px] font-semibold text-clinical-700 bg-clinical-50 px-2.5 py-0.5 rounded-full border border-clinical-100">
                    {medicine.form}
                  </span>
                  <RxBadge prescriptionRequired={medicine.prescriptionRequired} />
                </div>

                <button
                  type="button"
                  onClick={() => onToggleSave(medicine.id)}
                  aria-pressed={saved}
                  aria-label={saved ? `Remove ${medicine.name} from saved` : `Save ${medicine.name}`}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-alert-coral hover:bg-alert-coral-bg transition-colors shrink-0"
                >
                  <Heart
                    size={16}
                    aria-hidden="true"
                    className={saved ? "text-alert-coral fill-alert-coral" : ""}
                  />
                </button>
              </div>

              {/* Title, Salt & Strength */}
              <div>
                <h2 className="text-base font-extrabold text-navy-900 group-hover:text-brand-700 transition-colors leading-snug">
                  <Link to={`/medicine/${medicine.id}`}>{medicine.name}</Link>
                </h2>
                <p className="text-xs text-ink-muted font-semibold mt-0.5">
                  {medicine.generic} · {medicine.strength}
                </p>
              </div>

              {/* Description */}
              <p className="text-xs text-ink-secondary line-clamp-2 leading-relaxed">
                {medicine.description}
              </p>

              {/* Status & Distance Row */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {stockStats.statusTier === "available" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emeraldTrust-50 text-emeraldTrust-700 border border-emeraldTrust-100">
                    <span className="relative flex h-2 w-2" aria-hidden="true">
                      <span className="ms-stock-pulse absolute inline-flex h-full w-full rounded-full bg-emeraldTrust-500 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emeraldTrust-600" />
                    </span>
                    In Stock · {stockStats.totalInStock} {stockStats.totalInStock === 1 ? "store" : "stores"}
                  </span>
                )}
                {stockStats.statusTier === "low" && (
                  <span className="badge-stock-warning text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-alert-amber" aria-hidden="true" />
                    Low Stock · {stockStats.totalInStock} {stockStats.totalInStock === 1 ? "store" : "stores"}
                  </span>
                )}
                {stockStats.statusTier === "out" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                    Out of Stock
                  </span>
                )}
                {stockStats.statusTier === "unknown" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    No active stock listed
                  </span>
                )}

                {stockStats.nearestKm != null && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary tabular-nums">
                    <MapPin size={11} className="text-brand-600" aria-hidden="true" />
                    {stockStats.nearestKm} km
                  </span>
                )}
              </div>
            </div>

            {/* Footer Price & Actions */}
            <div className="pt-3.5 border-t border-slate-100 flex items-end justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                  {stockStats.bestPrice != null ? "Lowest Counter" : "Base Price"}
                </span>
                <span className="text-lg font-extrabold text-navy-900 tabular-nums leading-tight">
                  ₹{stockStats.bestPrice ?? medicine.basePrice}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  ref={frontBtnRef}
                  type="button"
                  onClick={() => flipTo(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold text-ink-secondary hover:text-navy-900 bg-surface-base hover:bg-brand-50 border border-slate-200/90 hover:border-brand-200 transition-colors"
                  aria-label={`View salt details and substitutes for ${medicine.name}`}
                >
                  <RotateCw size={12} className="text-brand-600" aria-hidden="true" />
                  <span>Salt &amp; Details</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCompareStores(medicine.id)}
                  className="btn-primary btn-sm min-h-[36px]"
                >
                  <Store size={13} aria-hidden="true" />
                  <span>Compare</span>
                </button>
              </div>
            </div>
          </SpatialCard>
        </div>

        {/* BACK FACE — Generic Salt Composition & Substitutes */}
        <div
          aria-hidden={!flipped}
          {...inertAttr(!flipped)}
          style={{
            transform: prefersReducedMotion ? undefined : "rotateY(180deg)",
          }}
          className={`col-start-1 row-start-1 flip-face h-full ${
            prefersReducedMotion && !flipped ? "opacity-0 pointer-events-none" : ""
          }`}
        >
          <div className="surface-elevated rounded-2xl p-5 h-full flex flex-col justify-between gap-3.5 border-brand-200/90 bg-gradient-to-br from-white via-white to-brand-50/40">
            <div className="space-y-3">
              {/* Back Header */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-brand-50 border border-brand-200/80 text-brand-700 flex items-center justify-center shrink-0">
                    <FlaskConical size={14} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-700 block">
                      Generic Salt &amp; Substitutes
                    </span>
                    <strong className="text-sm font-extrabold text-navy-900 block truncate">
                      {medicine.name}
                    </strong>
                  </div>
                </div>

                <button
                  ref={backBtnRef}
                  type="button"
                  onClick={() => flipTo(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold text-ink-secondary hover:text-navy-900 bg-surface-base border border-slate-200/80 transition-colors shrink-0"
                  aria-label={`Flip back to overview for ${medicine.name}`}
                >
                  <ArrowLeft size={12} aria-hidden="true" />
                  <span>Back</span>
                </button>
              </div>

              {/* Active Composition */}
              <div className="bg-surface-base/90 border border-slate-200/70 rounded-xl p-2.5 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                  Active Molecule
                </span>
                <span className="font-bold text-navy-900">
                  {medicine.generic} ({medicine.strength})
                </span>
                <span className="text-ink-muted"> · {medicine.form}</span>
              </div>

              {/* Generic Bio-Equivalent Savings */}
              <div className="bg-emeraldTrust-50/80 border border-emeraldTrust-100 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs text-emeraldTrust-700">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <TrendingDown size={14} aria-hidden="true" className="shrink-0" />
                  <span>Est. generic counter rate</span>
                </span>
                <strong className="font-extrabold tabular-nums">~₹{estimatedGenericPrice}</strong>
              </div>

              {/* Catalog Salt Substitutes */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                  Same-Salt Alternatives ({saltSubstitutes.length})
                </span>
                {saltSubstitutes.length > 0 ? (
                  <ul className="space-y-1">
                    {saltSubstitutes.map((sub) => (
                      <li key={sub.id}>
                        <Link
                          to={`/medicine/${sub.id}`}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80 hover:border-brand-300 text-xs transition-colors"
                        >
                          <span className="font-semibold text-navy-900 truncate">
                            {sub.name} · {sub.strength}
                          </span>
                          <span className="font-bold text-brand-700 tabular-nums shrink-0">
                            ₹{sub.basePrice}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    No other branded listings share this exact salt in the current catalog. Ask your pharmacist about equivalent generic options.
                  </p>
                )}
              </div>

              {medicine.uses && medicine.uses.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {medicine.uses.slice(0, 3).map((use, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] font-medium bg-white text-ink-secondary px-2 py-0.5 rounded-md border border-slate-200/80"
                    >
                      {use}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Back Footer */}
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <Link
                to={`/medicine/${medicine.id}`}
                className="btn-outline btn-sm min-h-[36px]"
              >
                Full Clinical Info <ArrowRight size={12} aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={() => onCompareStores(medicine.id)}
                className="btn-teal btn-sm min-h-[36px]"
              >
                <Store size={13} aria-hidden="true" />
                <span>Compare Stores</span>
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
