import React from "react";
import { Routes, Route, Link, Navigate, useLocation } from "react-router-dom";
import { AnimatePresence, MotionConfig } from "motion/react";
import { AppProvider, useApp } from "./context/AppContext";
import { Navbar } from "./components/Navbar";
import { ReservationModal } from "./components/ReservationModal";
import { ToastContainer } from "./components/ToastContainer";
import { PageTransition } from "./components/ui/PageTransition";
import { Home } from "./pages/Home";
import { SearchPage } from "./pages/SearchPage";
import { MedicineDetails } from "./pages/MedicineDetails";
import { MapPage } from "./pages/MapPage";
import { Dashboard } from "./pages/Dashboard";
import { LoginPage } from "./pages/LoginPage";
import { PharmacyOwnerDashboard } from "./pages/PharmacyOwnerDashboard";
import { AlertTriangle, RefreshCw, ShieldCheck, Activity, MapPin } from "lucide-react";

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <AnimatePresence
      mode="wait"
      initial={false}
      onExitComplete={() => {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }}
    >
      <PageTransition key={location.pathname}>
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/medicine/:id" element={<MedicineDetails />} />
          <Route path="/map" element={<MapPage />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute allowedRoles={["patient"]}>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/pharmacy-dashboard"
            element={
              <ProtectedRoute allowedRoles={["pharmacy_owner"]}>
                <PharmacyOwnerDashboard />
              </ProtectedRoute>
            }
          />
          <Route path="/owner" element={<Navigate to="/pharmacy-dashboard" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </PageTransition>
    </AnimatePresence>
  );
}

const ProtectedRoute: React.FC<{
  allowedRoles: Array<"patient" | "pharmacy_owner">;
  children: React.ReactElement;
}> = ({ allowedRoles, children }) => {
  const { currentUser, authLoading } = useApp();
  const location = useLocation();

  if (authLoading) {
    return (
      <main id="main-content" className="max-w-3xl mx-auto px-4 py-16">
        <div className="med-card text-center py-12 space-y-3">
          <RefreshCw size={24} className="text-clinical-600 mx-auto animate-spin" aria-hidden="true" />
          <p className="text-sm font-semibold text-navy-900">Verifying your authenticated session...</p>
          <p className="text-xs text-slate-500">Checking secure session cookie with MedStash API.</p>
        </div>
      </main>
    );
  }

  if (!currentUser) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  if (!allowedRoles.includes(currentUser.role)) {
    const target = currentUser.role === "pharmacy_owner" ? "/pharmacy-dashboard" : "/dashboard";
    return <Navigate to={target} replace />;
  }

  return children;
};

function ConnectionBanner() {
  const { backendConnected, apiError, isRefreshing, refreshData } = useApp();
  if (backendConnected || !apiError) return null;

  return (
    <div role="alert" className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-950">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <AlertTriangle size={15} className="text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-bold">API Disconnected:</strong> {apiError}
          </span>
        </div>
        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => refreshData()}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-300 disabled:opacity-60 font-semibold text-amber-950 shrink-0 transition-colors"
        >
          <RefreshCw size={12} className={isRefreshing ? "animate-spin" : ""} aria-hidden="true" />
          {isRefreshing ? "Retrying..." : "Retry Connection"}
        </button>
      </div>
    </div>
  );
}

function Footer() {
  return (
    <footer className="bg-navy-950 text-slate-300 mt-16 border-t border-navy-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-navy-800 border border-navy-700 text-teal-400 flex items-center justify-center">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </div>
              <div>
                <span className="font-extrabold text-lg text-white tracking-tight">
                  Med<span className="text-teal-400">Stash</span>
                </span>
                <span className="block text-[10px] uppercase tracking-widest text-slate-400 font-semibold">
                  Clinical Stock Visibility
                </span>
              </div>
            </div>
            <p className="text-slate-400 max-w-md text-xs sm:text-sm leading-relaxed">
              Real-time neighborhood pharmacy stock discovery, transparent counter price comparison, and 24-hour pickup holds built on verified store inventories and OpenStreetMap location services.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300 bg-navy-900 px-3 py-1 rounded-full border border-navy-700">
                <ShieldCheck size={13} aria-hidden="true" /> Zero Prepayment Hold
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-clinical-100 bg-navy-900 px-3 py-1 rounded-full border border-navy-700">
                <MapPin size={13} aria-hidden="true" /> OpenStreetMap Directory
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 bg-navy-900 px-3 py-1 rounded-full border border-navy-700">
                <Activity size={13} aria-hidden="true" /> Live API Auth
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-bold text-white text-xs uppercase tracking-wider">
              Patient Access
            </h2>
            <ul className="space-y-2 text-sm">
              <li>
                <Link to="/" className="text-slate-300 hover:text-teal-300 transition-colors">
                  Home Overview
                </Link>
              </li>
              <li>
                <Link to="/search" className="text-slate-300 hover:text-teal-300 transition-colors">
                  Find Medicine &amp; Compare
                </Link>
              </li>
              <li>
                <Link to="/map" className="text-slate-300 hover:text-teal-300 transition-colors">
                  Interactive Pharmacy Map
                </Link>
              </li>
              <li>
                <Link to="/dashboard" className="text-slate-300 hover:text-teal-300 transition-colors">
                  Patient Pickup Dashboard
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h2 className="font-bold text-white text-xs uppercase tracking-wider">
              Pharmacy Partners
            </h2>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  to="/pharmacy-dashboard"
                  className="text-slate-300 hover:text-teal-300 transition-colors"
                >
                  Store Inventory Portal
                </Link>
              </li>
              <li>
                <Link
                  to="/login?role=pharmacy_owner"
                  className="text-slate-300 hover:text-teal-300 transition-colors"
                >
                  Partner Pharmacy Sign In
                </Link>
              </li>
              <li>
                <Link to="/login" className="text-slate-300 hover:text-teal-300 transition-colors">
                  Create Patient or Store Account
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-navy-800 mt-10 pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-3">
          <span>
            &copy; {new Date().getFullYear()} MedStash Health Tech. Prescription medications require valid Rx verification at pickup.
          </span>
          <span className="text-slate-500">React · TypeScript · FastAPI</span>
        </div>
      </div>
    </footer>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <div className="min-h-screen flex flex-col bg-surface-base text-slate-800">
          <a
            href="#main-content"
            className="visually-hidden fixed top-3 left-3 z-[1200] px-4 py-2 bg-navy-900 text-white font-semibold text-sm rounded-xl shadow-contact-lg"
          >
            Skip to main content
          </a>
          <Navbar />
          <ConnectionBanner />
          <div id="main-content" className="flex-1">
            <AnimatedRoutes />
          </div>
          <Footer />
          <ReservationModal />
          <ToastContainer />
        </div>
      </AppProvider>
    </MotionConfig>
  );
}
