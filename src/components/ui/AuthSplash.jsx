import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import LumaSpin from './LumaSpin';

const STATUS_STEPS = [
  'Establishing encrypted channel',
  'Verifying workspace identity',
  'Preparing your workspace',
];

/**
 * AuthSplash — Soothing enterprise session verification screen powered by the elevated LumaSpin.
 */
export default function AuthSplash({ message = '' }) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % STATUS_STEPS.length);
    }, 1900);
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
      {/* Ultra-soft drifting aurora atmosphere */}
      <motion.div
        animate={{ x: [-18, 22, -18], y: [-12, 16, -12], opacity: [0.2, 0.32, 0.2] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          width: 440,
          height: 440,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(96, 142, 212, 0.22) 0%, rgba(56, 86, 142, 0.08) 48%, transparent 72%)',
          filter: 'blur(54px)',
          top: '18%',
          left: 'calc(50% - 240px)',
          pointerEvents: 'none',
        }}
      />
      <motion.div
        animate={{ x: [18, -20, 18], y: [14, -14, 14], opacity: [0.16, 0.25, 0.16] }}
        transition={{ duration: 13, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          width: 380,
          height: 380,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(139, 152, 218, 0.16) 0%, transparent 70%)',
          filter: 'blur(58px)',
          bottom: '16%',
          left: 'calc(50% - 140px)',
          pointerEvents: 'none',
        }}
      />

      {/* Fine ambient vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse 80% 60% at 50% 48%, transparent 30%, rgba(4, 7, 13, 0.65) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Elevated Hero LumaSpin */}
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        style={{ position: 'relative', zIndex: 2 }}
      >
        <LumaSpin
          size={86}
          stroke={3.2}
          duration={2.45}
          variant="dark"
          center={
            <img
              src="/ev_logo.png"
              alt="Evorise"
              style={{ width: 26, height: 26, objectFit: 'contain', opacity: 0.92 }}
            />
          }
        />
      </motion.div>

      {/* Refined Wordmark & Calm Cross-Fading Verification Status */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.14, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        style={{ textAlign: 'center', marginTop: 32, zIndex: 2 }}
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
                color: 'rgba(203, 213, 225, 0.64)',
                letterSpacing: '0.01em',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                whiteSpace: 'nowrap',
              }}
            >
              {activeMessage}
            </motion.span>
          </AnimatePresence>
        </div>
      </motion.div>

      {/* Whisper-quiet footer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.35, duration: 0.8 }}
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
