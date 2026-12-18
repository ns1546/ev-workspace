import React, { useRef, useState } from 'react';
import { Check, Clock } from 'lucide-react';

/**
 * SwipeableRow — Native mobile swipe-right to complete, swipe-left for secondary action.
 * Scroll-safe: locks horizontally only when horizontal movement clearly exceeds vertical movement.
 */
export default function SwipeableRow({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Done',
  rightColor = '#059669',
  rightIcon = null,
  leftLabel = 'Action',
  leftColor = '#7C3AED',
  leftIcon = null,
  disabled = false,
  borderRadius = '16px',
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const stateRef = useRef({
    active: false,
    lockedAxis: null, // 'x' | 'y'
    startX: 0,
    startY: 0,
    vibrated: false,
  });

  if (disabled || (!onSwipeRight && !onSwipeLeft)) {
    return children;
  }

  const THRESHOLD = 78;
  const MAX_DRAG = 112;

  const handleTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    stateRef.current = {
      active: true,
      lockedAxis: null,
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      vibrated: false,
    };
  };

  const handleTouchMove = (e) => {
    const s = stateRef.current;
    if (!s.active || !e.touches || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - s.startX;
    const dy = e.touches[0].clientY - s.startY;

    if (!s.lockedAxis) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        s.lockedAxis = 'y';
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.lockedAxis = 'x';
        setSwiping(true);
      } else {
        return;
      }
    }

    if (s.lockedAxis !== 'x') return;

    let clamped = dx;
    if (clamped > 0 && !onSwipeRight) clamped = 0;
    if (clamped < 0 && !onSwipeLeft) clamped = 0;
    clamped = Math.max(-MAX_DRAG, Math.min(MAX_DRAG, clamped));

    if (Math.abs(clamped) >= THRESHOLD && !s.vibrated) {
      s.vibrated = true;
      try {
        navigator?.vibrate?.(14);
      } catch {
        // ignore
      }
    }
    setOffsetX(clamped);
  };

  const handleTouchEnd = () => {
    const s = stateRef.current;
    if (!s.active) return;
    const finalX = offsetX;
    s.active = false;
    s.lockedAxis = null;
    setSwiping(false);
    setOffsetX(0);

    if (finalX >= THRESHOLD && onSwipeRight) {
      onSwipeRight();
    } else if (finalX <= -THRESHOLD && onSwipeLeft) {
      onSwipeLeft();
    }
  };

  const showRight = offsetX > 8 && onSwipeRight;
  const showLeft = offsetX < -8 && onSwipeLeft;
  const ready = Math.abs(offsetX) >= THRESHOLD;

  return (
    <div style={{ position: 'relative', borderRadius, overflow: 'hidden' }}>
      {/* Revealed Swipe Action Background */}
      {(showRight || showLeft) && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius,
            background: showRight ? rightColor : leftColor,
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: showRight ? 'flex-start' : 'flex-end',
            padding: '0 20px',
            fontSize: '13px',
            fontWeight: 800,
            gap: '6px',
            opacity: Math.min(1, Math.abs(offsetX) / 48),
          }}
        >
          {showRight ? (
            <>
              <span style={{ transform: ready ? 'scale(1.18)' : 'scale(1)', transition: 'transform 0.14s ease', display: 'inline-flex' }}>
                {rightIcon || <Check size={17} />}
              </span>
              <span>{rightLabel}</span>
            </>
          ) : (
            <>
              <span>{leftLabel}</span>
              <span style={{ transform: ready ? 'scale(1.18)' : 'scale(1)', transition: 'transform 0.14s ease', display: 'inline-flex' }}>
                {leftIcon || <Clock size={17} />}
              </span>
            </>
          )}
        </div>
      )}

      {/* Foreground Card */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          position: 'relative',
          transform: `translateX(${offsetX}px)`,
          transition: swiping ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: swiping ? 'transform' : 'auto',
        }}
      >
        {children}
      </div>
    </div>
  );
}
