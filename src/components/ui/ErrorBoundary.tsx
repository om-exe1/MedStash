import React from "react";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("MedStash UI ErrorBoundary caught:", error, info.componentStack);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <main className="max-w-lg mx-auto px-4 py-16 text-center">
          <div className="bg-white border border-[#E2E8F0] rounded-3xl p-8 shadow-sm space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto">
              <AlertTriangle size={22} aria-hidden="true" />
            </div>
            <h1 className="text-xl font-extrabold text-[#0F172A]">Something went wrong</h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              This view ran into a rendering problem. Try reloading the page or returning home.
            </p>
            <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: "" });
                  window.location.reload();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-sm font-semibold transition-colors"
              >
                <RefreshCw size={14} aria-hidden="true" />
                Reload Page
              </button>
              <a
                href="/"
                onClick={() => this.setState({ hasError: false, message: "" })}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] text-[#0F172A] text-sm font-semibold transition-colors"
              >
                <Home size={14} aria-hidden="true" />
                Go Home
              </a>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
