import React, { useEffect, useRef, useState } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";

const PULL_SPRING = { stiffness: 320, damping: 20, mass: 0.45 };

export type MagneticButtonVariant =
  | "primary"
  | "emerald"
  | "secondary"
  | "outline"
  | "danger"
  | "unstyled";

export type MagneticButtonSize = "sm" | "md" | "lg" | "none";

interface MagneticBaseProps {
  children: React.ReactNode;
  /** Subtle pointer attraction distance in pixels (clamped between 0 and 5px). */
  maxPull?: number;
  variant?: MagneticButtonVariant;
  size?: MagneticButtonSize;
  className?: string;
  /** Disable magnetic pull while keeping press feedback. */
  disableMagnet?: boolean;
}

type MagneticAsButtonProps = MagneticBaseProps &
  Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart" | "children"
  > & {
    to?: undefined;
    href?: undefined;
  };

type MagneticAsLinkProps = MagneticBaseProps &
  Omit<
    LinkProps,
    "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart" | "children"
  > & {
    href?: undefined;
    disabled?: boolean;
  };

type MagneticAsAnchorProps = MagneticBaseProps &
  Omit<
    React.AnchorHTMLAttributes<HTMLAnchorElement>,
    "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart" | "children"
  > & {
    to?: undefined;
    href: string;
    disabled?: boolean;
  };

export type MagneticButtonProps =
  | MagneticAsButtonProps
  | MagneticAsLinkProps
  | MagneticAsAnchorProps;

const VARIANT_CLASSES: Record<MagneticButtonVariant, string> = {
  primary:
    "bg-navy-900 hover:bg-navy-800 active:bg-navy-950 text-white border border-navy-800/80 shadow-tactile specular-top-edge",
  emerald:
    "bg-brand-600 hover:bg-brand-700 active:bg-brand-800 text-white border border-brand-500/40 shadow-tactile specular-top-edge",
  secondary:
    "bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-200/80 shadow-contact-sm specular-top-edge",
  outline:
    "bg-white hover:bg-slate-50 text-ink-secondary border border-slate-300/90 shadow-contact-sm specular-top-edge",
  danger:
    "bg-alert-coral-bg hover:bg-rose-100 text-alert-coral-ink border border-alert-coral-border shadow-contact-sm",
  unstyled: "",
};

const SIZE_CLASSES: Record<MagneticButtonSize, string> = {
  sm: "px-3.5 py-1.5 min-h-[36px] text-xs rounded-xl gap-1.5",
  md: "px-4 py-2.5 min-h-[40px] text-sm rounded-xl gap-2",
  lg: "px-6 py-3 min-h-[48px] text-base rounded-2xl gap-2.5",
  none: "",
};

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

const MotionLink = motion.create(Link);

/**
 * MagneticButton — Tactile interactive control with subtle 3-5px pointer pull,
 * crisp scale(0.97) press depth, and top specular rim highlight.
 * Automatically disables pointer pull on touch devices and reduced motion.
 */
export const MagneticButton: React.FC<MagneticButtonProps> = (props) => {
  const {
    children,
    maxPull = 4,
    variant = "primary",
    size = "md",
    className = "",
    disableMagnet = false,
  } = props;

  const prefersReducedMotion = useReducedMotion();
  const isFinePointer = useFinePointer();
  const hostRef = useRef<HTMLElement | null>(null);

  const isDisabled = "disabled" in props && Boolean(props.disabled);
  const magnetEnabled = !disableMagnet && !isDisabled && !prefersReducedMotion && isFinePointer;
  const clampedPull = Math.min(Math.max(maxPull, 0), 5);

  const targetX = useMotionValue(0);
  const targetY = useMotionValue(0);
  const x = useSpring(targetX, PULL_SPRING);
  const y = useSpring(targetY, PULL_SPRING);

  useEffect(() => {
    if (!magnetEnabled) {
      targetX.set(0);
      targetY.set(0);
    }
  }, [magnetEnabled, targetX, targetY]);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!magnetEnabled || e.pointerType !== "mouse") return;
    const el = hostRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const offsetX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const offsetY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);

    targetX.set(Math.max(-1, Math.min(1, offsetX)) * clampedPull);
    targetY.set(Math.max(-1, Math.min(1, offsetY)) * clampedPull);
  };

  const handlePointerLeave = () => {
    targetX.set(0);
    targetY.set(0);
  };

  const baseClasses =
    variant === "unstyled"
      ? className
      : `inline-flex items-center justify-center font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed overflow-hidden ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`;

  const motionProps = {
    style: magnetEnabled ? { x, y } : undefined,
    whileTap: !isDisabled && !prefersReducedMotion ? { scale: 0.97 } : undefined,
    transition: { type: "spring" as const, stiffness: 520, damping: 32 },
  };

  if ("to" in props && props.to !== undefined) {
    const {
      children: _c,
      maxPull: _mp,
      variant: _v,
      size: _s,
      className: _cn,
      disableMagnet: _dm,
      disabled: _d,
      onPointerMove,
      onPointerLeave,
      ...linkRest
    } = props as MagneticAsLinkProps;

    return (
      <MotionLink
        ref={hostRef as React.RefObject<HTMLAnchorElement>}
        {...linkRest}
        {...motionProps}
        onPointerMove={(e: React.PointerEvent<HTMLAnchorElement>) => {
          handlePointerMove(e);
          onPointerMove?.(e);
        }}
        onPointerLeave={(e: React.PointerEvent<HTMLAnchorElement>) => {
          handlePointerLeave();
          onPointerLeave?.(e);
        }}
        className={baseClasses}
      >
        {children}
      </MotionLink>
    );
  }

  if ("href" in props && props.href !== undefined) {
    const {
      children: _c,
      maxPull: _mp,
      variant: _v,
      size: _s,
      className: _cn,
      disableMagnet: _dm,
      disabled: _d,
      onPointerMove,
      onPointerLeave,
      ...anchorRest
    } = props as MagneticAsAnchorProps;

    return (
      <motion.a
        ref={hostRef as React.RefObject<HTMLAnchorElement>}
        {...anchorRest}
        {...motionProps}
        onPointerMove={(e: React.PointerEvent<HTMLAnchorElement>) => {
          handlePointerMove(e);
          onPointerMove?.(e);
        }}
        onPointerLeave={(e: React.PointerEvent<HTMLAnchorElement>) => {
          handlePointerLeave();
          onPointerLeave?.(e);
        }}
        className={baseClasses}
      >
        {children}
      </motion.a>
    );
  }

  const {
    children: _c,
    maxPull: _mp,
    variant: _v,
    size: _s,
    className: _cn,
    disableMagnet: _dm,
    type = "button",
    onPointerMove,
    onPointerLeave,
    ...buttonRest
  } = props as MagneticAsButtonProps;

  return (
    <motion.button
      ref={hostRef as React.RefObject<HTMLButtonElement>}
      type={type}
      {...buttonRest}
      {...motionProps}
      onPointerMove={(e: React.PointerEvent<HTMLButtonElement>) => {
        handlePointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e: React.PointerEvent<HTMLButtonElement>) => {
        handlePointerLeave();
        onPointerLeave?.(e);
      }}
      className={baseClasses}
    >
      {children}
    </motion.button>
  );
};
