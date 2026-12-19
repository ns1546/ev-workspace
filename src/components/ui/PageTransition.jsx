import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';

export const SNAPPY_SPRING = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.75,
};

export const FAST_EASE = {
  duration: 0.19,
  ease: [0.22, 1, 0.36, 1],
};

/**
 * MotionPage — Instant, GPU-composited directional page shift (190ms, zero exit-blocking freeze).
 */
export function MotionPage({ pageKey, direction = 0, fullHeight = false, children, style = {}, className = '' }) {
  const offsetX = direction === 0 ? 0 : direction > 0 ? 18 : -18;
  const offsetY = direction === 0 ? 8 : 0;

  return (
    <motion.div
      key={pageKey}
      initial={{ opacity: 0.55, x: offsetX, y: offsetY }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={FAST_EASE}
      className={className}
      style={{
        ...(fullHeight ? { height: '100%', minHeight: 0 } : { minHeight: '100%' }),
        display: 'flex',
        flexDirection: 'column',
        willChange: 'transform, opacity',
        ...style,
      }}
    >
      {children}
    </motion.div>
  );
}

/**
 * StaggerCard — Subtle GPU-accelerated staggered card entrance (capped delay so long lists stay instant).
 */
export function StaggerCard({ index = 0, children, style = {}, className = '', ...rest }) {
  const delay = Math.min(index, 6) * 0.028;
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
      style={style}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/**
 * AnimatedCounter — Smooth tabular-nums count-up for KPI tiles (zero layout jitter).
 */
export function AnimatedCounter({ value = 0, suffix = '', className = '', style = {} }) {
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    const start = display;
    const diff = target - start;
    if (diff === 0) return undefined;
    const duration = 260;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + diff * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return (
    <span className={`evo-num ${className}`} style={style}>
      {display}
      {suffix}
    </span>
  );
}
