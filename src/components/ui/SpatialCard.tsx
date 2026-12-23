import React, { useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";

const TILT_SPRING = { stiffness: 280, damping: 24, mass: 0.55 };
const SHEEN_SPRING = { stiffness: 300, damping: 30, mass: 0.5 };

export type SpatialCardSurface = "elevated" | "glass" | "bare";

export interface SpatialCardProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart"
  > {
  children: React.ReactNode;
  /** Maximum tilt angle in degrees (capped at 6deg for clinical precision). */
  maxTiltDeg?: number;
  /** Surface elevation preset. Prefer "elevated" when nested inside glass containers. */
  surface?: SpatialCardSurface;
  /** Optional radial sheen tint color (CSS color value). */
  sheenColor?: string;
  /** Additional classes applied to the outer perspective wrapper. */
  wrapperClassName?: string;
  /** Disable 3D tilt even on fine-pointer devices. */
  disableTilt?: boolean;
}

function useFinePointer(): boolean {
  const [isFine, setIsFine] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(pointer: fine) and (hover: hover)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(pointer: fine) and (hover: hover)");
    const onChange = (event: MediaQueryListEvent) => setIsFine(event.matches);
    setIsFine(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isFine;
}

const SURFACE_CLASSES: Record<SpatialCardSurface, string> = {
  elevated:
    "surface-elevated rounded-2xl transition-[box-shadow,border-color] duration-200 hover:shadow-contact-lg hover:border-brand-200/80",
  glass:
    "surface-glass rounded-2xl transition-[box-shadow,border-color] duration-200 hover:shadow-contact-lg hover:border-white/90",
  bare: "",
};

/**
 * SpatialCard — GPU-accelerated 3D tilt surface with spring return,
 * cursor-tracking specular sheen, and automatic disable on touch or reduced motion.
 */
export const SpatialCard: React.FC<SpatialCardProps> = ({
  children,
  className = "",
  wrapperClassName = "",
  maxTiltDeg = 6,
  surface = "elevated",
  sheenColor = "rgba(20, 184, 166, 0.14)",
  disableTilt = false,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const isFinePointer = useFinePointer();

  const tiltEnabled = !disableTilt && !prefersReducedMotion && isFinePointer;
  const clampedMaxTilt = Math.min(Math.max(maxTiltDeg, 0), 6);

  // Motion values prevent React re-renders during 60/120Hz pointer tracking.
  const targetRx = useMotionValue(0);
  const targetRy = useMotionValue(0);
  const targetGx = useMotionValue(25);
  const targetGy = useMotionValue(15);
  const targetSheenOpacity = useMotionValue(0);

  const rotateX = useSpring(targetRx, TILT_SPRING);
  const rotateY = useSpring(targetRy, TILT_SPRING);
  const sheenX = useSpring(targetGx, SHEEN_SPRING);
  const sheenY = useSpring(targetGy, SHEEN_SPRING);
  const sheenOpacity = useSpring(targetSheenOpacity, { stiffness: 260, damping: 28 });

  const sheenBackground = useMotionTemplate`radial-gradient(320px circle at ${sheenX}% ${sheenY}%, ${sheenColor}, rgba(255, 255, 255, 0.12) 28%, transparent 65%)`;

  useEffect(() => {
    if (!tiltEnabled) {
      targetRx.set(0);
      targetRy.set(0);
      targetSheenOpacity.set(0);
    }
  }, [tiltEnabled, targetRx, targetRy, targetSheenOpacity]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
    if (!tiltEnabled || e.pointerType !== "mouse") return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const py = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

    targetRy.set((px - 0.5) * 2 * clampedMaxTilt);
    targetRx.set((0.5 - py) * 2 * clampedMaxTilt);
    targetGx.set(px * 100);
    targetGy.set(py * 100);
    targetSheenOpacity.set(1);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e);
    targetRx.set(0);
    targetRy.set(0);
    targetSheenOpacity.set(0);
  };

  return (
    <div
      style={{ perspective: "1000px" }}
      className={`h-full ${wrapperClassName}`}
    >
      <motion.div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={
          tiltEnabled
            ? {
                rotateX,
                rotateY,
                transformStyle: "preserve-3d",
                willChange: "transform",
              }
            : undefined
        }
        className={`relative h-full overflow-hidden ${SURFACE_CLASSES[surface]} ${className}`}
        {...rest}
      >
        {/* Crisp 1px top-left specular rim highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px z-20"
          style={{
            background:
              "linear-gradient(90deg, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.55) 45%, transparent 100%)",
          }}
        />

        {/* Cursor-tracking radial specular sheen (desktop fine pointer only) */}
        {tiltEnabled && (
          <motion.div
            aria-hidden="true"
            style={{
              opacity: sheenOpacity,
              background: sheenBackground,
            }}
            className="pointer-events-none absolute inset-0 z-10 rounded-[inherit]"
          />
        )}

        <div className="relative z-20 h-full">{children}</div>
      </motion.div>
    </div>
  );
};
