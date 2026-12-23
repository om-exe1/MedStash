import React, { Component, Suspense, lazy, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { Activity, Clock, MapPin, Pause, Play } from "lucide-react";
import { Medicine, Pharmacy } from "../../types/domain";
import { HeroFallbackIllustration } from "./HeroFallbackIllustration";

const Hero3DScene = lazy(() => import("./Hero3DScene"));

const PARALLAX_SPRING = { stiffness: 180, damping: 24, mass: 0.6 };

function detectWebGLAndCapability(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  if (
    typeof navigator !== "undefined" &&
    navigator.hardwareConcurrency &&
    navigator.hardwareConcurrency <= 2
  ) {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; onError?: () => void; children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface Hero3DShowcaseProps {
  backendConnected: boolean;
  medicines: Medicine[];
  pharmacies: Pharmacy[];
  loadingMedicines: boolean;
}

export const Hero3DShowcase: React.FC<Hero3DShowcaseProps> = ({
  backendConnected,
  medicines,
  pharmacies,
  loadingMedicines,
}) => {
  const navigate = useNavigate();
  const stageRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const [canUseWebGL, setCanUseWebGL] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [isFinePointer, setIsFinePointer] = useState<boolean>(false);

  // Subtle Z-depth parallax offsets for the overlapping sample preview card.
  const targetX = useMotionValue(0);
  const targetY = useMotionValue(0);
  const cardX = useSpring(targetX, PARALLAX_SPRING);
  const cardY = useSpring(targetY, PARALLAX_SPRING);

  useEffect(() => {
    setCanUseWebGL(detectWebGLAndCapability());

    const reducedMq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const fineMq = window.matchMedia?.("(pointer: fine) and (hover: hover)");

    if (fineMq) {
      setIsFinePointer(fineMq.matches);
    }

    const onReducedChange = () => setCanUseWebGL(detectWebGLAndCapability());
    const onFineChange = (e: MediaQueryListEvent) => setIsFinePointer(e.matches);

    reducedMq?.addEventListener?.("change", onReducedChange);
    fineMq?.addEventListener?.("change", onFineChange);
    return () => {
      reducedMq?.removeEventListener?.("change", onReducedChange);
      fineMq?.removeEventListener?.("change", onFineChange);
    };
  }, []);

  const parallaxEnabled = isFinePointer && !prefersReducedMotion;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!parallaxEnabled || e.pointerType !== "mouse") return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    targetX.set(nx * -8);
    targetY.set(ny * -6);
  };

  const handlePointerLeave = () => {
    targetX.set(0);
    targetY.set(0);
  };

  const previewMedicines = medicines.slice(0, 2);
  const verifiedStoresCount = pharmacies.filter((p) => p.verified).length;

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative"
    >
      {/* Main Dark Clinical Glass 3D Stage */}
      <div className="glass-panel-navy text-white rounded-3xl p-4 sm:p-5 relative overflow-hidden flex flex-col justify-between min-h-[370px] sm:min-h-[400px]">
        {/* Soft Studio Ambient Lighting */}
        <div
          aria-hidden="true"
          className="absolute -top-20 -left-16 w-60 h-60 rounded-full bg-brand-400/18 blur-3xl pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -right-12 w-56 h-56 rounded-full bg-clinical-400/18 blur-3xl pointer-events-none"
        />

        {/* Top HUD Header */}
        <div className="relative z-10 flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
          <div>
            <span className="text-[10px] font-bold text-brand-300 uppercase tracking-widest block">
              Clinical Stock Core
            </span>
            <span className="text-sm font-bold text-white">Neighborhood Availability</span>
          </div>

          <div className="flex items-center gap-2">
            {canUseWebGL && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Play 3D motion" : "Pause 3D motion"}
                title={paused ? "Resume 3D animation" : "Pause 3D animation"}
                className="p-2 min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 border border-white/15 transition-colors"
              >
                {paused ? (
                  <Play size={13} aria-hidden="true" />
                ) : (
                  <Pause size={13} aria-hidden="true" />
                )}
              </button>
            )}

            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                backendConnected
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/30"
                  : "bg-rose-500/15 text-rose-300 border-rose-400/30"
              }`}
            >
              <Activity size={12} aria-hidden="true" />
              {backendConnected ? "API Live" : "Offline"}
            </span>
          </div>
        </div>

        {/* Central Lazy-Loaded React Three Fiber Scene (with CSS 3D fallback) */}
        <div className="relative z-10 h-48 sm:h-52 my-1">
          {canUseWebGL ? (
            <WebGLErrorBoundary
              fallback={<HeroFallbackIllustration animate={false} />}
              onError={() => setCanUseWebGL(false)}
            >
              <Suspense fallback={<HeroFallbackIllustration animate={!paused} />}>
                <Hero3DScene
                  paused={paused}
                  onUnsupported={() => setCanUseWebGL(false)}
                />
              </Suspense>
            </WebGLErrorBoundary>
          ) : (
            <HeroFallbackIllustration animate={false} />
          )}
        </div>

        {/* Interactive Medicine Quick-Jump & Real Metrics Strip (no nested backdrop-filter) */}
        <div className="relative z-10 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {loadingMedicines && previewMedicines.length === 0 ? (
              <>
                <div className="h-14 rounded-xl bg-white/10 animate-pulse border border-white/10" />
                <div className="h-14 rounded-xl bg-white/10 animate-pulse border border-white/10" />
              </>
            ) : previewMedicines.length > 0 ? (
              previewMedicines.map((med) => {
                const stocked = pharmacies.find((p) => {
                  const st = p.inventory?.[med.id];
                  return Boolean(
                    st &&
                      st.status !== "Out of stock" &&
                      st.status !== "Unknown" &&
                      (st.quantity ?? 0) > 0 &&
                      st.price !== null
                  );
                });
                const displayPrice = stocked?.inventory?.[med.id]?.price ?? med.basePrice;
                return (
                  <button
                    key={med.id}
                    type="button"
                    onClick={() => navigate(`/medicine/${med.id}`)}
                    className="text-left bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 border-t-white/25 rounded-xl p-2.5 flex items-center justify-between gap-2 transition-colors group"
                  >
                    <div className="min-w-0">
                      <strong className="text-xs font-bold text-white block truncate group-hover:text-brand-300 transition-colors">
                        {med.name}
                      </strong>
                      <span className="text-[10px] text-slate-300 block truncate">
                        {stocked ? stocked.name : med.generic}
                      </span>
                    </div>
                    <span className="text-xs font-extrabold text-brand-300 tabular-nums shrink-0 bg-navy-950/60 px-2 py-1 rounded-lg border border-white/10">
                      ₹{displayPrice}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="sm:col-span-2 bg-white/[0.08] border border-white/15 rounded-xl p-2.5 text-xs text-slate-300 text-center">
                Connect to MedStash backend to view real-time inventory.
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-navy-950/55 border border-white/10 rounded-xl py-1.5 px-2">
              <span className="text-sm sm:text-base font-extrabold text-white tabular-nums block leading-tight">
                {pharmacies.length}
              </span>
              <span className="text-[10px] text-slate-300 font-medium">Listed Stores</span>
            </div>
            <div className="bg-navy-950/55 border border-white/10 rounded-xl py-1.5 px-2">
              <span className="text-sm sm:text-base font-extrabold text-brand-300 tabular-nums block leading-tight">
                {verifiedStoresCount}
              </span>
              <span className="text-[10px] text-slate-300 font-medium">Verified</span>
            </div>
            <div className="bg-navy-950/55 border border-white/10 rounded-xl py-1.5 px-2">
              <span className="text-sm sm:text-base font-extrabold text-white tabular-nums block leading-tight">
                {medicines.length}
              </span>
              <span className="text-[10px] text-slate-300 font-medium">Catalog Items</span>
            </div>
          </div>
        </div>
      </div>

      {/* Overlapping Floating Pickup Preview Card (clearly labeled as Sample Preview) */}
      <motion.aside
        aria-label="Sample pickup hold preview"
        style={parallaxEnabled ? { x: cardX, y: cardY } : undefined}
        className="relative z-20 mt-3 sm:mt-3 lg:mt-0 lg:absolute lg:-left-8 lg:-bottom-6 lg:w-[270px] surface-glass rounded-2xl p-3.5 shadow-contact-lg"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="inline-flex items-center gap-1.5">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emeraldTrust-500" />
            </span>
            <span className="text-[11px] font-bold text-navy-900">Ready for pickup</span>
          </div>
          <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
            Sample Preview
          </span>
        </div>

        <p className="text-xs font-semibold text-navy-900 leading-snug truncate">
          Neighborhood Chemist Counter
        </p>

        <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-50 text-brand-800 border border-brand-200/80 tabular-nums">
            <MapPin size={10} className="text-brand-600" aria-hidden="true" />
            0.8 km
          </span>
          <span className="badge-countdown text-[10px] px-2 py-0.5">
            <Clock size={10} aria-hidden="true" />
            23h 48m hold
          </span>
        </div>
      </motion.aside>
    </div>
  );
};
