import React from "react";
import { MapPin, ShieldCheck, Clock } from "lucide-react";

interface HeroFallbackIllustrationProps {
  animate?: boolean;
  label?: string;
}

/**
 * Crisp CSS 3D fallback rendered while the WebGL chunk lazy-loads,
 * on WebGL failure/context loss, or when prefers-reduced-motion is enabled.
 */
export const HeroFallbackIllustration: React.FC<HeroFallbackIllustrationProps> = ({
  animate = true,
  label = "Interactive pharmacy network preview",
}) => {
  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden select-none"
      role="img"
      aria-label={label}
      style={{ perspective: "900px" }}
    >
      {/* Subtle Ambient Studio Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-56 h-56 rounded-full bg-brand-400/20 blur-3xl -top-10 -left-8"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-52 h-52 rounded-full bg-clinical-400/15 blur-3xl -bottom-8 -right-8"
      />

      {/* CSS 3D Tilted Orbital Stage */}
      <div
        aria-hidden="true"
        className="relative w-56 h-52 sm:w-64 sm:h-56 flex items-center justify-center"
        style={{
          transform: "rotateX(12deg) rotateY(-10deg)",
          transformStyle: "preserve-3d",
        }}
      >
        {/* Concentric Orbital Rings */}
        <div
          className="absolute w-48 h-48 sm:w-56 sm:h-56 rounded-full border border-brand-300/35"
          style={{ transform: "rotateX(68deg) rotateZ(18deg)" }}
        />
        <div
          className="absolute w-56 h-56 sm:w-64 sm:h-64 rounded-full border border-slate-300/20"
          style={{ transform: "rotateX(70deg) rotateZ(-22deg)" }}
        />

        {/* Orbital Location Pin Dots */}
        <span
          className="absolute top-6 right-5 w-3 h-3 rounded-full bg-emeraldTrust-500 ring-4 ring-emeraldTrust-500/20 shadow-contact-sm"
          style={{ transform: "translateZ(26px)" }}
        />
        <span
          className="absolute bottom-7 left-5 w-2.5 h-2.5 rounded-full bg-sky-400 ring-4 ring-sky-400/20 shadow-contact-sm"
          style={{ transform: "translateZ(18px)" }}
        />

        {/* Layered Glass Backplane Card */}
        <div
          className="absolute w-32 h-24 rounded-2xl border border-white/15 bg-white/[0.06] shadow-contact-md"
          style={{
            transform: "translate3d(-34px, -22px, -18px) rotate(-10deg)",
          }}
        />

        {/* Centerpiece Frosted Translucent Capsule */}
        <div
          className={`relative flex items-center justify-center ${
            animate ? "ms-float-slow" : ""
          }`}
          style={{ transform: "translateZ(28px)" }}
        >
          <div
            className="relative w-20 h-36 rounded-full overflow-hidden border border-white/35 shadow-contact-lg flex flex-col"
            style={{
              transform: "rotate(-32deg)",
              boxShadow:
                "inset 0 2px 6px rgba(255,255,255,0.45), 0 18px 32px -10px rgba(2,6,23,0.55)",
            }}
          >
            {/* Frosted Glass Upper Half with subtle pellets */}
            <div className="relative h-1/2 w-full bg-gradient-to-br from-white/35 via-brand-100/25 to-brand-300/20 border-b border-white/35 flex items-center justify-center gap-1 flex-wrap p-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-brand-400/80 shadow-xs" />
              <span className="w-2 h-2 rounded-full bg-white/85" />
              <span className="w-2 h-2 rounded-full bg-emeraldTrust-500/80" />
              <span className="w-2 h-2 rounded-full bg-sky-200/80" />
            </div>
            {/* Satin Medical Teal Lower Half */}
            <div className="h-1/2 w-full bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 relative">
              <div className="absolute inset-y-2 left-2 w-2 rounded-full bg-white/25" />
            </div>
          </div>

          {/* Floating Pharmacy Cross Ring Emblem */}
          <div
            className="absolute -right-7 -top-2 w-11 h-11 rounded-full border border-white/30 bg-navy-900/75 shadow-contact-md flex items-center justify-center"
            style={{ transform: "translateZ(24px)" }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-5 h-5 text-brand-400"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
        </div>

        {/* Floating Layered Glass Chips */}
        <div
          className="absolute top-5 -left-3 sm:-left-5 px-2.5 py-1.5 rounded-xl bg-white/12 border border-white/25 border-t-white/40 text-[10px] font-semibold text-brand-100 flex items-center gap-1.5 shadow-contact-md"
          style={{ transform: "translateZ(36px)" }}
        >
          <ShieldCheck size={12} className="text-brand-300" aria-hidden="true" />
          <span>Verified</span>
        </div>

        <div
          className="absolute bottom-6 -right-2 sm:-right-4 px-2.5 py-1.5 rounded-xl bg-white/12 border border-white/25 border-t-white/40 text-[10px] font-semibold text-white flex items-center gap-1.5 shadow-contact-md"
          style={{ transform: "translateZ(40px)" }}
        >
          <MapPin size={11} className="text-emeraldTrust-500" aria-hidden="true" />
          <span>Nearby</span>
        </div>

        <div
          className="absolute -bottom-1 left-2 px-2 py-1 rounded-full bg-alert-amber-bg/95 border border-alert-amber-border text-[9px] font-bold text-alert-amber-ink flex items-center gap-1 shadow-contact-sm"
          style={{ transform: "translateZ(44px)" }}
        >
          <Clock size={10} aria-hidden="true" />
          <span>24h Hold</span>
        </div>
      </div>
    </div>
  );
};
