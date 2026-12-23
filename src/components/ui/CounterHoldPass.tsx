import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  MapPin,
  Navigation,
  Phone,
  Printer,
  RotateCw,
  ArrowLeft,
  ScanLine,
  ShieldCheck,
  FileText,
  XCircle,
  FlaskConical,
} from "lucide-react";
import { Reservation } from "../../types/domain";
import { getHoldTimeInfo } from "../../utils/holdTime";
import { ReservationQrCode } from "./ReservationQrCode";

export interface CounterHoldPassProps {
  reservation: Reservation;
  genericName?: string;
  prescriptionRequired?: boolean;
  directionsUrl?: string;
  onCopy?: (code: string) => void;
  onPrint?: () => void;
  onCancel?: (reservationId: string) => Promise<void> | void;
  cancelling?: boolean;
  onClose?: () => void;
  primaryActionLabel?: string;
  secondaryAction?: React.ReactNode;
}

const FLIP_SPRING = { type: "spring" as const, stiffness: 250, damping: 28, mass: 0.78 };

function inertAttr(isInert: boolean): Record<string, string> {
  return isInert ? { inert: "" } : {};
}

function computeCountdown(reservation: Reservation, nowMs: number) {
  const info = getHoldTimeInfo(reservation, nowMs);
  return {
    fraction: info.fraction,
    formatted: info.timerLabel,
    exactExpiry: info.exactExpiry,
    tone: info.tone,
    isParsed: info.isParsed,
    isExpired: info.isExpired,
  };
}

const TONE_HEX: Record<"emerald" | "amber" | "coral" | "slate", { stroke: string; track: string; pill: string }> = {
  emerald: {
    stroke: "#10B981",
    track: "rgba(16, 185, 129, 0.22)",
    pill: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30",
  },
  amber: {
    stroke: "#F59E0B",
    track: "rgba(245, 158, 11, 0.24)",
    pill: "bg-amber-500/15 text-amber-200 border-amber-400/35",
  },
  coral: {
    stroke: "#F87171",
    track: "rgba(248, 113, 113, 0.26)",
    pill: "bg-rose-500/20 text-rose-200 border-rose-400/40",
  },
  slate: {
    stroke: "#94A3B8",
    track: "rgba(148, 163, 184, 0.2)",
    pill: "bg-slate-500/20 text-slate-300 border-slate-400/30",
  },
};

