import React, { Suspense, lazy, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, Pause, Play } from "lucide-react";
import { Medicine, Pharmacy } from "../../types/domain";
import { HeroFallbackIllustration } from "./HeroFallbackIllustration";

const Hero3DScene = lazy(() => import("./Hero3DScene"));

function detectWebGLAndCapability(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) {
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
  const [canUseWebGL, setCanUseWebGL] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);

  useEffect(() => {
    setCanUseWebGL(detectWebGLAndCapability());

    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const onChange = () => setCanUseWebGL(detectWebGLAndCapability());
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const previewMedicines = medicines.slice(0, 2);
  const verifiedStoresCount = pharmacies.filter((p) => p.verified).length;

  return (
    <div className="glass-panel-navy text-white rounded-3xl p-5 sm:p-6 relative overflow-hidden flex flex-col justify-between min-h-[420px] sm:min-h-[450px]">
      {/* Subtle Ambient Light Mesh */}
      <div
        aria-hidden="true"
        className="absolute -top-20 -right-16 w-64 h-64 rounded-full bg-clinical-500/20 blur-3xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-teal-400/15 blur-3xl pointer-events-none"
      />

      {/* Top Glass HUD Header */}
      <div className="relative z-10 flex items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div>
          <span className="text-[10px] font-bold text-teal-300 uppercase tracking-widest block">
            3D Network Core
          </span>
          <span className="text-sm font-bold text-white">Live Pharmacy Availability</span>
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

      {/* Central Interactive 3D Canvas (or Fallback) */}
      <div className="relative z-10 h-52 sm:h-60 my-2">
        {canUseWebGL ? (
          <Suspense fallback={<HeroFallbackIllustration animate={!paused} />}>
            <Hero3DScene paused={paused} onUnsupported={() => setCanUseWebGL(false)} />
          </Suspense>
        ) : (
          <HeroFallbackIllustration animate={false} />
        )}
      </div>

      {/* Layered Floating Glassmorphic Data Cards */}
      <div className="relative z-10 space-y-2.5">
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
                  className="text-left bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 rounded-xl p-2.5 flex items-center justify-between gap-2 transition-colors group"
                >
                  <div className="min-w-0">
                    <strong className="text-xs font-bold text-white block truncate group-hover:text-teal-300 transition-colors">
                      {med.name}
                    </strong>
                    <span className="text-[10px] text-slate-300 block truncate">
                      {stocked ? stocked.name : med.generic}
                    </span>
                  </div>
                  <span className="text-xs font-extrabold text-teal-300 tabular-nums shrink-0 bg-navy-950/50 px-2 py-1 rounded-lg border border-white/10">
                    ₹{displayPrice}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="sm:col-span-2 bg-white/10 border border-white/15 rounded-xl p-3 text-xs text-slate-300 text-center">
              Connect to MedStash backend to view real-time inventory.
            </div>
          )}
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-navy-950/50 backdrop-blur-sm border border-white/10 rounded-xl py-2 px-2">
            <span className="text-base font-extrabold text-white tabular-nums block">
              {pharmacies.length}
            </span>
            <span className="text-[10px] text-slate-300 font-medium">Listed Stores</span>
          </div>
          <div className="bg-navy-950/50 backdrop-blur-sm border border-white/10 rounded-xl py-2 px-2">
            <span className="text-base font-extrabold text-teal-300 tabular-nums block">
              {verifiedStoresCount}
            </span>
            <span className="text-[10px] text-slate-300 font-medium">Verified</span>
          </div>
          <div className="bg-navy-950/50 backdrop-blur-sm border border-white/10 rounded-xl py-2 px-2">
            <span className="text-base font-extrabold text-white tabular-nums block">
              {medicines.length}
            </span>
            <span className="text-[10px] text-slate-300 font-medium">Catalog Items</span>
          </div>
        </div>
      </div>
    </div>
  );
};
