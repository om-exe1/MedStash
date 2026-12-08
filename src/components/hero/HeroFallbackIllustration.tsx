import React from "react";
import { ShieldCheck, Sparkles } from "lucide-react";

interface HeroFallbackIllustrationProps {
  animate?: boolean;
  label?: string;
}

export const HeroFallbackIllustration: React.FC<HeroFallbackIllustrationProps> = ({
  animate = true,
  label = "3D Healthcare Preview",
}) => {
  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden select-none"
      aria-label={label}
    >
      {/* Ambient Radial Lighting */}
      <div
        aria-hidden="true"
        className="absolute w-64 h-64 rounded-full bg-clinical-500/20 blur-3xl -top-10 -right-10 pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute w-56 h-56 rounded-full bg-teal-400/20 blur-3xl bottom-0 left-0 pointer-events-none"
      />

      {/* Orbital Rings */}
      <div
        aria-hidden="true"
        className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center"
      >
        <div className="absolute inset-0 rounded-full border border-teal-300/30 rotate-12 scale-x-110" />
        <div className="absolute inset-4 rounded-full border border-clinical-300/25 -rotate-12 scale-y-95" />

        {/* Central Frosted Glass Clinical Core */}
        <div
          className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-br from-white/20 to-white/5 backdrop-blur-md border border-white/25 shadow-elevated flex items-center justify-center ${
            animate ? "ms-float-slow" : ""
          }`}
        >
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-teal-400 to-clinical-600 flex items-center justify-center shadow-lg">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-9 h-9 text-white"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.75"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
        </div>

        {/* Floating Stylized Dual-Tone Capsules */}
        <div
          className="absolute -top-2 right-4 w-12 h-5 rounded-full overflow-hidden border border-white/30 shadow-lg rotate-[28deg] flex"
          aria-hidden="true"
        >
          <span className="w-1/2 h-full bg-white/95" />
          <span className="w-1/2 h-full bg-teal-400" />
        </div>

        <div
          className="absolute bottom-6 -left-2 w-11 h-4.5 rounded-full overflow-hidden border border-white/30 shadow-lg -rotate-[22deg] flex"
          aria-hidden="true"
        >
          <span className="w-1/2 h-full bg-clinical-400" />
          <span className="w-1/2 h-full bg-white/95" />
        </div>

        <div
          className="absolute top-12 -left-4 px-2.5 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[10px] font-bold text-teal-200 flex items-center gap-1 shadow-md"
          aria-hidden="true"
        >
          <ShieldCheck size={11} className="text-teal-300" />
          <span>Verified</span>
        </div>

        <div
          className="absolute bottom-10 -right-2 px-2.5 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[10px] font-bold text-clinical-100 flex items-center gap-1 shadow-md"
          aria-hidden="true"
        >
          <Sparkles size={11} className="text-clinical-300" />
          <span>Live Stock</span>
        </div>
      </div>
    </div>
  );
};
