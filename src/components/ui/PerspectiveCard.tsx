import React, { useRef, useState } from "react";
import { motion } from "motion/react";

interface PerspectiveCardProps {
  children: React.ReactNode;
  className?: string;
  maxTiltDeg?: number;
}

export const PerspectiveCard: React.FC<PerspectiveCardProps> = ({
  children,
  className = "",
  maxTiltDeg = 4.5,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number; active: boolean }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });

  const canAnimateTilt = () => {
    if (typeof window === "undefined") return false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    if (!window.matchMedia?.("(pointer: fine)").matches) return false;
    return true;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !canAnimateTilt()) return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * 2 * maxTiltDeg;
    const rx = (0.5 - py) * 2 * maxTiltDeg;

    setTilt({
      rx,
      ry,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    if (!tilt.active) return;
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{
        perspective: "1000px",
      }}
      className="h-full"
    >
      <div
        style={{
          transform: tilt.active
            ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateZ(4px)`
            : "rotateX(0deg) rotateY(0deg) translateZ(0px)",
          transition: tilt.active
            ? "transform 120ms ease-out, box-shadow 200ms ease"
            : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease",
          transformStyle: "preserve-3d",
        }}
        className={`relative h-full bg-white border border-slate-200/90 rounded-2xl shadow-card hover:shadow-card-hover hover:border-clinical-100 overflow-hidden ${className}`}
      >
        {/* Subtle specular clinical lighting sheen */}
        <div
          aria-hidden="true"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(280px circle at ${tilt.gx}% ${tilt.gy}%, rgba(37, 99, 235, 0.08), transparent 65%)`,
            transition: "opacity 220ms ease",
          }}
          className="absolute inset-0 pointer-events-none"
        />
        <div className="relative z-10 h-full">{children}</div>
      </div>
    </div>
  );
};

interface MotionSectionProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

export const MotionSection: React.FC<MotionSectionProps> = ({
  children,
  className = "",
  delay = 0,
}) => (
  <motion.section
    initial={{ opacity: 0, y: 18 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 0.14 }}
    transition={{ duration: 0.48, delay, ease: [0.22, 1, 0.36, 1] }}
    className={className}
  >
    {children}
  </motion.section>
);
