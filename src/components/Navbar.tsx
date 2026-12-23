import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
import { MagneticButton } from "./ui/MagneticButton";

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  icon?: "store" | "bag";
  badge?: number;
}

const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.75 };
const DRAWER_SPRING = { type: "spring" as const, stiffness: 380, damping: 34, mass: 0.85 };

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
  const [isScrolled, setIsScrolled] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const location = useLocation();
  const navigate = useNavigate();

  const activeReservationsCount = reservations.filter(
    (r) => r.status === "Confirmed" || r.status === "Ready for pickup"
  ).length;

  const isChemist = currentUser?.role === "pharmacy_owner";

  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { to: "/", label: "Home", end: true },
      { to: "/search", label: "Find Medicine" },
      { to: "/map", label: "Pharmacy Map" },
    ];
    if (currentUser) {
      items.push({
        to: isChemist ? "/pharmacy-dashboard" : "/dashboard",
        label: isChemist ? "Store Portal" : "My Dashboard",
        icon: isChemist ? "store" : "bag",
        badge: activeReservationsCount,
      });
    }
    return items;
  }, [currentUser, isChemist, activeReservationsCount]);

  const isRouteActive = (item: NavItem) => {
    if (item.end) return location.pathname === item.to;
    return (
      location.pathname === item.to ||
      location.pathname.startsWith(`${item.to}/`)
    );
  };

  // Track subtle scroll depth so the floating glass dock increases shadow smoothly.
  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close mobile drawer on route change.
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Escape dismissal and scroll lock while mobile drawer is open.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    await logout();
    navigate("/");
    setMobileMenuOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-[1050] pointer-events-none px-3 sm:px-5 lg:px-6 pt-2.5 sm:pt-3 pb-1">
        <div
          data-scrolled={isScrolled ? "true" : "false"}
          className="surface-glass-dock pointer-events-auto max-w-7xl mx-auto rounded-2xl px-3 sm:px-4 lg:px-5 h-16 flex items-center justify-between gap-2.5 sm:gap-3"
        >
          {/* Brand Logo */}
          <Link
            to="/"
            className="flex items-center gap-2.5 group shrink-0 rounded-xl focus-visible:outline-offset-4"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-navy-900 via-navy-800 to-brand-900 text-brand-400 flex items-center justify-center shadow-contact-sm border border-white/15 specular-top-edge transition-transform duration-200 group-hover:scale-[1.03]">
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
                Med<span className="text-brand-600">Stash</span>
              </span>
              <span className="text-[10px] text-ink-muted font-semibold tracking-wider uppercase mt-0.5">
                Pharmacy Network
              </span>
            </div>
          </Link>

          {/* Primary Desktop Navigation — sliding layoutId active pill (no nested backdrop-filter) */}
          <nav
            aria-label="Primary"
            className="hidden lg:flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.04] border border-slate-900/[0.05]"
          >
            {navItems.map((item) => {
              const active = isRouteActive(item);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={`relative px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? "text-white"
                      : "text-ink-secondary hover:text-navy-900 hover:bg-white/70"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="navbar-active-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-gradient-to-b from-navy-800 to-navy-900 shadow-contact-sm border border-navy-700/70 specular-top-edge"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {item.icon === "store" && <Store size={15} aria-hidden="true" />}
                    {item.icon === "bag" && <ShoppingBag size={15} aria-hidden="true" />}
                    <span>{item.label}</span>
                    {item.badge != null && item.badge > 0 && (
                      <span
                        className={`ml-0.5 px-1.5 py-0.5 text-[11px] font-bold rounded-full tabular-nums leading-none ${
                          active
                            ? "bg-brand-500 text-white"
                            : "bg-brand-600 text-white"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </span>
                </NavLink>
              );
            })}
          </nav>

          {/* Desktop Utility Controls */}
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => detectLiveLocation(true)}
              disabled={isLocating}
              aria-label={`Current location: ${locationName}. Click to detect GPS location`}
              className="flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs text-ink-secondary hover:text-navy-900 bg-white/80 hover:bg-brand-50 border border-slate-200/90 hover:border-brand-200 rounded-xl transition-all shadow-contact-sm active:scale-[0.97] shrink-0"
            >
              <MapPin
                size={14}
                aria-hidden="true"
                className={`text-brand-600 shrink-0 ${isLocating ? "animate-spin" : ""}`}
              />
              <span className="max-w-[126px] truncate font-semibold">
                {isLocating ? "Locating..." : locationName}
              </span>
            </button>

            {/* Status & Demo Mode Indicators */}
            <div className="hidden xl:flex items-center gap-1.5">
              {backendConnected ? (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emeraldTrust-50 text-emeraldTrust-700 border border-emeraldTrust-100"
                  title="FastAPI backend connected"
                >
                  <Activity size={11} className="text-emeraldTrust-600" aria-hidden="true" />
                  Live API
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-alert-coral-bg text-alert-coral-ink border border-alert-coral-border"
                  title="Backend API unreachable"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-alert-coral" aria-hidden="true" />
                  Offline
                </span>
              )}
              {backendConnected && demoMode && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-alert-amber-bg text-alert-amber-ink border border-alert-amber-border"
                  title="Seeded demo data enabled"
                >
                  <FlaskConical size={11} aria-hidden="true" /> Demo
                </span>
              )}
            </div>

            {currentUser ? (
              <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200/80">
                <Link
                  to={isChemist ? "/pharmacy-dashboard" : "/dashboard"}
                  className="flex items-center gap-2 px-2.5 py-1.5 min-h-[38px] bg-white/80 hover:bg-brand-50/70 border border-slate-200/90 hover:border-brand-200 rounded-xl text-xs transition-all shadow-contact-sm active:scale-[0.98]"
                >
                  <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-navy-900 to-brand-800 text-white flex items-center justify-center shrink-0">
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
                    <span className="text-[10px] text-ink-muted font-medium">
                      {isChemist ? "Chemist Owner" : "Patient"}
                    </span>
                  </div>
                </Link>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-ink-muted hover:text-alert-coral-ink hover:bg-alert-coral-bg rounded-xl border border-transparent hover:border-alert-coral-border transition-all active:scale-[0.96] shrink-0"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <MagneticButton to="/login" variant="primary" size="sm" maxPull={3.5} className="px-4 py-2">
                <LogIn size={14} aria-hidden="true" />
                <span>Sign In</span>
              </MagneticButton>
            )}
          </div>

          {/* Mobile Hamburger */}
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-navy-900 bg-white/80 hover:bg-brand-50 rounded-xl border border-slate-200/90 shadow-contact-sm transition-all active:scale-[0.96]"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            <AnimatePresence mode="wait" initial={false}>
              {mobileMenuOpen ? (
                <motion.span
                  key="close"
                  initial={prefersReducedMotion ? false : { rotate: -90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  exit={prefersReducedMotion ? undefined : { rotate: 90, opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex"
                >
                  <X size={20} aria-hidden="true" />
                </motion.span>
              ) : (
                <motion.span
                  key="menu"
                  initial={prefersReducedMotion ? false : { rotate: 90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  exit={prefersReducedMotion ? undefined : { rotate: -90, opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex"
                >
                  <Menu size={20} aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer — elevated above Leaflet maps (z-1000) & canvases */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            {/* Scrim backdrop */}
            <motion.div
              key="mobile-nav-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.18 }}
              onClick={() => {
                setMobileMenuOpen(false);
                triggerRef.current?.focus();
              }}
              aria-hidden="true"
              className="lg:hidden fixed inset-0 z-[1090] bg-navy-950/35"
            />

            {/* Floating Spring Sheet */}
            <motion.nav
              key="mobile-nav-drawer"
              id="mobile-nav-drawer"
              aria-label="Mobile"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: 28, scale: 0.98 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, x: 0, scale: 1 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: 28, scale: 0.98 }
              }
              transition={prefersReducedMotion ? { duration: 0.08 } : DRAWER_SPRING}
              className="lg:hidden fixed top-3 right-3 bottom-3 w-[min(22rem,calc(100dvw-1.5rem))] z-[1100] surface-glass rounded-3xl p-4 flex flex-col gap-4 overflow-y-auto overscroll-contain shadow-contact-lg"
              style={{ backgroundColor: "var(--surface-glass-strong)" }}
            >
              {/* Drawer Header */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-navy-900 to-brand-900 text-brand-400 flex items-center justify-center shadow-contact-sm">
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
                  <span className="font-extrabold text-base text-navy-900 tracking-tight">
                    Med<span className="text-brand-600">Stash</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    triggerRef.current?.focus();
                  }}
                  aria-label="Close navigation menu"
                  className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-ink-secondary hover:text-navy-900 hover:bg-slate-900/5 transition-colors"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {/* Location & Status Bar */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 bg-surface-base/90 border border-slate-200/80 rounded-2xl p-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin size={15} className="text-brand-600 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold text-navy-900 truncate">
                      {locationName}
                    </span>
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

                <div className="flex items-center gap-2 flex-wrap px-0.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      backendConnected
                        ? "bg-emeraldTrust-50 text-emeraldTrust-700 border-emeraldTrust-100"
                        : "bg-alert-coral-bg text-alert-coral-ink border-alert-coral-border"
                    }`}
                  >
                    <Activity size={11} aria-hidden="true" />
                    {backendConnected ? "Live API Connected" : "API Offline"}
                  </span>
                  {backendConnected && demoMode && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-alert-amber-bg text-alert-amber-ink border border-alert-amber-border">
                      <FlaskConical size={11} aria-hidden="true" /> Demo Data Active
                    </span>
                  )}
                </div>
              </div>

              {/* Drawer Navigation Links */}
              <div className="space-y-1 flex-1">
                {navItems.map((item) => {
                  const active = isRouteActive(item);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`relative flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors ${
                        active
                          ? "bg-gradient-to-b from-navy-800 to-navy-900 text-white shadow-contact-sm border border-navy-700/70 specular-top-edge"
                          : "text-ink-secondary hover:text-navy-900 hover:bg-slate-900/[0.04]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {item.icon === "store" && <Store size={16} aria-hidden="true" />}
                        {item.icon === "bag" && <ShoppingBag size={16} aria-hidden="true" />}
                        <span>{item.label}</span>
                      </span>
                      {item.badge != null && item.badge > 0 && (
                        <span className="px-2 py-0.5 bg-brand-600 text-white text-xs font-bold rounded-full tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>

              {/* Account Footer */}
              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-3">
                {currentUser ? (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-navy-900 to-brand-800 text-white flex items-center justify-center shrink-0">
                        {isChemist ? (
                          <Store size={14} aria-hidden="true" />
                        ) : (
                          <User size={14} aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-navy-900 block truncate">
                          {currentUser.name}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {isChemist ? "Pharmacy Owner" : "Patient Account"}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="btn-danger btn-sm shrink-0"
                    >
                      <LogOut size={13} aria-hidden="true" /> Sign Out
                    </button>
                  </>
                ) : (
                  <MagneticButton
                    to="/login"
                    variant="primary"
                    size="md"
                    maxPull={3}
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full"
                  >
                    <LogIn size={15} aria-hidden="true" /> Sign In / Register
                  </MagneticButton>
                )}
              </div>
            </motion.nav>
          </>
        )}
      </AnimatePresence>
    </>
  );
};
