import { Reservation } from "../types/domain";

export interface HoldTimeInfo {
  /** Fraction of hold window remaining in [0, 1]. */
  fraction: number;
  /** Compact countdown text or fallback deadline string. */
  compactLabel: string;
  /** Full clock-style timer (HH:MM:SS or MM:SS) when ISO expiry is available. */
  timerLabel: string;
  /** Exact localized expiry timestamp for the back face of the pass. */
  exactExpiry: string;
  tone: "emerald" | "amber" | "coral" | "slate";
  isParsed: boolean;
  isExpired: boolean;
}

function parseTimestamp(iso?: string | null, fallback?: string): number {
  if (iso) {
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return ms;
  }
  if (fallback) {
    // Only trust fallback strings that explicitly include a 4-digit year (avoids V8 year-2001 bug).
    if (/\b20\d{2}\b/.test(fallback)) {
      const ms = Date.parse(fallback);
      if (!Number.isNaN(ms)) return ms;
    }
  }
  return Number.NaN;
}

export function getHoldTimeInfo(reservation: Reservation, nowMs: number = Date.now()): HoldTimeInfo {
  const deadlineMs = parseTimestamp(reservation.expiresAtIso, reservation.pickupDeadline);
  const createdMs = parseTimestamp(reservation.createdAtIso, reservation.createdAt);
  const isTerminal = reservation.status === "Picked Up" || reservation.status === "Cancelled";

  if (isTerminal) {
    return {
      fraction: reservation.status === "Picked Up" ? 1 : 0,
      compactLabel: reservation.status === "Picked Up" ? "Dispensed" : "Cancelled",
      timerLabel: reservation.status === "Picked Up" ? "Dispensed" : "Cancelled",
      exactExpiry: Number.isNaN(deadlineMs)
        ? reservation.pickupDeadline
        : new Date(deadlineMs).toLocaleString(),
      tone: "slate",
      isParsed: !Number.isNaN(deadlineMs),
      isExpired: false,
    };
  }

  if (Number.isNaN(deadlineMs)) {
    return {
      fraction: 0.85,
      compactLabel: reservation.pickupDeadline || "24h hold",
      timerLabel: reservation.pickupDeadline || "24h hold",
      exactExpiry: reservation.pickupDeadline || "Standard 24-hour counter hold",
      tone: "emerald",
      isParsed: false,
      isExpired: false,
    };
  }

  const totalWindowMs =
    !Number.isNaN(createdMs) && deadlineMs > createdMs
      ? deadlineMs - createdMs
      : 24 * 60 * 60 * 1000;
  const remainingMs = Math.max(0, deadlineMs - nowMs);
  const fraction = Math.min(1, Math.max(0, remainingMs / totalWindowMs));
  const isExpired = remainingMs <= 0;

  const hours = Math.floor(remainingMs / (1000 * 60 * 60));
  const minutes = Math.floor((remainingMs / (1000 * 60)) % 60);
  const seconds = Math.floor((remainingMs / 1000) % 60);

  let compactLabel: string;
  let timerLabel: string;
  if (isExpired) {
    compactLabel = "Expired";
    timerLabel = "Expired";
  } else if (hours >= 1) {
    compactLabel = `${hours}h ${minutes}m left`;
    timerLabel = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
      seconds
    ).padStart(2, "0")}`;
  } else {
    const minsDisplay = Math.max(1, minutes);
    compactLabel = `${minsDisplay}m left`;
    timerLabel = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  let tone: HoldTimeInfo["tone"];
  if (isExpired) {
    tone = "slate";
  } else if (fraction > 0.5) {
    tone = "emerald";
  } else if (fraction > 0.15) {
    tone = "amber";
  } else {
    tone = "coral";
  }

  return {
    fraction,
    compactLabel,
    timerLabel,
    exactExpiry: new Date(deadlineMs).toLocaleString(),
    tone,
    isParsed: true,
    isExpired,
  };
}
