import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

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
    <div className="w-12 h-12 rounded-2xl bg-surface-subtle text-navy-700 flex items-center justify-center mx-auto">
      {icon}
    </div>
    <div className="space-y-1 max-w-md mx-auto">
      <h3 className="text-base font-bold text-navy-900">{title}</h3>
      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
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

export const CardSkeletonGrid: React.FC<{ count?: number; columns?: string }> = ({
  count = 4,
  columns = "grid-cols-1 md:grid-cols-2",
}) => (
  <div className={`grid ${columns} gap-4`} aria-busy="true" aria-label="Loading content">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 animate-pulse shadow-card"
      >
        <div className="flex items-center justify-between">
          <div className="flex gap-2">
            <div className="h-5 w-20 bg-slate-200 rounded-full" />
            <div className="h-5 w-14 bg-slate-100 rounded-full" />
          </div>
          <div className="h-5 w-5 bg-slate-200 rounded-full" />
        </div>
        <div className="space-y-2">
          <div className="h-5 w-3/5 bg-slate-200 rounded" />
          <div className="h-3.5 w-2/5 bg-slate-100 rounded" />
          <div className="h-3.5 w-full bg-slate-100 rounded" />
        </div>
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
          <div className="h-6 w-24 bg-slate-200 rounded" />
          <div className="h-9 w-28 bg-slate-200 rounded-xl" />
        </div>
      </div>
    ))}
  </div>
);
