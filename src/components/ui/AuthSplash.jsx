import React from 'react';
import { motion } from 'motion/react';
import { ShieldCheck } from 'lucide-react';

/**
 * AuthSplash — Branded animated session verification screen shown during initial auth boot.
 */
export default function AuthSplash({ message = 'Verifying secure session...' }) {
  return (
    <div
      style={{
        minHeight: '100dvh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        background: 'radial-gradient(circle at 30% 20%, #10244a 0%, #0a1226 52%, #060b18 100%)',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
        padding: 24,
        boxSizing: 'border-box',
      }}
    >
      {/* Ambient floating aura */}
      <motion.div
        animate={{ scale: [1, 1.18, 1], opacity: [0.35, 0.55, 0.35] }}
        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          width: 340,
          height: 340,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(0, 102, 204, 0.38) 0%, transparent 70%)',
          filter: 'blur(30px)',
          pointerEvents: 'none',
        }}
      />

      {/* Concentric breathing security rings + Logo */}
      <div style={{ position: 'relative', width: 108, height: 108, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <motion.div
          animate={{ scale: [0.92, 1.24, 0.92], opacity: [0.55, 0.08, 0.55] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            position: 'absolute',
            inset: -12,
            borderRadius: '34px',
            border: '1.5px solid rgba(56, 189, 248, 0.45)',
          }}
        />
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
          style={{
            position: 'absolute',
            inset: -4,
            borderRadius: '28px',
            border: '1.5px dashed rgba(96, 165, 250, 0.32)',
          }}
        />
        <motion.div
          initial={{ scale: 0.72, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 360, damping: 24 }}
          style={{
            width: 82,
            height: 82,
            borderRadius: 24,
            background: 'rgba(255, 255, 255, 0.07)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            backdropFilter: 'blur(16px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 18px 42px rgba(0, 0, 0, 0.42)',
            padding: 12,
          }}
        >
          <img src="/ev_logo.png" alt="Evorise" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        </motion.div>
      </div>

      {/* Brand Wordmark */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        style={{ textAlign: 'center', marginTop: 22 }}
      >
        <div
          style={{
            fontSize: 21,
            fontWeight: 800,
            letterSpacing: '-0.03em',
            color: '#FFFFFF',
          }}
        >
          EVORISE <span style={{ color: '#38BDF8', fontWeight: 700 }}>OS</span>
        </div>
        <div
          style={{
            marginTop: 8,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 12px',
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.06)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            color: 'rgba(226, 232, 240, 0.78)',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          <ShieldCheck size={13} color="#34D399" />
          {message}
        </div>
      </motion.div>

      {/* Smooth Indeterminate Shimmer Rail */}
      <div
        style={{
          width: 168,
          height: 4,
          borderRadius: 999,
          background: 'rgba(255, 255, 255, 0.09)',
          overflow: 'hidden',
          marginTop: 22,
          position: 'relative',
        }}
      >
        <motion.div
          animate={{ x: ['-100%', '220%'] }}
          transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            width: '48%',
            height: '100%',
            borderRadius: 999,
            background: 'linear-gradient(90deg, transparent, #38BDF8, #0066CC, transparent)',
          }}
        />
      </div>
    </div>
  );
}
