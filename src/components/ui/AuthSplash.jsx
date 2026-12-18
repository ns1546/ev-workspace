import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';

const STATUS_STEPS = [
  'Establishing encrypted channel',
  'Verifying workspace identity',
  'Preparing your workspace',
];

/**
 * AuthSplash — Soothing, enterprise-grade session verification screen.
 * Inspired by Apple / Stripe Identity / Linear: velvety obsidian-slate canvas,
 * gentle aurora drift, precision circular SVG arc bezel, glass sheen medallion,
 * cross-fading status copy, and a razor-thin silk shimmer hairline.
 */
export default function AuthSplash({ message = '' }) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % STATUS_STEPS.length);
    }, 1800);
    return () => clearInterval(id);
  }, []);

  const activeMessage = stepIdx === 0 && message ? message : STATUS_STEPS[stepIdx];

  return (
    <div
      style={{
        minHeight: '100dvh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        background: 'linear-gradient(165deg, #090D16 0%, #0D1422 52%, #080C14 100%)',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        padding: 24,
        boxSizing: 'border-box',
      }}
    >
      {/* Ultra-soft drifting aurora atmosphere (calm, eye-soothing, zero glare) */}
      <motion.div
        animate={{ x: [-18, 22, -18], y: [-12, 16, -12], opacity: [0.22, 0.34, 0.22] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          width: 460,
          height: 460,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(96, 142, 212, 0.22) 0%, rgba(56, 86, 142, 0.08) 45%, transparent 72%)',
          filter: 'blur(54px)',
          top: '18%',
          left: 'calc(50% - 260px)',
          pointerEvents: 'none',
        }}
      />
      <motion.div
        animate={{ x: [18, -20, 18], y: [14, -14, 14], opacity: [0.16, 0.26, 0.16] }}
        transition={{ duration: 13, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          width: 380,
          height: 380,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(139, 152, 218, 0.18) 0%, transparent 70%)',
          filter: 'blur(58px)',
          bottom: '16%',
          left: 'calc(50% - 140px)',
          pointerEvents: 'none',
        }}
      />

      {/* Fine top vignette for spatial depth */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse 80% 60% at 50% 48%, transparent 30%, rgba(4, 7, 13, 0.65) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Center Medallion & Precision Circular SVG Bezel */}
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        style={{
          position: 'relative',
          width: 136,
          height: 136,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 2,
        }}
      >
        {/* Meditative expanding breath halo */}
        <motion.div
          animate={{ scale: [0.88, 1.32], opacity: [0.26, 0] }}
          transition={{ duration: 3.8, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'absolute',
            inset: 6,
            borderRadius: '50%',
            border: '1px solid rgba(186, 208, 240, 0.32)',
            pointerEvents: 'none',
          }}
        />
        <motion.div
          animate={{ scale: [0.88, 1.32], opacity: [0.2, 0] }}
          transition={{ duration: 3.8, delay: 1.9, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'absolute',
            inset: 6,
            borderRadius: '50%',
            border: '1px solid rgba(186, 208, 240, 0.24)',
            pointerEvents: 'none',
          }}
        />

        {/* Precision Circular SVG Track + Silky Sweeping Arc */}
        <svg
          width="136"
          height="136"
          viewBox="0 0 136 136"
          style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
        >
          <defs>
            <linearGradient id="evo-splash-arc" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(255, 255, 255, 0.0)" />
              <stop offset="45%" stopColor="rgba(165, 200, 242, 0.55)" />
              <stop offset="100%" stopColor="rgba(241, 245, 249, 0.95)" />
            </linearGradient>
          </defs>
          {/* Subtle static precision hairline track */}
          <circle
            cx="68"
            cy="68"
            r="60"
            fill="none"
            stroke="rgba(226, 232, 240, 0.08)"
            strokeWidth="1.25"
          />
          {/* Smooth gliding progress arc */}
          <motion.circle
            cx="68"
            cy="68"
            r="60"
            fill="none"
            stroke="url(#evo-splash-arc)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="115 262"
            animate={{ rotate: 360 }}
            transition={{ duration: 2.6, repeat: Infinity, ease: 'linear' }}
            style={{ transformOrigin: '68px 68px' }}
          />
        </svg>

        {/* Frosted Circular Medallion with Luxury Glass Sheen */}
        <motion.div
          animate={{ scale: [1, 1.022, 1] }}
          transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            width: 88,
            height: 88,
            borderRadius: '50%',
            background: 'linear-gradient(145deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.025) 100%)',
            border: '1px solid rgba(255, 255, 255, 0.11)',
            backdropFilter: 'blur(22px)',
            WebkitBackdropFilter: 'blur(22px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
            boxSizing: 'border-box',
            position: 'relative',
            overflow: 'hidden',
            boxShadow: '0 18px 44px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
          }}
        >
          {/* Delicate watch-glass specular sheen */}
          <motion.div
            animate={{ x: ['-150%', '220%'] }}
            transition={{ duration: 3.8, repeat: Infinity, repeatDelay: 1.4, ease: [0.4, 0, 0.2, 1] }}
            style={{
              position: 'absolute',
              inset: -10,
              width: '45%',
              background: 'linear-gradient(105deg, transparent 20%, rgba(255, 255, 255, 0.16) 50%, transparent 80%)',
              transform: 'skewX(-18deg)',
              pointerEvents: 'none',
            }}
          />
          <img
            src="/ev_logo.png"
            alt="Evorise"
            style={{ width: '100%', height: '100%', objectFit: 'contain', position: 'relative', zIndex: 1 }}
          />
        </motion.div>
      </motion.div>

      {/* Brand Wordmark & Calm Cross-Fading Verification Status */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.16, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        style={{ textAlign: 'center', marginTop: 28, zIndex: 2 }}
      >
        <div
          style={{
            fontSize: 19,
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color: 'rgba(248, 250, 252, 0.96)',
          }}
        >
          Evorise <span style={{ color: 'rgba(186, 208, 240, 0.72)', fontWeight: 500 }}>Workspace</span>
        </div>

        {/* Fixed-height slot prevents any layout jump when status copy cross-fades */}
        <div style={{ height: 22, marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
          <AnimatePresence mode="wait">
            <motion.span
              key={activeMessage}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              style={{
                fontSize: 12.5,
                fontWeight: 500,
                color: 'rgba(203, 213, 225, 0.62)',
                letterSpacing: '0.01em',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                whiteSpace: 'nowrap',
              }}
            >
              <motion.span
                animate={{ opacity: [0.45, 1, 0.45] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#93C5FD',
                  display: 'inline-block',
                }}
              />
              {activeMessage}
            </motion.span>
          </AnimatePresence>
        </div>

        {/* Razor-thin 1.5px silk hairline indicator */}
        <div
          style={{
            width: 144,
            height: 1.5,
            borderRadius: 999,
            background: 'rgba(226, 232, 240, 0.1)',
            overflow: 'hidden',
            margin: '16px auto 0',
            position: 'relative',
          }}
        >
          <motion.div
            animate={{ x: ['-100%', '260%'] }}
            transition={{ duration: 2.1, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
            style={{
              width: '40%',
              height: '100%',
              borderRadius: 999,
              background: 'linear-gradient(90deg, transparent, rgba(226, 232, 240, 0.85), transparent)',
            }}
          />
        </div>
      </motion.div>

      {/* Whisper-quiet footer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.4, duration: 0.8 }}
        style={{
          position: 'absolute',
          bottom: 'max(28px, env(safe-area-inset-bottom))',
          fontSize: 10.5,
          fontWeight: 600,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: 'rgba(148, 163, 184, 0.34)',
        }}
      >
        End-to-End Encrypted
      </motion.div>
    </div>
  );
}
