import { motion } from "framer-motion";
import { ReactNode } from "react";

interface FadeInProps {
  children: ReactNode;
  delay?: number;
  duration?: number;
  className?: string;
}

export function FadeIn({ children, delay = 0, duration = 0.5, className }: FadeInProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration, delay, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

// Scroll-reveal was removed sitewide (owner, 2026-12): content that floats in
// as you scroll is decoration, not information. Kept as a plain wrapper so the
// existing call sites don't change. Motion is only for state, progress and
// feedback - see CLAUDE.md "Motion".
export function FadeInWhenVisible({ children, className }: Omit<FadeInProps, 'duration'>) {
  return <div className={className}>{children}</div>;
}
