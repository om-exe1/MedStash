import React, { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Menu,
  X,
  Store,
  User,
  LogOut,
  MapPin,
  ShoppingBag,
  LogIn,
  FlaskConical,
  Activity,
} from "lucide-react";
import { useApp } from "../context/AppContext";

export const Navbar: React.FC = () => {
  const {
    currentUser,
    logout,
    reservations,
    backendConnected,
    demoMode,
    locationName,
    isLocating,
    detectLiveLocation,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();

  const activeReservationsCount = reservations.filter(
    (r) => r.status === "Confirmed" || r.status === "Ready for pickup"
  ).length;

  const isChemist = currentUser?.role === "pharmacy_owner";

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    await logout();
    navigate("/");
    setMobileMenuOpen(false);
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors inline-flex items-center gap-1.5 ${
      isActive
        ? "bg-navy-900 text-white shadow-xs"
        : "text-slate-600 hover:text-navy-900 hover:bg-surface-subtle"
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        {/* Brand Logo */}
        <Link
          to="/"
          className="flex items-center gap-2.5 group shrink-0 rounded-xl"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="w-9 h-9 rounded-xl bg-navy-900 text-teal-400 flex items-center justify-center shadow-sm group-hover:bg-navy-800 transition-colors">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
          <div className="flex flex-col">
            <span className="font-extrabold text-lg sm:text-xl text-navy-900 tracking-tight leading-none">
              Med<span className="text-clinical-700">Stash</span>
            </span>
            <span className="text-[10px] text-slate-500 font-semibold tracking-wider uppercase mt-0.5">
              Pharmacy Network
            </span>
          </div>
        </Link>

        {/* Primary Desktop Navigation */}
        <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
          <NavLink to="/" end className={navLinkClass}>
            Home
          </NavLink>
          <NavLink to="/search" className={navLinkClass}>
            Find Medicine
          </NavLink>
          <NavLink to="/map" className={navLinkClass}>
            Pharmacy Map
          </NavLink>
          {currentUser && (
            <NavLink
              to={isChemist ? "/pharmacy-dashboard" : "/dashboard"}
              className={navLinkClass}
            >
              {isChemist ? (
                <Store size={15} aria-hidden="true" />
              ) : (
                <ShoppingBag size={15} aria-hidden="true" />
              )}
              <span>{isChemist ? "Store Portal" : "My Dashboard"}</span>
              {activeReservationsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 bg-teal-600 text-white text-[11px] font-bold rounded-full tabular-nums leading-none">
                  {activeReservationsCount}
                </span>
              )}
            </NavLink>
          )}
        </nav>

        {/* Desktop Utility Controls */}
        <div className="hidden md:flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => detectLiveLocation(true)}
            disabled={isLocating}
            aria-label={`Current location: ${locationName}. Click to detect GPS location`}
            className="flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs text-slate-700 hover:text-navy-900 bg-surface-canvas hover:bg-clinical-50 border border-slate-200 hover:border-clinical-100 rounded-xl transition-colors shrink-0"
          >
            <MapPin
              size={14}
              aria-hidden="true"
              className={`text-teal-600 shrink-0 ${isLocating ? "animate-spin" : ""}`}
            />
            <span className="max-w-[130px] truncate font-semibold">
              {isLocating ? "Locating..." : locationName}
            </span>
          </button>

          {/* Status & Demo Mode Indicators */}
          <div className="hidden xl:flex items-center gap-1.5">
            {backendConnected ? (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                title="FastAPI backend connected"
              >
                <Activity size={11} className="text-emerald-600" aria-hidden="true" />
                Live API
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200"
                title="Backend API unreachable"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-600" aria-hidden="true" />
                Offline
              </span>
            )}
            {backendConnected && demoMode && (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200"
                title="Seeded demo data enabled"
              >
                <FlaskConical size={11} aria-hidden="true" /> Demo
              </span>
            )}
          </div>

          {currentUser ? (
            <div className="flex items-center gap-1.5 pl-1 border-l border-slate-200">
              <Link
                to={isChemist ? "/pharmacy-dashboard" : "/dashboard"}
                className="flex items-center gap-2 px-2.5 py-1.5 min-h-[38px] bg-surface-canvas hover:bg-navy-50 border border-slate-200 rounded-xl text-xs transition-colors"
              >
                <span className="w-6 h-6 rounded-lg bg-navy-900 text-white flex items-center justify-center shrink-0">
                  {isChemist ? (
                    <Store size={12} aria-hidden="true" />
                  ) : (
                    <User size={12} aria-hidden="true" />
                  )}
                </span>
                <div className="hidden xl:flex flex-col text-left leading-tight">
                  <span className="font-bold text-navy-900 truncate max-w-[100px]">
                    {currentUser.name}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    {isChemist ? "Chemist Owner" : "Patient"}
                  </span>
                </div>
              </Link>

              <button
                type="button"
                onClick={handleLogout}
                className="p-2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl border border-transparent hover:border-rose-200 transition-colors shrink-0"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <Link to="/login" className="btn-primary btn-sm px-4 py-2">
              <LogIn size={14} aria-hidden="true" />
              <span>Sign In</span>
            </Link>
          )}
        </div>

        {/* Mobile Hamburger */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="lg:hidden p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-navy-900 hover:bg-surface-subtle rounded-xl border border-slate-200"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
        >
          {mobileMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile"
          className="lg:hidden border-t border-slate-200 bg-white px-4 pt-3 pb-5 space-y-3 shadow-elevated"
        >
          {/* Location & Status Bar */}
          <div className="flex items-center justify-between gap-2 bg-surface-canvas border border-slate-200 rounded-xl p-3">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin size={15} className="text-teal-600 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold text-navy-900 truncate">{locationName}</span>
            </div>
            <button
              type="button"
              onClick={() => detectLiveLocation(true)}
              disabled={isLocating}
              className="btn-secondary btn-sm py-1 px-2.5 shrink-0"
            >
              {isLocating ? "Locating..." : "Detect GPS"}
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap px-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                backendConnected
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-rose-50 text-rose-800 border-rose-200"
              }`}
            >
              <Activity size={11} aria-hidden="true" />
              {backendConnected ? "Live API Connected" : "API Offline"}
            </span>
            {backendConnected && demoMode && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <FlaskConical size={11} aria-hidden="true" /> Demo Data Active
              </span>
            )}
          </div>

          <div className="space-y-1">
            <NavLink
              to="/"
              end
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold ${
                  isActive ? "bg-navy-900 text-white" : "text-slate-700 hover:bg-surface-subtle"
                }`
              }
            >
              <span>Home</span>
            </NavLink>
            <NavLink
              to="/search"
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold ${
                  isActive ? "bg-navy-900 text-white" : "text-slate-700 hover:bg-surface-subtle"
                }`
              }
            >
              <span>Find Medicine</span>
            </NavLink>
            <NavLink
              to="/map"
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold ${
                  isActive ? "bg-navy-900 text-white" : "text-slate-700 hover:bg-surface-subtle"
                }`
              }
            >
              <span>Pharmacy Map</span>
            </NavLink>
            {currentUser && (
              <NavLink
                to={isChemist ? "/pharmacy-dashboard" : "/dashboard"}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold ${
                    isActive ? "bg-navy-900 text-white" : "text-slate-700 hover:bg-surface-subtle"
                  }`
                }
              >
                <span className="inline-flex items-center gap-2">
                  {isChemist ? <Store size={16} aria-hidden="true" /> : <ShoppingBag size={16} aria-hidden="true" />}
                  {isChemist ? "Store Portal" : "My Dashboard"}
                </span>
                {activeReservationsCount > 0 && (
                  <span className="px-2 py-0.5 bg-teal-600 text-white text-xs font-bold rounded-full tabular-nums">
                    {activeReservationsCount}
                  </span>
                )}
              </NavLink>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
            {currentUser ? (
              <>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-navy-900 block truncate">
                    {currentUser.name}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isChemist ? "Pharmacy Owner" : "Patient Account"}
                  </span>
                </div>
                <button type="button" onClick={handleLogout} className="btn-danger btn-sm shrink-0">
                  <LogOut size={13} aria-hidden="true" /> Sign Out
                </button>
              </>
            ) : (
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="btn-primary w-full"
              >
                <LogIn size={15} aria-hidden="true" /> Sign In / Register
              </Link>
            )}
          </div>
        </nav>
      )}
    </header>
  );
};
