import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import LumaSpin from './LumaSpin';
import EvoriseMark from './EvoriseMark';

const STATUS_STEPS = [
  'Establishing encrypted channel',
  'Verifying workspace identity',
  'Preparing your workspace',
];

/**
 * AuthSplash — Calm, enterprise-grade verification screen.
 * Pure unobstructed LumaSpin centerpiece inside a quiet hairline squircle pedestal,
 * paired cleanly with the vector EvoriseMark lockup below (zero overlapping text/logos).
 */
export default function AuthSplash({ message = '' }) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % STATUS_STEPS.length);
    }, 2000);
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
        background: 'radial-gradient(ellipse 90% 60% at 50% 38%, #10192A 0%, #0A0F1A 55%, #070B13 100%)',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        padding: 24,
        boxSizing: 'border-box',
      }}
    >
      {/* Whisper-subtle atmospheric top wash (no loud neon blobs) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: 480,
          height: 320,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(56, 184, 204, 0.08) 0%, transparent 70%)',
          top: 'calc(50% - 220px)',
          left: '50%',
          transform: 'translateX(-50%)',
          filter: 'blur(42px)',
          pointerEvents: 'none',
        }}
      />

      {/* Hairline Squircle Pedestal housing the pure LumaSpin */}
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        style={{
          width: 112,
          height: 112,
          borderRadius: 30,
          background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.045) 0%, rgba(255, 255, 255, 0.015) 100%)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          zIndex: 2,
        }}
      >
        <LumaSpin size={62} stroke={3} duration={2.45} variant="dark" />
      </motion.div>

      {/* Crisp Vector Brand Lockup + Calm Status Subtitle */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          marginTop: 28,
          zIndex: 2,
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
          <EvoriseMark size={24} theme="dark" />
          <div
            style={{
              fontSize: 18.5,
              fontWeight: 700,
              letterSpacing: '-0.025em',
              color: '#F8FAFC',
              lineHeight: 1,
            }}
          >
            Evorise{' '}
            <span style={{ color: 'rgba(148, 163, 184, 0.82)', fontWeight: 500 }}>
              Workspace
            </span>
          </div>
        </div>

        <div
          style={{
            height: 22,
            marginTop: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <AnimatePresence mode="wait">
            <motion.span
              key={activeMessage}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              style={{
                fontSize: 12.5,
                fontWeight: 500,
                color: 'rgba(203, 213, 225, 0.62)',
                letterSpacing: '0.005em',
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
        transition={{ delay: 0.3, duration: 0.7 }}
        style={{
          position: 'absolute',
          bottom: 'max(28px, env(safe-area-inset-bottom))',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          fontSize: 10.5,
          fontWeight: 600,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: 'rgba(148, 163, 184, 0.42)',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: '#38B8CC',
            opacity: 0.85,
          }}
        />
        End-to-End Encrypted
      </motion.div>
    </div>
  );
}
