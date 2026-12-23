import React, { useEffect, useState } from "react";
import { AlertCircle, RefreshCw, Server } from "lucide-react";

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = "",
}) => (
  <div
    className={`bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3 shadow-card ${className}`}
  >
    <div className="w-12 h-12 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0] text-[#0F766E] flex items-center justify-center mx-auto">
      {icon}
    </div>
    <div className="space-y-1 max-w-md mx-auto">
      <h3 className="text-base font-bold text-[#0F172A]">{title}</h3>
      <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">{description}</p>
    </div>
    {action && <div className="pt-2 flex items-center justify-center gap-2 flex-wrap">{action}</div>}
  </div>
);

interface ErrorStateProps {
  title: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  onRetry,
  retryLabel = "Retry Request",
  retrying = false,
  className = "",
}) => (
  <div
    role="alert"
    className={`bg-rose-50/70 border border-rose-200 rounded-2xl p-6 sm:p-8 text-center space-y-3 ${className}`}
  >
    <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
      <AlertCircle size={22} aria-hidden="true" />
    </div>
    <div className="space-y-1 max-w-md mx-auto">
      <h3 className="text-base font-bold text-rose-950">{title}</h3>
      <p className="text-xs sm:text-sm text-rose-800 leading-relaxed">{message}</p>
    </div>
    {onRetry && (
      <div className="pt-1">
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="btn-outline btn-sm border-rose-300 text-rose-900 hover:bg-rose-100/70"
        >
          <RefreshCw size={13} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
          {retrying ? "Retrying..." : retryLabel}
        </button>
      </div>
    )}
  </div>
);

export const CardSkeletonGrid: React.FC<{
  count?: number;
  columns?: string;
  variant?: "catalog" | "store";
  showColdStartHint?: boolean;
}> = ({
  count = 4,
  columns = "grid-cols-1 md:grid-cols-2",
  variant = "catalog",
  showColdStartHint = false,
}) => {
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    if (!showColdStartHint) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), 3200);
    return () => window.clearTimeout(timer);
  }, [showColdStartHint]);

  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading content">
      {delayed && (
        <div
          role="status"
          aria-live="polite"
          className="surface-elevated rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-[#334155] border-[#99F6E4] bg-[#E6F4F1]"
        >
          <span className="w-7 h-7 rounded-xl bg-white border border-[#99F6E4] text-[#0F766E] flex items-center justify-center shrink-0">
            <Server size={14} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <strong className="text-[#0F172A] font-semibold block">
              Waking up the live pharmacy server…
            </strong>
            <span className="text-[11px] text-[#475569]">
              Cold starts can take a few extra seconds. Results will appear automatically.
            </span>
          </div>
        </div>
      )}

      <div className={`grid ${columns} gap-4`}>
        {Array.from({ length: count }).map((_, idx) =>
          variant === "store" ? (
            <div
              key={idx}
              className="surface-elevated rounded-2xl p-5 flex flex-col md:flex-row justify-between gap-4"
            >
              <div className="flex-1 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-44 rounded-lg ms-shimmer" />
                  <div className="h-5 w-24 rounded-full ms-shimmer" />
                </div>
                <div className="h-3.5 w-3/4 rounded ms-shimmer" />
                <div className="flex items-center gap-2">
                  <div className="h-6 w-24 rounded-lg ms-shimmer" />
                  <div className="h-6 w-16 rounded-lg ms-shimmer" />
                  <div className="h-5 w-28 rounded-full ms-shimmer" />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <div className="h-5 w-24 rounded-full ms-shimmer" />
                  <div className="h-5 w-20 rounded-full ms-shimmer" />
                </div>
              </div>
              <div className="flex md:flex-col items-center md:items-end justify-between border-t md:border-t-0 md:border-l border-slate-100 pt-3.5 md:pt-0 md:pl-5 gap-3 md:min-w-[175px]">
                <div className="space-y-1.5 flex flex-col md:items-end">
                  <div className="h-2.5 w-16 rounded ms-shimmer" />
                  <div className="h-7 w-20 rounded-lg ms-shimmer" />
                </div>
                <div className="h-10 w-28 rounded-xl ms-shimmer" />
              </div>
            </div>
          ) : (
            <div
              key={idx}
              className="surface-elevated rounded-2xl p-5 flex flex-col justify-between gap-4 min-h-[258px]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex gap-1.5">
                    <div className="h-5 w-20 rounded-full ms-shimmer" />
                    <div className="h-5 w-14 rounded-full ms-shimmer" />
                    <div className="h-5 w-16 rounded-full ms-shimmer" />
                  </div>
                  <div className="h-7 w-7 rounded-lg ms-shimmer" />
                </div>
                <div className="space-y-2">
                  <div className="h-5 w-3/5 rounded-lg ms-shimmer" />
                  <div className="h-3.5 w-2/5 rounded ms-shimmer" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-3.5 w-full rounded ms-shimmer" />
                  <div className="h-3.5 w-5/6 rounded ms-shimmer" />
                </div>
                <div className="flex gap-1.5">
                  <div className="h-5 w-16 rounded-md ms-shimmer" />
                  <div className="h-5 w-20 rounded-md ms-shimmer" />
                </div>
              </div>
              <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="space-y-1.5">
                  <div className="h-5 w-20 rounded ms-shimmer" />
                  <div className="h-3 w-28 rounded ms-shimmer" />
                </div>
                <div className="flex gap-2">
                  <div className="h-9 w-24 rounded-xl ms-shimmer" />
                  <div className="h-9 w-28 rounded-xl ms-shimmer" />
                </div>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
