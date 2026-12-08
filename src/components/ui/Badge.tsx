import React from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  ShieldCheck,
  FileText,
  FlaskConical,
  Clock,
  Sparkles,
} from "lucide-react";
import { Pharmacy, PharmacyStock, Reservation } from "../../types/domain";

export type BadgeTone = "navy" | "blue" | "teal" | "success" | "warning" | "danger" | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  navy: "bg-navy-50 text-navy-900 border-navy-100",
  blue: "bg-clinical-50 text-clinical-700 border-clinical-100",
  teal: "bg-teal-50 text-teal-800 border-teal-200",
  success: "bg-emerald-50 text-emerald-800 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-rose-50 text-rose-800 border-rose-200",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  title?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  tone = "neutral",
  children,
  className = "",
  title,
}) => (
  <span
    title={title}
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
  >
    {children}
  </span>
);

export const RxBadge: React.FC<{ prescriptionRequired: boolean }> = ({
  prescriptionRequired,
}) =>
  prescriptionRequired ? (
    <span className="badge-rx">
      <FileText size={11} aria-hidden="true" /> Rx Required
    </span>
  ) : (
    <span className="badge-otc">
      <CheckCircle2 size={11} aria-hidden="true" /> OTC Safe
    </span>
  );

export function formatDataSourceLabel(source: string): string {
  if (source === "openstreetmap") return "OpenStreetMap";
  if (source === "demo_seed") return "Demo Seed";
  if (source === "pharmacy_portal") return "Pharmacy Portal";
  return source;
}

export const VerificationBadge: React.FC<{ pharmacy: Pharmacy }> = ({ pharmacy }) => {
  if (pharmacy.isDemo || pharmacy.verificationStatus === "demo") {
    return (
      <Badge tone="warning" title="Seeded demonstration pharmacy record">
        <FlaskConical size={11} aria-hidden="true" /> Demo Store
      </Badge>
    );
  }
  if (pharmacy.verified && pharmacy.verificationStatus === "verified") {
    return (
      <Badge tone="teal" title="Verified registered pharmacy partner">
        <ShieldCheck size={11} aria-hidden="true" /> Verified Partner
      </Badge>
    );
  }
  return (
    <Badge
      tone="neutral"
      title={`Unverified directory listing (${formatDataSourceLabel(pharmacy.dataSource)})`}
    >
      <HelpCircle size={11} aria-hidden="true" />
      {pharmacy.verificationStatus === "pending"
        ? "Pending Verification"
        : `Unverified (${formatDataSourceLabel(pharmacy.dataSource)})`}
    </Badge>
  );
};

export const StockStatusBadge: React.FC<{
  stock?: PharmacyStock | null;
  pharmacySource?: string;
}> = ({ stock, pharmacySource }) => {
  if (!stock) {
    return (
      <Badge tone="neutral">
        <HelpCircle size={11} aria-hidden="true" />
        {pharmacySource === "openstreetmap" ? "Inventory Unavailable" : "Not Listed"}
      </Badge>
    );
  }
  const qty = stock.quantity;
  if (stock.status === "Available" && qty !== null && qty > 0) {
    return (
      <Badge tone="success">
        <CheckCircle2 size={11} aria-hidden="true" />
        {stock.isDemo ? `Demo Stock (${qty})` : `In Stock (${qty})`}
      </Badge>
    );
  }
  if (stock.status === "Low stock" && qty !== null && qty > 0) {
    return (
      <Badge tone="warning">
        <AlertTriangle size={11} aria-hidden="true" />
        {stock.isDemo ? `Demo Low (${qty})` : `Low Stock (${qty})`}
      </Badge>
    );
  }
  if (stock.status === "Out of stock" || qty === 0) {
    return (
      <Badge tone="danger">
        <XCircle size={11} aria-hidden="true" />
        Out of Stock
      </Badge>
    );
  }
  return (
    <Badge tone="neutral">
      <HelpCircle size={11} aria-hidden="true" />
      Stock Unknown
    </Badge>
  );
};

export const ReservationStatusBadge: React.FC<{ status: Reservation["status"] }> = ({
  status,
}) => {
  if (status === "Ready for pickup") {
    return (
      <Badge tone="teal">
        <Sparkles size={11} aria-hidden="true" /> Ready for Pickup
      </Badge>
    );
  }
  if (status === "Confirmed") {
    return (
      <Badge tone="blue">
        <Clock size={11} aria-hidden="true" /> Confirmed Hold
      </Badge>
    );
  }
  if (status === "Picked Up") {
    return (
      <Badge tone="success">
        <CheckCircle2 size={11} aria-hidden="true" /> Dispensed
      </Badge>
    );
  }
  return (
    <Badge tone="danger">
      <XCircle size={11} aria-hidden="true" /> {status}
    </Badge>
  );
};

export const FreshnessBadge: React.FC<{ stock?: PharmacyStock | null }> = ({ stock }) => {
  if (!stock) {
    return (
      <Badge tone="neutral" title="No stock feed available">
        <HelpCircle size={11} aria-hidden="true" /> No Stock Feed
      </Badge>
    );
  }
  const tier = stock.freshnessTier ?? (stock.isDemo ? "demo" : "unknown");
  const label = stock.freshnessLabel ?? stock.lastUpdated ?? "Unknown age";
  const sourceLabel = stock.updateSourceLabel ?? formatDataSourceLabel(stock.dataSource);

  if (tier === "fresh" && stock.isLive) {
    return (
      <Badge tone="teal" title={`Source: ${sourceLabel} · Verified live update`}>
        <span className="w-1.5 h-1.5 rounded-full bg-teal-600 animate-pulse" aria-hidden="true" />
        Live · {label}
      </Badge>
    );
  }
  if (tier === "recent") {
    return (
      <Badge tone="blue" title={`Source: ${sourceLabel}`}>
        <Clock size={11} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  if (tier === "aging") {
    return (
      <Badge tone="warning" title={`Source: ${sourceLabel} · Aging snapshot (not live)`}>
        <Clock size={11} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  if (tier === "stale") {
    return (
      <Badge tone="danger" title={`Source: ${sourceLabel} · Old data, confirm before travelling`}>
        <AlertTriangle size={11} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  if (tier === "demo") {
    return (
      <Badge tone="warning" title="Demonstration snapshot (not live inventory)">
        <FlaskConical size={11} aria-hidden="true" /> Demo Snapshot
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" title={`Source: ${sourceLabel}`}>
      <HelpCircle size={11} aria-hidden="true" /> {label}
    </Badge>
  );
};

export const InventoryVerificationChip: React.FC<{ stock?: PharmacyStock | null }> = ({
  stock,
}) => {
  if (!stock) return null;
  if (stock.isDemo) {
    return (
      <Badge tone="warning">
        <FlaskConical size={10} aria-hidden="true" /> Demo Data
      </Badge>
    );
  }
  if (stock.inventoryVerified) {
    return (
      <Badge tone="teal">
        <ShieldCheck size={10} aria-hidden="true" /> Verified Stock
      </Badge>
    );
  }
  return (
    <Badge tone="neutral">
      <HelpCircle size={10} aria-hidden="true" /> Unverified Stock
    </Badge>
  );
};
