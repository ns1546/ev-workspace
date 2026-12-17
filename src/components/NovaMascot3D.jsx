import React, { useState, useEffect, useRef } from 'react';
import { X, ChevronRight, Sparkles } from 'lucide-react';

/**
 * NovaMascot3D — Pixar/Astro-Bot inspired 3D-shaded animated cartoon companion.
 *
 * Capabilities:
 *  - 13 dynamic work-aware moods & facial expressions:
 *    idle | waving | urgent | warning | alarm | excited | success |
 *    thinking | speaking | error | sleepy | love | cool
 *  - Active Notification Movement: When `isPeeking` triggers for an alert/deadline,
 *    Nova ignites its bottom hover thrusters, swoops into the screen from the docked edge,
 *    glides & paces gently vertically/horizontally to capture attention, waves its cartoon
 *    hand (`hat narabe`), and flips its speech bubble to stay 100% inside the viewport.
 *  - Full 2D Pointer Drag: Users can drag Nova anywhere across the screen; on release,
 *    Nova docks gracefully to the nearest screen edge (left or right) at that height.
 */
const NovaMascot3D = ({
  expression = 'idle',
  isPeeking = false,
  isOpen = false,
  peekMessage = '',
  peekBadge = '',
  unreadCount = 0,
  isMobile = false,
  onClick,
  onDismissPeek,
}) => {
  const [dockSide, setDockSide] = useState('right'); // 'right' | 'left'
  const [pos, setPos] = useState({ x: 0, y: 0 }); // drag / patrol offset
  const [patrolOffset, setPatrolOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  // Reset position cleanly if viewport changes
  useEffect(() => {
    setPos({ x: 0, y: 0 });
    setDockSide('right');
  }, [isMobile]);

  // Dynamic movement patrol when Nova enters screen with a notification/alert!
  useEffect(() => {
    if (!isPeeking || isOpen || isDragging) {
      setPatrolOffset({ x: 0, y: 0 });
      return;
    }

    // Step 1: Swoop visibly onto screen away from edge
    const inwardSign = dockSide === 'right' ? -1 : 1;
    setPatrolOffset({ x: inwardSign * (isMobile ? 22 : 34), y: -14 });

    // Step 2: Gentle dynamic patrol glides so user notices Nova moving with notifications
    let phase = 0;
    const interval = setInterval(() => {
      phase = (phase + 1) % 4;
      if (phase === 0) {
        setPatrolOffset({ x: inwardSign * (isMobile ? 26 : 38), y: -22 });
      } else if (phase === 1) {
        setPatrolOffset({ x: inwardSign * (isMobile ? 16 : 26), y: -6 });
      } else if (phase === 2) {
        setPatrolOffset({ x: inwardSign * (isMobile ? 30 : 42), y: -18 });
      } else {
        setPatrolOffset({ x: inwardSign * (isMobile ? 20 : 30), y: -10 });
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [isPeeking, isOpen, isDragging, dockSide, isMobile]);

  const moodPalette = {
    idle: { glow: '#0066CC', eye: '#38BDF8', core: '#0066CC', badgeBg: '#0066CC' },
    waving: { glow: '#0088FF', eye: '#38BDF8', core: '#0088FF', badgeBg: '#0066CC' },
    urgent: { glow: '#FF3B30', eye: '#FF5E57', core: '#FF3B30', badgeBg: '#FF3B30' },
    warning: { glow: '#FF6820', eye: '#FFB020', core: '#FF6820', badgeBg: '#FF6820' },
    alarm: { glow: '#FF6820', eye: '#FF3B30', core: '#FF6820', badgeBg: '#E04800' },
    excited: { glow: '#F59E0B', eye: '#FACC15', core: '#FF6820', badgeBg: '#D97706' },
    thinking: { glow: '#8B5CF6', eye: '#C084FC', core: '#8B5CF6', badgeBg: '#7C3AED' },
    speaking: { glow: '#06B6D4', eye: '#38BDF8', core: '#06B6D4', badgeBg: '#0066CC' },
    success: { glow: '#34C759', eye: '#4ADE80', core: '#34C759', badgeBg: '#248A3D' },
    error: { glow: '#EF4444', eye: '#F87171', core: '#EF4444', badgeBg: '#DC2626' },
    sleepy: { glow: '#64748B', eye: '#93C5FD', core: '#64748B', badgeBg: '#475569' },
    love: { glow: '#EC4899', eye: '#F472B6', core: '#EC4899', badgeBg: '#DB2777' },
    cool: { glow: '#0066CC', eye: '#60A5FA', core: '#0F172A', badgeBg: '#0F172A' },
  }[expression] || { glow: '#0066CC', eye: '#38BDF8', core: '#0066CC', badgeBg: '#0066CC' };

  const shouldWave = isPeeking || ['waving', 'urgent', 'warning', 'alarm', 'excited'].includes(expression);
  const activePeek = isPeeking && !isOpen;
  const isJetActive = activePeek || isDragging || ['alarm', 'excited', 'urgent'].includes(expression);

  const handlePointerDown = (e) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 7 || Math.abs(dy) > 7) {
      dragRef.current.moved = true;
    }
    const maxY = isMobile ? -420 : -520;
    const minY = 75;
    const nextY = Math.max(maxY, Math.min(minY, dragRef.current.origY + dy));
    setPos({ x: dragRef.current.origX + dx, y: nextY });
  };

  const handlePointerUp = (e) => {
    if (!dragRef.current.active) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) {}

    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    setIsDragging(false);

    if (!wasMoved) {
      if (onClick) onClick();
      return;
    }

    // Snap horizontally to nearest screen edge (left or right) while keeping vertical position
    const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
    const nextSide = e.clientX < vw / 2 ? 'left' : 'right';
    setDockSide(nextSide);
    setPos((prev) => ({ x: 0, y: prev.y }));
  };

  if (isOpen) return null;

  const baseBottom = isMobile ? 140 : 28;
  const totalTranslateX = isDragging ? pos.x : patrolOffset.x;
  const totalTranslateY = pos.y + (isDragging ? 0 : patrolOffset.y);
  const leanDirection = dockSide === 'right' ? 1 : -1;

  return (
    <>
      <style>{`
        @keyframes nova3d-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
        }
        @keyframes nova3d-peek-lean {
          0% { transform: translateX(28px) rotate(6deg) scale(0.92); }
          60% { transform: translateX(-6px) rotate(-12deg) scale(1.05); }
          100% { transform: translateX(0px) rotate(-8deg) scale(1); }
        }
        @keyframes nova3d-peek-lean-left {
          0% { transform: translateX(-28px) rotate(-6deg) scale(0.92); }
          60% { transform: translateX(6px) rotate(12deg) scale(1.05); }
          100% { transform: translateX(0px) rotate(8deg) scale(1); }
        }
        @keyframes nova3d-tucked-breathe {
          0%, 100% { transform: translateX(20px) rotate(-13deg); }
          50% { transform: translateX(15px) rotate(-16deg); }
        }
        @keyframes nova3d-tucked-breathe-left {
          0%, 100% { transform: translateX(-20px) rotate(13deg); }
          50% { transform: translateX(-15px) rotate(16deg); }
        }
        @keyframes nova3d-wave-arm {
          0%, 100% { transform: rotate(-16deg); }
          25% { transform: rotate(-64deg); }
          50% { transform: rotate(-12deg); }
          75% { transform: rotate(-66deg); }
        }
        @keyframes nova3d-celebrate-left {
          0%, 100% { transform: rotate(-45deg); }
          50% { transform: rotate(-76deg); }
        }
        @keyframes nova3d-celebrate-right {
          0%, 100% { transform: rotate(45deg); }
          50% { transform: rotate(76deg); }
        }
        @keyframes nova3d-think-arm {
          0%, 100% { transform: rotate(-38deg) translateY(-2px); }
          50% { transform: rotate(-45deg) translateY(-4px); }
        }
        @keyframes nova3d-alarm-shake {
          0%, 100% { transform: rotate(-4deg); }
          25% { transform: rotate(5deg); }
          50% { transform: rotate(-5deg); }
          75% { transform: rotate(4deg); }
        }
        @keyframes nova3d-jet-flicker {
          0%, 100% { transform: scaleY(0.85); opacity: 0.75; }
          50% { transform: scaleY(1.3); opacity: 1; }
        }
        @keyframes nova3d-blink {
          0%, 92%, 100% { transform: scaleY(1); }
          95% { transform: scaleY(0.12); }
        }
        @keyframes nova3d-scan-eyes {
          0%, 100% { transform: translateX(0px); }
          30% { transform: translateX(-3px); }
          70% { transform: translateX(3px); }
        }
        @keyframes nova3d-talk-mouth {
          0%, 100% { transform: scaleY(0.5); }
          50% { transform: scaleY(1.25); }
        }
        @keyframes nova3d-urgent-pulse {
          0%, 100% { filter: drop-shadow(0 6px 14px rgba(255, 59, 48, 0.35)); }
          50% { filter: drop-shadow(0 8px 24px rgba(255, 59, 48, 0.78)); }
        }
        @keyframes nova3d-antenna-pulse {
          0%, 100% { opacity: 0.85; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.3); }
        }
        @keyframes nova3d-zzz-float {
          0% { opacity: 0; transform: translateY(4px) scale(0.75); }
          50% { opacity: 1; transform: translateY(-4px) scale(1); }
          100% { opacity: 0; transform: translateY(-10px) scale(1.05); }
        }
        @keyframes nova3d-bubble-in {
          0% { opacity: 0; transform: scale(0.88); }
          100% { opacity: 1; transform: scale(1); }
        }

        .nova3d-dock {
          position: fixed;
          z-index: 9990;
          display: flex;
          align-items: center;
          pointer-events: none;
          user-select: none;
          -webkit-user-select: none;
        }
        .nova3d-character-btn {
          pointer-events: auto;
          cursor: grab;
          position: relative;
          width: 78px;
          height: 92px;
          display: flex;
          align-items: center;
          justify-content: center;
          touch-action: none;
          transition: transform 0.38s cubic-bezier(0.34, 1.56, 0.64, 1);
          filter: drop-shadow(0 8px 18px rgba(15, 23, 42, 0.22));
        }
        .nova3d-character-btn:active {
          cursor: grabbing;
        }
        .nova3d-character-btn.is-tucked-right {
          animation: nova3d-tucked-breathe 3.8s ease-in-out infinite;
        }
        .nova3d-character-btn.is-tucked-left {
          animation: nova3d-tucked-breathe-left 3.8s ease-in-out infinite;
        }
        .nova3d-character-btn.is-peeking-right {
          animation: nova3d-peek-lean 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
        .nova3d-character-btn.is-peeking-left {
          animation: nova3d-peek-lean-left 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
        .nova3d-character-btn.is-urgent {
          animation: nova3d-peek-lean 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards,
                     nova3d-urgent-pulse 1.3s ease-in-out infinite;
        }
        .nova3d-character-btn.is-alarm {
          animation: nova3d-alarm-shake 0.38s ease-in-out infinite,
                     nova3d-urgent-pulse 1.2s ease-in-out infinite;
        }
        .nova3d-float-inner {
          width: 100%;
          height: 100%;
          animation: nova3d-float 2.6s ease-in-out infinite;
        }
        .nova3d-arm-left {
          transform-origin: 22px 54px;
          transition: transform 0.25s ease;
        }
        .nova3d-arm-left.waving {
          animation: nova3d-wave-arm 0.68s ease-in-out infinite;
        }
        .nova3d-arm-left.celebrating {
          animation: nova3d-celebrate-left 0.52s ease-in-out infinite;
        }
        .nova3d-arm-left.thinking {
          animation: nova3d-think-arm 1.35s ease-in-out infinite;
        }
        .nova3d-arm-right {
          transform-origin: 58px 54px;
        }
        .nova3d-arm-right.celebrating {
          animation: nova3d-celebrate-right 0.52s ease-in-out infinite;
        }
        .nova3d-eyes-blink {
          transform-origin: 40px 35px;
          animation: nova3d-blink 4.2s infinite;
        }
        .nova3d-eyes-scan {
          animation: nova3d-scan-eyes 1.15s ease-in-out infinite;
        }
        .nova3d-mouth-talk {
          transform-origin: 40px 42px;
          animation: nova3d-talk-mouth 0.3s ease-in-out infinite;
        }
        .nova3d-antenna-orb {
          transform-origin: 40px 8px;
          animation: nova3d-antenna-pulse 1.5s ease-in-out infinite;
        }
        .nova3d-jet-flame {
          transform-origin: 40px 79px;
          animation: nova3d-jet-flicker 0.24s ease-in-out infinite;
        }
        .nova3d-zzz {
          animation: nova3d-zzz-float 2.2s ease-in-out infinite;
        }
        .nova3d-speech-bubble {
          pointer-events: auto;
          max-width: 222px;
          background: rgba(255, 255, 255, 0.98);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          padding: 10px 12px;
          box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.08);
          animation: nova3d-bubble-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
          position: relative;
        }
      `}</style>

      <div
        className="nova3d-dock"
        style={{
          bottom: `${baseBottom}px`,
          right: dockSide === 'right' ? 0 : 'auto',
          left: dockSide === 'left' ? 0 : 'auto',
          flexDirection: dockSide === 'right' ? 'row' : 'row-reverse',
          transform: `translate3d(${totalTranslateX}px, ${totalTranslateY}px, 0)`,
          transition: isDragging
            ? 'none'
            : 'transform 1.15s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Interactive Notification Speech Bubble */}
        {activePeek && peekMessage && (
          <div
            className="nova3d-speech-bubble"
            onClick={() => onClick && onClick()}
            style={{
              cursor: 'pointer',
              borderRadius: dockSide === 'right' ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
              marginRight: dockSide === 'right' ? 4 : 0,
              marginLeft: dockSide === 'left' ? 4 : 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: moodPalette.badgeBg,
                  background: `${moodPalette.badgeBg}16`,
                  padding: '2px 8px',
                  borderRadius: 999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Sparkles size={10} />
                {peekBadge || 'Nova AI'}
              </span>
              <button
                type="button"
                aria-label="Tuck Nova"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onDismissPeek) onDismissPeek();
                }}
                style={{
                  width: 22,
                  height: 22,
                  minHeight: 22,
                  minWidth: 22,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(15,23,42,0.07)',
                  color: '#64748B',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                  cursor: 'pointer',
                }}
              >
                <X size={12} />
              </button>
            </div>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 700,
                color: '#0F172A',
                lineHeight: 1.38,
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {peekMessage}
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#0066CC', marginTop: 5, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                Tap Nova to act <ChevronRight size={12} />
              </span>
              <span style={{ fontSize: 9.5, color: '#94A3B8', fontWeight: 600 }}>Drag anywhere</span>
            </div>
          </div>
        )}

        {/* 3D Animated Cartoon Body */}
        <div
          role="button"
          aria-label="Open Nova AI Assistant"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`nova3d-character-btn ${
            isDragging
              ? ''
              : expression === 'alarm'
                ? 'is-alarm'
                : activePeek
                  ? expression === 'urgent'
                    ? 'is-urgent'
                    : dockSide === 'right'
                      ? 'is-peeking-right'
                      : 'is-peeking-left'
                  : dockSide === 'right'
                    ? 'is-tucked-right'
                    : 'is-tucked-left'
          }`}
        >
          {/* Unread Notification Counter Pill */}
          {unreadCount > 0 && !activePeek && (
            <span
              style={{
                position: 'absolute',
                top: 4,
                left: dockSide === 'right' ? 6 : 'auto',
                right: dockSide === 'left' ? 6 : 'auto',
                minWidth: 19,
                height: 19,
                padding: '0 5px',
                borderRadius: 999,
                background: '#FF3B30',
                color: '#FFFFFF',
                fontSize: 10.5,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 2px 6px rgba(255,59,48,0.45)',
                border: '2px solid #FFFFFF',
                zIndex: 4,
              }}
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}

          <div className="nova3d-float-inner">
            <svg viewBox="0 0 80 96" width="78" height="92" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                {/* 3D Porcelain Glossy Shell Shader */}
                <radialGradient id="novaShell3D" cx="32%" cy="24%" r="72%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="52%" stopColor="#EBF3FF" />
                  <stop offset="84%" stopColor="#BFD7F8" />
                  <stop offset="100%" stopColor="#8FB4E8" />
                </radialGradient>

                {/* 3D Accent Blue Trim Shader */}
                <linearGradient id="novaBlue3D" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="50%" stopColor="#0066CC" />
                  <stop offset="100%" stopColor="#003D82" />
                </linearGradient>

                {/* 3D Curved Dark Glass Visor */}
                <radialGradient id="novaVisor3D" cx="38%" cy="28%" r="75%">
                  <stop offset="0%" stopColor="#1E3A5F" />
                  <stop offset="55%" stopColor="#0B172A" />
                  <stop offset="100%" stopColor="#050B14" />
                </radialGradient>

                {/* Dynamic Mood Orb Shader */}
                <radialGradient id="novaOrbGlow" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="40%" stopColor={moodPalette.glow} />
                  <stop offset="100%" stopColor={moodPalette.badgeBg} />
                </radialGradient>

                {/* Hover Thruster Jet Shader */}
                <linearGradient id="novaJetFlame" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="40%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="rgba(0,102,204,0)" />
                </linearGradient>
              </defs>

              {/* Soft Ground Hover Shadow */}
              <ellipse cx="40" cy="91" rx="16" ry="3.2" fill="rgba(15, 23, 42, 0.16)" />

              {/* Active Thruster Jet Flame when moving / peeking / alarm */}
              {isJetActive && (
                <g className="nova3d-jet-flame">
                  <path d="M33 78 Q40 93 47 78 Z" fill="url(#novaJetFlame)" />
                  <path d="M36 78 Q40 87 44 78 Z" fill="#FFFFFF" opacity="0.85" />
                </g>
              )}

              {/* Alarm / Notification Halo Rings */}
              {expression === 'alarm' && (
                <g opacity="0.9">
                  <path d="M10 18 Q5 24 8 31" stroke="#FF6820" strokeWidth="2.3" strokeLinecap="round" />
                  <path d="M70 18 Q75 24 72 31" stroke="#FF6820" strokeWidth="2.3" strokeLinecap="round" />
                </g>
              )}

              {/* ── LEFT WAVING CARTOON ARM & HAND ── */}
              <g
                className={`nova3d-arm-left ${
                  shouldWave
                    ? 'waving'
                    : expression === 'success' || expression === 'love'
                      ? 'celebrating'
                      : expression === 'thinking'
                        ? 'thinking'
                        : ''
                }`}
              >
                <path
                  d="M23 55 C14 51, 10 43, 11 35"
                  stroke="url(#novaShell3D)"
                  strokeWidth="7.5"
                  strokeLinecap="round"
                />
                <circle cx="11" cy="33" r="6" fill="url(#novaBlue3D)" />
                <circle cx="15" cy="31" r="2.6" fill="url(#novaBlue3D)" />
                <circle cx="9.5" cy="31" r="1.8" fill="rgba(255,255,255,0.55)" />
              </g>

              {/* ── RIGHT CARTOON ARM & HAND ── */}
              <g
                className={`nova3d-arm-right ${
                  expression === 'success' || expression === 'excited' || expression === 'love'
                    ? 'celebrating'
                    : ''
                }`}
              >
                <path
                  d="M57 55 C64 58, 67 64, 65 70"
                  stroke="url(#novaShell3D)"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
                <circle cx="65" cy="71" r="5.2" fill="url(#novaBlue3D)" />
                <circle cx="63.5" cy="69.5" r="1.5" fill="rgba(255,255,255,0.5)" />
              </g>

              {/* ── 3D HOVERING TORSO / BODY ── */}
              <path
                d="M25 52 C25 47, 55 47, 55 52 L52 74 C51 80, 29 80, 28 74 Z"
                fill="url(#novaShell3D)"
                stroke="rgba(255,255,255,0.85)"
                strokeWidth="1"
              />
              <ellipse cx="40" cy="51" rx="14" ry="3.2" fill="url(#novaBlue3D)" />
              <circle cx="40" cy="63" r="5.5" fill="rgba(0,102,204,0.14)" />
              <circle cx="40" cy="63" r="3.6" fill="url(#novaOrbGlow)" />
              <ellipse cx="34" cy="62" rx="2.5" ry="6" transform="rotate(-12 34 62)" fill="rgba(255,255,255,0.65)" />

              {/* ── 3D HEAD + ANTENNA + EXPRESSIVE VISOR ── */}
              <g>
                <path d="M40 16 L40 9" stroke="#94A3B8" strokeWidth="2.6" strokeLinecap="round" />
                <circle className="nova3d-antenna-orb" cx="40" cy="7.5" r="4.5" fill="url(#novaOrbGlow)" />

                <rect x="12" y="27" width="6.5" height="15" rx="3.2" fill="url(#novaBlue3D)" />
                <rect x="61.5" y="27" width="6.5" height="15" rx="3.2" fill="url(#novaBlue3D)" />

                <rect
                  x="16"
                  y="15"
                  width="48"
                  height="35"
                  rx="17.5"
                  fill="url(#novaShell3D)"
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
                <path
                  d="M25 19.5 C32 17, 48 17, 55 19.5"
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                <rect x="21" y="21.5" width="38" height="23.5" rx="11.5" fill="url(#novaVisor3D)" />
                <path
                  d="M25 25 C29 23.5, 34 23.5, 37 24.5"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* ── 13 DYNAMIC CARTOON FACIAL MOODS ── */}
                {expression === 'success' ? (
                  <g>
                    <path d="M27.5 33 Q31.5 28 35.5 33" stroke={moodPalette.eye} strokeWidth="2.8" strokeLinecap="round" fill="none" />
                    <path d="M44.5 33 Q48.5 28 52.5 33" stroke={moodPalette.eye} strokeWidth="2.8" strokeLinecap="round" fill="none" />
                    <ellipse cx="26.5" cy="37.5" rx="2.8" ry="1.6" fill="#FF7EB3" opacity="0.7" />
                    <ellipse cx="53.5" cy="37.5" rx="2.8" ry="1.6" fill="#FF7EB3" opacity="0.7" />
                    <path d="M35.5 38.5 Q40 43.5 44.5 38.5" stroke={moodPalette.eye} strokeWidth="2.2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'excited' ? (
                  /* Star-Struck Huge Sparkle Eyes + Open Thrilled Grin */
                  <g>
                    <text x="31.5" y="36.5" textAnchor="middle" fill="#FACC15" fontSize="11" fontWeight="900">★</text>
                    <text x="48.5" y="36.5" textAnchor="middle" fill="#FACC15" fontSize="11" fontWeight="900">★</text>
                    <path d="M34.5 39 Q40 44.5 45.5 39 Z" fill="#FACC15" />
                  </g>
                ) : expression === 'love' ? (
                  /* Glowing Heart Eyes + Rosy Cheeks + Floating Mini Heart */
                  <g>
                    <text x="31.5" y="36" textAnchor="middle" fill="#F472B6" fontSize="10" fontWeight="900">♥</text>
                    <text x="48.5" y="36" textAnchor="middle" fill="#F472B6" fontSize="10" fontWeight="900">♥</text>
                    <ellipse cx="26.5" cy="38.5" rx="2.5" ry="1.4" fill="#F472B6" opacity="0.65" />
                    <ellipse cx="53.5" cy="38.5" rx="2.5" ry="1.4" fill="#F472B6" opacity="0.65" />
                    <path d="M36.5 39.5 Q40 43 43.5 39.5" stroke="#F472B6" strokeWidth="2" strokeLinecap="round" fill="none" />
                    <text x="64" y="16" textAnchor="middle" fill="#EC4899" fontSize="11">♥</text>
                  </g>
                ) : expression === 'cool' ? (
                  /* Deal-With-It Visor Sunglasses + Confident Smirk */
                  <g>
                    <rect x="24" y="28" width="13" height="8.5" rx="3" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.6" />
                    <rect x="43" y="28" width="13" height="8.5" rx="3" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.6" />
                    <line x1="37" y1="31.5" x2="43" y2="31.5" stroke="#60A5FA" strokeWidth="1.6" />
                    <path d="M37 40.5 Q41 42.5 45 39" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'sleepy' ? (
                  /* Half-Lidded Calm Sleepy Eyes + Floating Zzz */
                  <g>
                    <path d="M27 33.5 Q31.5 36.5 36 33.5" stroke={moodPalette.eye} strokeWidth="2.4" strokeLinecap="round" fill="none" />
                    <path d="M44 33.5 Q48.5 36.5 53 33.5" stroke={moodPalette.eye} strokeWidth="2.4" strokeLinecap="round" fill="none" />
                    <circle cx="40" cy="40.5" r="1.8" fill={moodPalette.eye} />
                    <text className="nova3d-zzz" x="63" y="16" fill="#64748B" fontSize="10" fontWeight="900">Zzz</text>
                  </g>
                ) : expression === 'error' ? (
                  /* Dizzy X _ X Eyes + Wavy Concerned Mouth */
                  <g>
                    <path d="M28 30 L34 36 M34 30 L28 36" stroke="#F87171" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M46 30 L52 36 M52 30 L46 36" stroke="#F87171" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M35 41 Q37.5 39 40 41 Q42.5 43 45 41" stroke="#F87171" strokeWidth="2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'urgent' || expression === 'alarm' ? (
                  <g>
                    <path d="M27 27.5 L35 30" stroke="#FF5E57" strokeWidth="2.3" strokeLinecap="round" />
                    <path d="M53 27.5 L45 30" stroke="#FF5E57" strokeWidth="2.3" strokeLinecap="round" />
                    <circle cx="31.5" cy="34" r="4.3" fill={moodPalette.eye} />
                    <circle cx="48.5" cy="34" r="4.3" fill={moodPalette.eye} />
                    <circle cx="30.2" cy="32.6" r="1.5" fill="#FFFFFF" />
                    <circle cx="47.2" cy="32.6" r="1.5" fill="#FFFFFF" />
                    <ellipse cx="40" cy="40.5" rx="3.2" ry="2.4" fill="#FF5E57" />
                    <circle cx={66 * leanDirection > 0 ? 66 : 14} cy="14" r="7.5" fill={expression === 'alarm' ? '#FF6820' : '#FF3B30'} stroke="#FFFFFF" strokeWidth="1.5" />
                    <text x={66 * leanDirection > 0 ? 66 : 14} y="18" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="900">
                      {expression === 'alarm' ? '⏰' : '!'}
                    </text>
                  </g>
                ) : expression === 'warning' ? (
                  <g>
                    <path d="M27 28.5 L35 30" stroke="#FFB020" strokeWidth="2" strokeLinecap="round" />
                    <path d="M53 28.5 L45 30" stroke="#FFB020" strokeWidth="2" strokeLinecap="round" />
                    <ellipse cx="31.5" cy="34" rx="3.8" ry="4" fill={moodPalette.eye} />
                    <ellipse cx="48.5" cy="34" rx="3.8" ry="4" fill={moodPalette.eye} />
                    <circle cx="30.5" cy="32.5" r="1.3" fill="#FFFFFF" />
                    <circle cx="47.5" cy="32.5" r="1.3" fill="#FFFFFF" />
                    <path d="M36.5 40.5 Q40 38.5 43.5 40.5" stroke="#FFB020" strokeWidth="2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'thinking' ? (
                  <g className="nova3d-eyes-scan">
                    <ellipse cx="31.5" cy="33.5" rx="3.6" ry="3.8" fill={moodPalette.eye} />
                    <ellipse cx="48.5" cy="33.5" rx="3.6" ry="3.8" fill={moodPalette.eye} />
                    <circle cx="32.5" cy="32" r="1.4" fill="#FFFFFF" />
                    <circle cx="49.5" cy="32" r="1.4" fill="#FFFFFF" />
                    <path d="M36.5 40 Q38.5 38.8 40 40 Q41.5 41.2 43.5 40" stroke={moodPalette.eye} strokeWidth="2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'waving' ? (
                  <g>
                    <path d="M27.5 34 Q31.5 29.5 35.5 34" stroke={moodPalette.eye} strokeWidth="2.6" strokeLinecap="round" fill="none" />
                    <ellipse cx="48.5" cy="33.5" rx="4" ry="4.4" fill={moodPalette.eye} />
                    <circle cx="47.2" cy="31.8" r="1.6" fill="#FFFFFF" />
                    <ellipse cx="27" cy="38" rx="2.4" ry="1.3" fill="#FF7EB3" opacity="0.55" />
                    <ellipse cx="53" cy="38" rx="2.4" ry="1.3" fill="#FF7EB3" opacity="0.55" />
                    <path d="M36 39 Q40 43 44 39" stroke={moodPalette.eye} strokeWidth="2.2" strokeLinecap="round" fill="none" />
                  </g>
                ) : expression === 'speaking' ? (
                  <g>
                    <g className="nova3d-eyes-blink">
                      <ellipse cx="31.5" cy="33" rx="3.8" ry="4.3" fill={moodPalette.eye} />
                      <ellipse cx="48.5" cy="33" rx="3.8" ry="4.3" fill={moodPalette.eye} />
                      <circle cx="30.2" cy="31.4" r="1.5" fill="#FFFFFF" />
                      <circle cx="47.2" cy="31.4" r="1.5" fill="#FFFFFF" />
                    </g>
                    <ellipse className="nova3d-mouth-talk" cx="40" cy="40.5" rx="3.6" ry="2.3" fill={moodPalette.eye} />
                  </g>
                ) : (
                  <g className="nova3d-eyes-blink">
                    <ellipse cx="31.5" cy="33.5" rx="3.8" ry="4.3" fill={moodPalette.eye} />
                    <ellipse cx="48.5" cy="33.5" rx="3.8" ry="4.3" fill={moodPalette.eye} />
                    <circle cx="30.2" cy="31.8" r="1.5" fill="#FFFFFF" />
                    <circle cx="47.2" cy="31.8" r="1.5" fill="#FFFFFF" />
                    <path d="M36.5 39.5 Q40 42.2 43.5 39.5" stroke={moodPalette.eye} strokeWidth="2" strokeLinecap="round" fill="none" />
                  </g>
                )}
              </g>
            </svg>
          </div>
        </div>
      </div>
    </>
  );
};

export default NovaMascot3D;
