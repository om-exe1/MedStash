import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  MapPin,
  Star,
  Clock,
  Phone,
  Navigation,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Medicine, Pharmacy } from "../types/domain";
import { useApp } from "../context/AppContext";
import {
  Badge,
  FreshnessBadge,
  InventoryVerificationChip,
  StockStatusBadge,
  VerificationBadge,
  formatDataSourceLabel,
} from "./ui/Badge";
import { SpatialCard } from "./ui/SpatialCard";

interface PharmacyCardProps {
  pharmacy: Pharmacy;
  medicine?: Medicine;
  bestMatch?: boolean;
  onSelect?: (pharmacy: Pharmacy) => void;
}

export const PharmacyCard: React.FC<PharmacyCardProps> = ({
  pharmacy,
  medicine,
  bestMatch = false,
  onSelect,
}) => {
  const { openReservationModal, medicines } = useApp();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const stock = medicine ? pharmacy.inventory?.[medicine.id] : null;
  const isStocked = Boolean(stock);
  const price = stock?.price ?? null;
  const quantity = stock?.quantity ?? null;
  const canReserve = Boolean(
    medicine &&
      stock &&
      stock.status !== "Out of stock" &&
      stock.status !== "Unknown" &&
      quantity !== null &&
      quantity > 0 &&
      price !== null
  );

  const handleReserve = (e: React.MouseEvent) => {
    e.stopPropagation();
    const targetMed = medicine || medicines[0];
    if (targetMed && canReserve) {
      openReservationModal(targetMed, pharmacy);
    }
  };

  const formattedDistance = React.useMemo(() => {
    if (pharmacy.distanceText) {
      if (pharmacy.distanceText === pharmacy.area) {
        return pharmacy.area;
      }
      return pharmacy.distanceText.includes("away") || !/\d/.test(pharmacy.distanceText)
        ? pharmacy.distanceText
        : `${pharmacy.distanceText} away`;
    }
    if (typeof pharmacy.distance === "number" && pharmacy.distance >= 0) {
      return `${pharmacy.distance} km away`;
    }
    return pharmacy.area;
  }, [pharmacy.distanceText, pharmacy.distance, pharmacy.area]);

  const directionsDestination =
    pharmacy.lat != null && pharmacy.lng != null
      ? `${pharmacy.lat},${pharmacy.lng}`
      : encodeURIComponent(`${pharmacy.name}, ${pharmacy.address}`);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${directionsDestination}`;

  const sourceSummary = stock
    ? `Update Source: ${stock.updateSourceLabel || formatDataSourceLabel(stock.dataSource)} · Timestamp: ${stock.lastUpdated}`
    : `Directory Source: ${formatDataSourceLabel(pharmacy.dataSource)} · No inventory feed`;

  const isInStock = stock?.status === "Available" && quantity !== null && quantity > 0;

  return (
    <SpatialCard
      surface="elevated"
      maxTiltDeg={3}
      onClick={() => onSelect?.(pharmacy)}
      className={`p-5 ${onSelect ? "cursor-pointer" : ""} ${
        bestMatch ? "border-brand-400 ring-2 ring-brand-100/90" : ""
      }`}
    >
      <article className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-stretch justify-between gap-4">
          {/* Left Information Body */}
          <div className="flex-1 min-w-0 space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-extrabold text-navy-900">{pharmacy.name}</h3>
              <VerificationBadge pharmacy={pharmacy} />
              {bestMatch && (
                <Badge tone="teal">
                  <Sparkles size={11} aria-hidden="true" /> Best Match
                </Badge>
              )}
            </div>

            <p className="text-xs text-ink-secondary flex items-start gap-1.5">
              <MapPin size={14} className="text-brand-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{pharmacy.address}</span>
            </p>

            <div className="flex items-center gap-2 text-xs text-ink-secondary flex-wrap">
              <span className="font-bold text-navy-900 bg-surface-base px-2.5 py-1 rounded-lg border border-slate-200/80 tabular-nums">
                {formattedDistance}
              </span>

              {pharmacy.rating != null ? (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-alert-amber-bg/70 border border-alert-amber-border/70 text-alert-amber-ink font-semibold tabular-nums">
                  <Star size={12} className="text-alert-amber fill-alert-amber" aria-hidden="true" />
                  <span>{pharmacy.rating}</span>
                  {pharmacy.reviewsCount != null && (
                    <span className="text-ink-muted font-normal">({pharmacy.reviewsCount})</span>
                  )}
                </span>
              ) : (
                <span className="text-ink-muted">No ratings available</span>
              )}

              <span className="inline-flex items-center gap-1 text-ink-secondary">
                <Clock size={12} className="text-brand-600" aria-hidden="true" />
                <span>{pharmacy.openStatus || "Hours unavailable"}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 pt-0.5 text-xs flex-wrap">
              {isInStock && (
                <span className="inline-flex items-center justify-center relative h-2.5 w-2.5" aria-hidden="true">
                  <span className="ms-stock-pulse absolute inline-flex h-full w-full rounded-full bg-emeraldTrust-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emeraldTrust-600" />
                </span>
              )}
              <StockStatusBadge stock={stock} pharmacySource={pharmacy.dataSource} />
              {stock && <InventoryVerificationChip stock={stock} />}
              {stock && <FreshnessBadge stock={stock} />}
            </div>

            <div className="flex items-center gap-3 text-[11px] flex-wrap">
              <button
                type="button"
                aria-expanded={detailsOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setDetailsOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 text-ink-muted hover:text-navy-900 font-semibold transition-colors"
              >
                {detailsOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                <span>Hours &amp; Source</span>
              </button>

              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 text-clinical-700 hover:text-navy-900 hover:underline font-bold"
                aria-label={`Get directions to ${pharmacy.name}`}
              >
                <Navigation size={11} aria-hidden="true" />
                <span>Directions</span>
              </a>
            </div>
          </div>

          {/* Right Pricing & Hold at Counter Column */}
          <div className="flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 md:border-l border-slate-100 pt-3.5 md:pt-0 md:pl-5 gap-3 shrink-0 md:min-w-[175px]">
            <div className="text-left md:text-right">
              <span className="text-[10px] text-ink-muted block uppercase font-bold tracking-wider">
                Counter Price
              </span>
              <span className="text-xl sm:text-2xl font-extrabold text-navy-900 tabular-nums">
                {price !== null ? `₹${price}` : "Unavailable"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {pharmacy.phone && (
                <a
                  href={`tel:${pharmacy.phone.replace(/[^0-9+]/g, "")}`}
                  onClick={(e) => e.stopPropagation()}
                  className="p-2.5 min-w-[40px] min-h-[40px] inline-flex items-center justify-center border border-slate-200 text-ink-secondary hover:text-navy-900 hover:bg-surface-base rounded-xl transition-colors"
                  aria-label={`Call ${pharmacy.name} at ${pharmacy.phone}`}
                  title={`Call ${pharmacy.name} (${pharmacy.phone})`}
                >
                  <Phone size={15} aria-hidden="true" />
                </a>
              )}

              <button
                type="button"
                onClick={handleReserve}
                disabled={!canReserve}
                className="btn-primary btn-sm px-4 py-2 min-h-[40px]"
              >
                {!isStocked ? "Unavailable" : canReserve ? "Reserve Hold" : "Out of Stock"}
              </button>
            </div>
          </div>
        </div>

        {/* Smooth GPU-composited Details Drawer */}
        <AnimatePresence initial={false}>
          {detailsOpen && (
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-ink-secondary bg-surface-base/70 rounded-xl p-3"
            >
              <div>
                <span className="font-bold text-navy-900 block">Hours &amp; Locality</span>
                <span>
                  {pharmacy.openStatus || "Hours unavailable"} · {pharmacy.area}
                </span>
              </div>
              <div>
                <span className="font-bold text-navy-900 block">Data Provenance</span>
                <span>{sourceSummary}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </article>
    </SpatialCard>
  );
};