export const CounterHoldPass: React.FC<CounterHoldPassProps> = ({
  reservation,
  genericName,
  prescriptionRequired,
  directionsUrl,
  onCopy,
  onPrint,
  onCancel,
  cancelling = false,
  onClose,
  primaryActionLabel = "Done",
  secondaryAction,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  const [flatScanMode, setFlatScanMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const tiltRef = useRef<HTMLDivElement>(null);
  const rafIdRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ rx: number; ry: number; mx: number; my: number; sheen: number }>({
    rx: 0,
    ry: 0,
    mx: 50,
    my: 25,
    sheen: 0,
  });

  const isActiveHold =
    reservation.status === "Confirmed" || reservation.status === "Ready for pickup";
  const isReadyAtCounter = reservation.status === "Ready for pickup";
  const canTilt = !prefersReducedMotion && !flatScanMode && !flipped;

  // Live 1s countdown timer — uses server ISO UTC timestamp, strictly cleaned up on unmount.
  useEffect(() => {
    if (!isActiveHold || !getHoldTimeInfo(reservation).isParsed) return;

    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isActiveHold, reservation.expiresAtIso, reservation.pickupDeadline]);

  // Clean up any queued rAF or copy feedback timer on unmount.
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const flushTilt = () => {
    rafIdRef.current = null;
    const el = tiltRef.current;
    if (!el) return;
    const { rx, ry, mx, my, sheen } = pendingRef.current;
    el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
    el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    el.style.setProperty("--mx", `${mx.toFixed(1)}%`);
    el.style.setProperty("--my", `${my.toFixed(1)}%`);
    el.style.setProperty("--sheen", sheen.toFixed(3));
  };

  const scheduleTilt = (rx: number, ry: number, mx: number, my: number, sheen: number) => {
    pendingRef.current = { rx, ry, mx, my, sheen };
    if (rafIdRef.current === null) {
      rafIdRef.current = window.requestAnimationFrame(flushTilt);
    }
  };

  const resetTilt = () => {
    const el = tiltRef.current;
    if (el) el.dataset.interacting = "false";
    scheduleTilt(0, 0, 50, 25, 0);
  };

  useEffect(() => {
    if (!canTilt) {
      resetTilt();
    }
  }, [canTilt]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canTilt) return;
    const el = tiltRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    el.dataset.interacting = "true";
    const px = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const py = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

    // Subtle touch tilt (5deg) vs fuller desktop holographic tilt (10deg)
    const maxDeg = e.pointerType === "mouse" ? 10 : 5;
    const ry = (px - 0.5) * 2 * maxDeg;
    const rx = (0.5 - py) * 2 * maxDeg;
    scheduleTilt(rx, ry, px * 100, py * 100, 1);
  };

  const handleCardSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, [data-qr-block]")) return;
    setFlipped((prev) => !prev);
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(reservation.code).catch(() => {});
    onCopy?.(reservation.code);
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const countdown = useMemo(() => computeCountdown(reservation, nowMs), [reservation, nowMs]);
  const tonePalette = TONE_HEX[countdown.tone];
  const ringSize = 48;
  const ringStroke = 4.2;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - countdown.fraction);

  const resolvedDirections =
    directionsUrl ||
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      reservation.pharmacyAddress || reservation.pharmacyName
    )}`;

  const qrValue =
    reservation.qrPayload ||
    `MEDSTASH:${reservation.code}:${reservation.qrToken || reservation.code}`;

  return (
    <div
      className="space-y-4 select-none"
      onKeyDown={(e) => {
        if (e.key === "Escape" && flipped) {
          e.stopPropagation();
          setFlipped(false);
        }
      }}
    >
      {/* 3D Perspective Stage */}
      <div className="flip-stage mx-auto max-w-[360px]">
        <div
          ref={tiltRef}
          data-flat={flatScanMode || flipped ? "true" : "false"}
          data-interacting="false"
          onPointerMove={handlePointerMove}
          onPointerLeave={resetTilt}
          onPointerCancel={resetTilt}
          className="holo-pass-tilt"
        >
          <motion.div
            animate={{ rotateY: prefersReducedMotion ? 0 : flipped ? 180 : 0 }}
            transition={prefersReducedMotion ? { duration: 0.1 } : FLIP_SPRING}
            style={{ transformStyle: "preserve-3d" }}
            className="grid"
          >
            {/* FRONT FACE — Intentional Self-Contained Dark Holographic Ticket Pass (.surface-ink) */}
            <div
              aria-hidden={flipped}
              {...inertAttr(flipped)}
              onClick={handleCardSurfaceClick}
              className={`surface-ink col-start-1 row-start-1 flip-face relative rounded-3xl overflow-hidden bg-gradient-to-br from-[#0B1F3A] via-[#0F2A4A] to-[#08172B] text-white border border-white/15 border-t-white/30 cursor-pointer ${
                isReadyAtCounter && !flatScanMode ? "holo-pass-ready-ring" : "shadow-contact-lg"
              } ${prefersReducedMotion && flipped ? "opacity-0 pointer-events-none" : ""}`}
            >
              {/* Subtle Ambient Corner Glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -left-16 w-44 h-44 rounded-full bg-brand-400/20 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-16 -right-12 w-40 h-40 rounded-full bg-clinical-400/20 blur-3xl"
              />

              {/* Prismatic Foil Sheen Overlay (rAF-driven CSS vars, flat during scan) */}
              {!flatScanMode && <div aria-hidden="true" className="holo-foil-overlay z-20" />}

              {/* Ticket Header Block */}
              <div className="relative z-10 p-5 pb-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-brand-300">
                      <ShieldCheck size={12} aria-hidden="true" />
                      Counter Hold Pass
                    </span>
                    <h2 className="text-lg font-extrabold text-white leading-tight truncate">
                      {reservation.medicineName}
                    </h2>
                    <p className="text-xs text-slate-300 font-medium truncate">
                      {reservation.medicineStrength || "Standard"} · Qty{" "}
                      <span className="tabular-nums font-bold text-white">
                        {reservation.quantity}
                      </span>{" "}
                      · <span className="tabular-nums font-bold text-white">₹{reservation.totalPrice}</span>
                    </p>
                  </div>

                  {/* Live SVG Radial Hold Countdown Ring */}
                  <div className="flex flex-col items-center shrink-0">
                    <div className="relative w-12 h-12 flex items-center justify-center">
                      <svg width={ringSize} height={ringSize} className="-rotate-90" aria-hidden="true">
                        <circle
                          cx={ringSize / 2}
                          cy={ringSize / 2}
                          r={ringRadius}
                          fill="none"
                          stroke={tonePalette.track}
                          strokeWidth={ringStroke}
                        />
                        <circle
                          cx={ringSize / 2}
                          cy={ringSize / 2}
                          r={ringRadius}
                          fill="none"
                          stroke={tonePalette.stroke}
                          strokeWidth={ringStroke}
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringOffset}
                          style={{ transition: "stroke-dashoffset 500ms ease, stroke 400ms ease" }}
                        />
                      </svg>
                      <Clock
                        size={14}
                        aria-hidden="true"
                        style={{ color: tonePalette.stroke }}
                        className="absolute"
                      />
                    </div>
                    <span
                      className={`mt-1 px-2 py-0.5 rounded-full border text-[10px] font-bold tabular-nums whitespace-nowrap ${tonePalette.pill}`}
                    >
                      {countdown.formatted}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span className="truncate font-semibold text-white/90">
                    {reservation.pharmacyName}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold uppercase tracking-wider text-brand-200 shrink-0">
                    {reservation.status}
                  </span>
                </div>
              </div>

              {/* Realistic Perforated Notched Ticket Divider */}
              <div className="relative z-10 px-5">
                <div className="holo-pass-ticket-divider" aria-hidden="true" />
              </div>

              {/* QR & Pass Code Block */}
              <div className="relative z-10 p-5 pt-4 text-center space-y-3">
                <div
                  data-qr-block="true"
                  onClick={() => setFlatScanMode(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setFlatScanMode((v) => !v);
                    }
                  }}
                  aria-label={
                    flatScanMode
                      ? "Flat scan mode active for barcode scanner"
                      : "Tap QR code to flatten for easier counter scanning"
                  }
                  className="inline-block rounded-2xl focus-visible:outline-2 focus-visible:outline-brand-400 focus-visible:outline-offset-4 cursor-pointer"
                >
                  <ReservationQrCode
                    value={qrValue}
                    size={146}
                    label={`QR Code for ${reservation.code}`}
                  />
                </div>

                <div className="space-y-1">
                  <div className="text-2xl font-mono font-extrabold text-white tracking-[0.18em] tabular-nums">
                    {reservation.code}
                  </div>
                  <p className="text-[10px] text-slate-300/90">
                    {flatScanMode
                      ? "Flat scan view active — tilt & sheen disabled for scanners"
                      : "Show at counter · Tap QR to flatten for scanner"}
                  </p>
                </div>

                {/* Compact Pass Controls */}
                <div className="flex items-center justify-center gap-2 flex-wrap pt-0.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl bg-white/12 hover:bg-white/20 text-xs font-semibold text-white border border-white/20 transition-colors"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {copied ? (
                        <motion.span
                          key="copied"
                          initial={{ scale: 0.7, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.7, opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex items-center gap-1.5 text-brand-300"
                        >
                          <CheckCheck size={13} aria-hidden="true" />
                          <span>Copied</span>
                        </motion.span>
                      ) : (
                        <motion.span
                          key="copy"
                          initial={{ scale: 0.7, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.7, opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex items-center gap-1.5"
                        >
                          <Copy size={13} aria-hidden="true" />
                          <span>Copy Code</span>
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFlatScanMode((v) => !v)}
                    aria-pressed={flatScanMode}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold border transition-colors ${
                      flatScanMode
                        ? "bg-[#0F766E] text-white border-[#2DD4BF]"
                        : "bg-white/10 hover:bg-white/18 text-slate-200 border-white/15"
                    }`}
                  >
                    <ScanLine size={13} aria-hidden="true" />
                    <span>Flat Scan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold text-slate-200 border border-white/15 transition-colors"
                  >
                    <RotateCw size={13} aria-hidden="true" />
                    <span>Flip for Details</span>
                  </button>
                </div>
              </div>
            </div>

            {/* BACK FACE — Pharmacy Details, Generic Salt & Hold Policy */}
            <div
              aria-hidden={!flipped}
              {...inertAttr(!flipped)}
              style={{ transform: prefersReducedMotion ? undefined : "rotateY(180deg)" }}
              className={`col-start-1 row-start-1 flip-face rounded-3xl overflow-hidden bg-gradient-to-br from-white via-white to-brand-50/50 text-navy-900 border border-slate-200/90 shadow-contact-lg p-5 flex flex-col justify-between gap-4 ${
                prefersReducedMotion && !flipped ? "opacity-0 pointer-events-none" : ""
              }`}
            >
              <div className="space-y-3.5 text-left">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-700 block">
                      Pass Details &amp; Policy
                    </span>
                    <strong className="text-base font-extrabold text-navy-900">
                      {reservation.pharmacyName}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFlipped(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-xl bg-surface-base hover:bg-slate-200/70 text-xs font-bold text-navy-900 border border-slate-200 transition-colors shrink-0"
                  >
                    <ArrowLeft size={13} aria-hidden="true" />
                    <span>Back</span>
                  </button>
                </div>

                {/* Full Address */}
                <div className="bg-surface-base/90 border border-slate-200/70 rounded-2xl p-3 text-xs space-y-1.5">
                  <div className="flex items-start gap-2">
                    <MapPin size={14} className="text-brand-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="text-ink-secondary leading-relaxed">
                      {reservation.pharmacyAddress}
                    </span>
                  </div>
                  <a
                    href={resolvedDirections}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-brand-700 hover:underline font-bold pl-5"
                  >
                    <Navigation size={12} aria-hidden="true" /> Open Directions
                  </a>
                </div>

                {/* Generic Salt Note */}
                {genericName && (
                  <div className="bg-brand-50/75 border border-brand-200/80 rounded-2xl p-2.5 text-xs flex items-start gap-2">
                    <FlaskConical size={14} className="text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-bold text-navy-900 block">Generic Salt Note</span>
                      <span className="text-ink-secondary">{genericName}</span>
                    </div>
                  </div>
                )}

                {/* Hold Policy Checklist */}
                <div className="space-y-1.5 text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    Hold Policy Checklist
                  </span>
                  <ul className="space-y-1.5 text-ink-secondary">
                    <li className="flex items-center gap-2">
                      <Check size={13} className="text-emeraldTrust-600 shrink-0" aria-hidden="true" />
                      <span>Zero prepayment — pay ₹{reservation.totalPrice} at counter</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check size={13} className="text-emeraldTrust-600 shrink-0" aria-hidden="true" />
                      <span>Show QR or code {reservation.code} to chemist</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <FileText
                        size={13}
                        className={
                          prescriptionRequired ? "text-alert-coral shrink-0" : "text-emeraldTrust-600 shrink-0"
                        }
                        aria-hidden="true"
                      />
                      <span>
                        {prescriptionRequired
                          ? "Valid original doctor's prescription required at pickup"
                          : "Verify medicine strength & expiry before paying"}
                      </span>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="holo-pass-ticket-divider holo-pass-ticket-divider--light pt-3 text-[11px] flex items-center justify-between gap-2 text-ink-muted">
                <span>Expires</span>
                <strong className="text-navy-900 font-bold tabular-nums text-right">
                  {countdown.exactExpiry}
                </strong>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Grounded Mobile-Friendly Actions Beneath the 3D Pass */}
      <div className="max-w-[360px] mx-auto space-y-2.5 pt-1">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => (onPrint ? onPrint() : window.print())}
            className="btn-outline btn-sm min-h-[40px]"
          >
            <Printer size={13} aria-hidden="true" />
            <span>Print Pass</span>
          </button>
          <a
            href={resolvedDirections}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-outline btn-sm min-h-[40px]"
          >
            <Navigation size={13} aria-hidden="true" />
            <span>Directions</span>
          </a>
        </div>

        {(reservation.pharmacyPhone || (onCancel && isActiveHold)) && (
          <div className="flex items-center gap-2">
            {reservation.pharmacyPhone && (
              <a
                href={`tel:${reservation.pharmacyPhone.replace(/[^0-9+]/g, "")}`}
                className="btn-outline btn-sm flex-1 min-h-[40px]"
              >
                <Phone size={13} aria-hidden="true" />
                <span>Call Store</span>
              </a>
            )}
            {onCancel && isActiveHold && (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => onCancel(reservation.id)}
                className="btn-danger btn-sm flex-1 min-h-[40px]"
              >
                <XCircle size={13} aria-hidden="true" />
                <span>{cancelling ? "Cancelling..." : "Cancel Hold"}</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          {onClose && (
            <button type="button" onClick={onClose} className="btn-primary flex-1 min-h-[42px]">
              {primaryActionLabel}
            </button>
          )}
          {secondaryAction}
        </div>
      </div>
    </div>
  );
};
