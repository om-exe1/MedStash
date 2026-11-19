import React from "react";
import { ShieldCheck, MapPin, Star, Clock, Phone, Navigation, Sparkles } from "lucide-react";
import { Pharmacy, Medicine, medicines } from "../data/mockData";
import { useApp } from "../context/AppContext";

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
  onSelect
}) => {
  const { openReservationModal } = useApp();

  const stock = medicine ? pharmacy.inventory?.[medicine.id] : null;
  // Always safely fall back to medicine.basePrice so prices never mismatch or default to 35 for rare medicines
  const price = stock?.price ?? medicine?.basePrice ?? 35;
  const status = stock?.status || "Available";
  const updated = stock?.lastUpdated || "Recently verified";

  const handleReserve = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (medicine) {
      openReservationModal(medicine, pharmacy);
    } else {
      openReservationModal(medicines[0], pharmacy);
    }
  };

  const formattedDistance = React.useMemo(() => {
    if (!pharmacy.distanceText) return `${pharmacy.distance || 0.8} km away`;
    return pharmacy.distanceText.includes("away")
      ? pharmacy.distanceText
      : `${pharmacy.distanceText} away`;
  }, [pharmacy.distanceText, pharmacy.distance]);

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${pharmacy.lat || 12.9735},${pharmacy.lng || 77.6420}`;

  const getStatusBadge = () => {
    if (status === "Available") {
      return (
        <span className="badge-available">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          In Stock
        </span>
      );
    }
    if (status === "Low stock") {
      return (
        <span className="badge-low">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
          Low Stock
        </span>
      );
    }
    return (
      <span className="badge-out">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
        Out of Stock
      </span>
    );
  };

  return (
    <div
      onClick={() => onSelect?.(pharmacy)}
      className={`med-card flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer transition-all hover:shadow-md ${
        bestMatch ? "border-teal-400 ring-2 ring-teal-100 bg-teal-50/10" : ""
      }`}
    >
      {/* Pharmacy Details */}
      <div className="flex-1 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-base font-bold text-gray-900">{pharmacy.name}</h3>
          {pharmacy.verified && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
              <ShieldCheck size={12} /> Verified Chemist
            </span>
          )}
          {bestMatch && (
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              ★ Best Match
            </span>
          )}
        </div>

        <p className="text-xs text-gray-500 flex items-center gap-1">
          <MapPin size={13} className="text-gray-400 shrink-0" />
          <span className="truncate">{pharmacy.address}</span>
        </p>

        <div className="flex items-center gap-3 text-xs text-gray-500 flex-wrap">
          <span className="font-semibold text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded border border-teal-100">
            {formattedDistance}
          </span>
          <span className="inline-flex items-center gap-1">
            <Star size={12} className="text-amber-500 fill-amber-500" />
            <strong className="text-gray-700">{pharmacy.rating}</strong> ({pharmacy.reviewsCount})
          </span>
          <span className="inline-flex items-center gap-1 text-gray-500">
            <Clock size={12} /> {pharmacy.openStatus}
          </span>
        </div>

        <div className="flex items-center gap-3 pt-1 text-xs flex-wrap">
          {getStatusBadge()}
          <span className="text-gray-400 text-[11px]">Updated {updated}</span>
          
          {/* Quick Google Maps directions link */}
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:text-teal-800 hover:underline font-medium ml-1"
            title="Open GPS route in Google Maps"
          >
            <Navigation size={11} /> Directions &rarr;
          </a>
        </div>
      </div>

      {/* Pricing & Actions */}
      <div className="flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 pt-3 md:pt-0 gap-3 shrink-0">
        <div className="text-left md:text-right">
          <span className="text-[10px] text-gray-400 block uppercase font-medium tracking-wider">
            Counter Price
          </span>
          <span className="text-xl sm:text-2xl font-bold text-gray-900">
            ₹{price}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Direct Phone Call */}
          <a
            href={`tel:${pharmacy.phone.replace(/[^0-9+]/g, "")}`}
            onClick={(e) => e.stopPropagation()}
            className="p-2 border border-gray-200 text-gray-600 hover:text-teal-600 hover:bg-teal-50 rounded-lg transition-colors"
            title={`Call ${pharmacy.name} (${pharmacy.phone})`}
          >
            <Phone size={15} />
          </a>

          {/* Reserve Hold Button */}
          <button
            type="button"
            onClick={handleReserve}
            disabled={status === "Out of stock"}
            className="btn-primary text-xs px-3.5 py-2 font-medium"
          >
            {status === "Out of stock" ? "Out of Stock" : "Reserve Hold"}
          </button>
        </div>
      </div>
    </div>
  );
};
