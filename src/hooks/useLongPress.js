import { useRef } from 'react';

/**
 * useLongPressManager — Reusable, scroll-safe long-press manager for lists & cards.
 * Usage:
 *   const longPress = useLongPressManager();
 *   <div {...longPress.bind(() => openMenu(item))} onClick={longPress.guardClick(() => openDetail(item))}>
 */
export function useLongPressManager({ delay = 420, moveThreshold = 12 } = {}) {
  const timerRef = useRef(null);
  const startPosRef = useRef({ x: 0, y: 0 });
  const firedRef = useRef(false);

  const resetTimerRef = useRef(null);

  const clear = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleFiredReset = () => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      firedRef.current = false;
      resetTimerRef.current = null;
    }, 320);
  };

  const bind = (onLongPress) => ({
    onTouchStart: (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      firedRef.current = false;
      startPosRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      clear();
      timerRef.current = setTimeout(() => {
        firedRef.current = true;
        scheduleFiredReset();
        try {
          if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(18);
        } catch {
          // ignore
        }
        onLongPress?.(e);
      }, delay);
    },
    onTouchMove: (e) => {
      if (!timerRef.current || !e.touches || e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - startPosRef.current.x);
      const dy = Math.abs(e.touches[0].clientY - startPosRef.current.y);
      if (dx > moveThreshold || dy > moveThreshold) {
        clear();
      }
    },
    onTouchEnd: () => {
      clear();
      if (firedRef.current) scheduleFiredReset();
    },
    onTouchCancel: () => {
      clear();
      firedRef.current = false;
    },
    onContextMenu: (e) => {
      // Prevent native browser context menu on mobile long-press
      e.preventDefault();
      clear();
      firedRef.current = true;
      scheduleFiredReset();
      onLongPress?.(e);
    },
  });

  const guardClick = (onClick) => (e) => {
    if (firedRef.current) {
      firedRef.current = false;
      e?.stopPropagation?.();
      e?.preventDefault?.();
      return;
    }
    onClick?.(e);
  };

  return { bind, guardClick };
}
