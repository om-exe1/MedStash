import React from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { useApp } from "../context/AppContext";

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();

  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-[1200] flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none"
    >
      {toasts.map((toast) => {
        const isSuccess = toast.type === "success";
        const isError = toast.type === "error";

        return (
          <div
            key={toast.id}
            role={isError ? "alert" : "status"}
            className={`pointer-events-auto flex items-start gap-3 p-4 rounded-2xl border shadow-elevated bg-white border-l-4 ${
              isSuccess
                ? "border-emerald-200 border-l-emerald-600"
                : isError
                ? "border-rose-200 border-l-rose-600"
                : "border-clinical-100 border-l-clinical-600"
            }`}
          >
            <div className="shrink-0 mt-0.5">
              {isSuccess && <CheckCircle2 size={18} className="text-emerald-600" aria-hidden="true" />}
              {isError && <AlertCircle size={18} className="text-rose-600" aria-hidden="true" />}
              {!isSuccess && !isError && <Info size={18} className="text-clinical-600" aria-hidden="true" />}
            </div>

            <div className="flex-1 text-xs min-w-0">
              <strong className="font-bold block text-navy-900 text-sm">
                {toast.title}
              </strong>
              <span className="text-slate-600 mt-0.5 block leading-relaxed">
                {toast.message}
              </span>
            </div>

            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="text-slate-400 hover:text-navy-900 hover:bg-slate-100 p-1.5 rounded-lg shrink-0 transition-colors"
              aria-label={`Dismiss ${toast.title}`}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
