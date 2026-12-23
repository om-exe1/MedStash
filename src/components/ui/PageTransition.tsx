import React from "react";
import { motion } from "motion/react";

interface PageTransitionProps {
  children: React.ReactNode;
  className?: string;
}

const ENTER_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * PageTransition — Fast ~220ms route transition combining subtle crossfade
 * and a 12px vertical spatial shift. Automatically flattens under
 * MotionConfig reducedMotion="user".
 */
export const PageTransition: React.FC<PageTransitionProps> = ({
  children,
  className = "",
}) => (
  <motion.div
    initial={{ opacity: 0, y: 12 }}
    animate={{
      opacity: 1,
      y: 0,
      transition: { duration: 0.22, ease: ENTER_EASE },
    }}
    exit={{
      opacity: 0,
      y: -6,
      transition: { duration: 0.12, ease: "easeIn" },
    }}
    className={className}
  >
    {children}
  </motion.div>
);
