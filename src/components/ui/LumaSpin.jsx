import React, { useId } from 'react';

/**
 * LumaSpin — Elevated Enterprise Edition of the interlocking dual-capsule Luma morph loader.
 *
 * Design principles:
 *  - Pure negative space center (never stuff an image inside the moving path)
 *  - Exact 65:35 geometry ratio (travel = 53.85% of size) so corners form true circles
 *    and edges form true stadium capsules at every keyframe
 *  - Crisp razor-clean dual strokes harmonious with the Evorise palette (Pearl + Teal)
 *  - Zero muddy blur/backdrop-filter distortion; gentle ambient bloom only on hero sizes
 *  - Unique scoped keyframes per instance (zero `<style jsx>` warnings, 100% Vite/React clean)
 *  - Respects `prefers-reduced-motion`
 */
export default function LumaSpin({
  size = 64,
  stroke = 3,
  duration = 2.45,
  variant = 'dark', // 'dark' | 'light' | 'accent'
  paused = false,
  className = '',
  style = {},
}) {
  const uid = useId().replace(/:/g, '');
  // Exact geometric ratio from 65px container / 35px inset => 30px crisp pill thickness
  const travel = Number((size * (35 / 65)).toFixed(2));
  const delay = -(duration / 2);

  const palette =
    variant === 'light'
      ? {
          ringA: '#0F172A',
          ringB: '#2D8FA2',
          haloA: 'rgba(15, 23, 42, 0.08)',
          haloB: 'rgba(45, 143, 162, 0.14)',
        }
      : variant === 'accent'
      ? {
          ringA: 'rgba(255, 255, 255, 0.96)',
          ringB: 'rgba(186, 230, 253, 0.86)',
          haloA: 'rgba(255, 255, 255, 0.12)',
          haloB: 'rgba(125, 211, 252, 0.14)',
        }
      : {
          // 'dark' — calm pearl ivory & refined Evorise teal on deep obsidian
          ringA: 'rgba(241, 245, 249, 0.94)',
          ringB: 'rgba(56, 184, 204, 0.92)',
          haloA: 'rgba(241, 245, 249, 0.14)',
          haloB: 'rgba(56, 184, 204, 0.2)',
        };

  const haloBlur = Math.max(4, Math.round(size * 0.16));

  return (
    <div
      className={`evo-luma-root ${className}`}
      role="status"
      aria-label="Verifying"
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
        display: 'inline-block',
        '--luma-t': `${travel}px`,
        '--luma-d': `${duration}s`,
        '--luma-delay': `${delay}s`,
        ...style,
      }}
    >
      <style>{`
        @keyframes evoLuma-${uid} {
          0%     { inset: 0 var(--luma-t) var(--luma-t) 0; }
          12.5%  { inset: 0 var(--luma-t) 0 0; }
          25%    { inset: var(--luma-t) var(--luma-t) 0 0; }
          37.5%  { inset: var(--luma-t) 0 0 0; }
          50%    { inset: var(--luma-t) 0 0 var(--luma-t); }
          62.5%  { inset: 0 0 0 var(--luma-t); }
          75%    { inset: 0 0 var(--luma-t) var(--luma-t); }
          87.5%  { inset: 0 0 var(--luma-t) 0; }
          100%   { inset: 0 var(--luma-t) var(--luma-t) 0; }
        }
        .evo-luma-capsule-${uid} {
          position: absolute;
          border-radius: 9999px;
          animation: evoLuma-${uid} var(--luma-d) cubic-bezier(0.76, 0, 0.24, 1) infinite;
          will-change: inset;
          pointer-events: none;
          box-sizing: border-box;
        }
        .evo-luma-capsule-${uid}.paused {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .evo-luma-capsule-${uid} {
            animation-duration: 5s !important;
          }
        }
      `}</style>

      {/* Primary Pearl Capsule */}
      <span
        className={`evo-luma-capsule-${uid} ${paused ? 'paused' : ''}`}
        style={{
          boxShadow: `inset 0 0 0 ${stroke}px ${palette.ringA}${size >= 48 ? `, 0 0 ${haloBlur}px ${palette.haloA}` : ''}`,
        }}
      />

      {/* Counter-phase Evorise Teal Capsule */}
      <span
        className={`evo-luma-capsule-${uid} ${paused ? 'paused' : ''}`}
        style={{
          animationDelay: 'var(--luma-delay)',
          boxShadow: `inset 0 0 0 ${stroke}px ${palette.ringB}${size >= 48 ? `, 0 0 ${haloBlur}px ${palette.haloB}` : ''}`,
        }}
      />
    </div>
  );
}
