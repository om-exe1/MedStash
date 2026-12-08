import React from "react";
import { MapPin, Star, Clock, Phone, Navigation, Sparkles } from "lucide-react";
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

  return (
    <article
      onClick={() => onSelect?.(pharmacy)}
      className={`med-card-interactive flex flex-col md:flex-row md:items-stretch justify-between gap-4 ${
        onSelect ? "cursor-pointer" : ""
      } ${
        bestMatch
          ? "border-teal-400 ring-2 ring-teal-100 bg-teal-50/15"
          : ""
      }`}
    >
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

        <p className="text-xs text-slate-600 flex items-start gap-1.5">
          <MapPin size={14} className="text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="leading-relaxed">{pharmacy.address}</span>
        </p>

        <div className="flex items-center gap-2.5 text-xs text-slate-600 flex-wrap">
          <span className="font-bold text-navy-900 bg-surface-canvas px-2.5 py-1 rounded-lg border border-slate-200 tabular-nums">
            {formattedDistance}
          </span>

          {pharmacy.rating != null ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50/70 border border-amber-100 text-amber-900 font-semibold tabular-nums">
              <Star size={12} className="text-amber-500 fill-amber-500" aria-hidden="true" />
              <span>{pharmacy.rating}</span>
              {pharmacy.reviewsCount != null && (
                <span className="text-slate-500 font-normal">({pharmacy.reviewsCount})</span>
              )}
            </span>
          ) : (
            <span className="text-slate-500">No ratings available</span>
          )}

          <span className="inline-flex items-center gap-1 text-slate-600">
            <Clock size={12} className="text-slate-400" aria-hidden="true" />
            <span>{pharmacy.openStatus || "Hours unavailable"}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 pt-1 text-xs flex-wrap">
          <StockStatusBadge stock={stock} pharmacySource={pharmacy.dataSource} />
          {stock && <InventoryVerificationChip stock={stock} />}
          {stock && <FreshnessBadge stock={stock} />}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">
          <span>{sourceSummary}</span>

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-clinical-700 hover:text-navy-900 hover:underline font-bold"
            aria-label={`Get directions to ${pharmacy.name}`}
          >
            <Navigation size={11} aria-hidden="true" />
            <span>Directions</span>
          </a>
        </div>
      </div>

      {/* Right Pricing & Reservation Column */}
      <div className="flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 md:border-l border-slate-100 pt-3.5 md:pt-0 md:pl-5 gap-3 shrink-0 md:min-w-[175px]">
        <div className="text-left md:text-right">
          <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">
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
              className="p-2.5 min-w-[40px] min-h-[40px] inline-flex items-center justify-center border border-slate-200 text-slate-600 hover:text-navy-900 hover:bg-surface-canvas rounded-xl transition-colors"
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
    </article>
  );
};
