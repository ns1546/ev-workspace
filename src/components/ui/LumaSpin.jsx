import React, { useId } from 'react';

/**
 * LumaSpin — Elevated Enterprise Edition of the interlocking Luma morph loader.
 *
 * Enhancements over the raw snippet:
 *  - Pure React + Vite compatible (no `<style jsx>` warnings, unique keyframe scoping via size vars)
 *  - Scales cleanly to any `size` (20px inline buttons up to 112px splash hero)
 *  - Dual luminous capsules with distinct pearl-white & mist-blue tones + soft bloom depth
 *  - Butter-smooth symmetric easing (`cubic-bezier(0.65, 0, 0.35, 1)`) with zero corner stutter
 *  - Optional `center` slot (e.g. brand logo or lock icon) floating softly inside the orbit
 *  - Respects `prefers-reduced-motion`
 */
export default function LumaSpin({
  size = 68,
  stroke = 2.6,
  duration = 2.4,
  variant = 'dark', // 'dark' | 'light' | 'accent'
  center = null,
  paused = false,
  speedMultiplier = 1,
  className = '',
  style = {},
}) {
  const uid = useId().replace(/:/g, '');
  const travel = Math.round(size * 0.54);
  const radius = Math.round(size * 0.78);
  const effectiveDuration = Math.max(0.9, duration / speedMultiplier);
  const delay = -(effectiveDuration / 2);

  const palette =
    variant === 'light'
      ? {
          ringA: 'rgba(15, 23, 42, 0.88)',
          ringB: 'rgba(0, 102, 204, 0.78)',
          glowA: 'rgba(15, 23, 42, 0.14)',
          glowB: 'rgba(0, 102, 204, 0.18)',
          fillA: 'rgba(15, 23, 42, 0.03)',
          fillB: 'rgba(0, 102, 204, 0.04)',
          bloom: 'radial-gradient(circle, rgba(0, 102, 204, 0.14) 0%, transparent 70%)',
        }
      : variant === 'accent'
      ? {
          ringA: 'rgba(255, 255, 255, 0.96)',
          ringB: 'rgba(186, 230, 253, 0.82)',
          glowA: 'rgba(255, 255, 255, 0.24)',
          glowB: 'rgba(125, 211, 252, 0.22)',
          fillA: 'rgba(255, 255, 255, 0.06)',
          fillB: 'rgba(186, 230, 253, 0.05)',
          bloom: 'radial-gradient(circle, rgba(186, 230, 253, 0.22) 0%, transparent 70%)',
        }
      : {
          // 'dark' — velvety obsidian pearl & serene mist-blue (soothing, enterprise)
          ringA: 'rgba(241, 245, 249, 0.92)',
          ringB: 'rgba(147, 197, 253, 0.72)',
          glowA: 'rgba(241, 245, 249, 0.22)',
          glowB: 'rgba(96, 165, 250, 0.24)',
          fillA: 'rgba(241, 245, 249, 0.04)',
          fillB: 'rgba(147, 197, 253, 0.045)',
          bloom: 'radial-gradient(circle, rgba(147, 197, 253, 0.2) 0%, transparent 72%)',
        };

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
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        '--luma-t': `${travel}px`,
        '--luma-r': `${radius}px`,
        '--luma-d': `${effectiveDuration}s`,
        '--luma-delay': `${delay}s`,
        ...style,
      }}
    >
      <style>{`
        @keyframes evoLumaOrbit-${uid} {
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
        @keyframes evoLumaBloom {
          0%, 100% { transform: scale(0.92); opacity: 0.65; }
          50%      { transform: scale(1.12); opacity: 1; }
        }
        .evo-luma-ring-${uid} {
          position: absolute;
          border-radius: var(--luma-r);
          animation: evoLumaOrbit-${uid} var(--luma-d) cubic-bezier(0.65, 0, 0.35, 1) infinite;
          will-change: inset;
          pointer-events: none;
        }
        .evo-luma-ring-${uid}.paused {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .evo-luma-ring-${uid} {
            animation-duration: 5s !important;
          }
        }
      `}</style>

      {/* Subtle ambient bloom behind the interlocking capsules */}
      {size >= 40 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: -Math.round(size * 0.22),
            borderRadius: '50%',
            background: palette.bloom,
            filter: `blur(${Math.round(size * 0.16)}px)`,
            animation: paused ? 'none' : 'evoLumaBloom 3.6s ease-in-out infinite',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Capsule A — Pearl Ivory primary contour */}
      <span
        className={`evo-luma-ring-${uid} ${paused ? 'paused' : ''}`}
        style={{
          background: palette.fillA,
          boxShadow: `inset 0 0 0 ${stroke}px ${palette.ringA}, 0 0 ${Math.max(4, Math.round(size * 0.14))}px ${palette.glowA}`,
          backdropFilter: size >= 48 ? 'blur(2px)' : undefined,
        }}
      />

      {/* Capsule B — Mist Blue counter-phase contour */}
      <span
        className={`evo-luma-ring-${uid} ${paused ? 'paused' : ''}`}
        style={{
          animationDelay: 'var(--luma-delay)',
          background: palette.fillB,
          boxShadow: `inset 0 0 0 ${stroke}px ${palette.ringB}, 0 0 ${Math.max(4, Math.round(size * 0.16))}px ${palette.glowB}`,
          backdropFilter: size >= 48 ? 'blur(2px)' : undefined,
        }}
      />

      {/* Optional centered brand mark or icon */}
      {center && (
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          {center}
        </div>
      )}
    </div>
  );
}
