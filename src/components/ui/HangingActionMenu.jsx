import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, X } from 'lucide-react';

/**
 * HangingActionMenu — Signature Intelligent Vertical Hanging Action Rail
 *
 * Replaces cluttered multi-button toolbars with ONE crisp trigger button.
 * When tapped, the trigger morphs smoothly into a Close (X) button and a
 * vertical column of action pills drops/springs out ("hanging" suspended along
 * a delicate translucent rail) with staggered spring physics. Tapping Close or
 * anywhere outside smoothly retracts all icons back into the single button.
 *
 * Props:
 * - items: Array<{ id, label, icon, color?, bg?, onClick, badge?, danger?, disabled? }>
 * - direction: 'down' | 'up' (default 'down' — hangs downward from header trigger)
 * - align: 'right' | 'left' (default 'right' — labels sit to the left of icons)
 * - triggerIcon: ReactNode (default <Plus size={18} />)
 * - triggerLabel: optional short text beside trigger icon
 * - accent: primary color of trigger button (default '#0066CC')
 * - triggerBg: optional custom trigger background
 * - triggerColor: optional custom trigger icon color
 * - size: 'sm' | 'md' | 'lg' (default 'md')
 * - zIndex: number (default 10075)
 * - ariaLabel: string
 */
export default function HangingActionMenu({
  items = [],
  direction = 'down',
  align = 'right',
  triggerIcon = null,
  triggerLabel = '',
  accent = '#0066CC',
  triggerBg = null,
  triggerColor = null,
  size = 'md',
  zIndex = 10075,
  ariaLabel = 'Actions menu',
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const visibleItems = items.filter(Boolean);
  if (visibleItems.length === 0) return null;

  const btnDim = size === 'sm' ? 34 : size === 'lg' ? 48 : 38;
  const itemDim = size === 'sm' ? 38 : size === 'lg' ? 44 : 40;
  const isDown = direction === 'down';
  const isRight = align === 'right';

  const triggerHaptic = (ms = 12) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(ms);
      }
    } catch { /* ignore */ }
  };

  const toggleOpen = (e) => {
    e?.stopPropagation?.();
    triggerHaptic(open ? 8 : 14);
    setOpen((prev) => !prev);
  };

  const handleClose = (e) => {
    e?.stopPropagation?.();
    if (!open) return;
    triggerHaptic(8);
    setOpen(false);
  };

  const resolvedTriggerBg = open
    ? '#0F172A'
    : (triggerBg || `linear-gradient(135deg, ${accent}, ${accent}dd)`);
  const resolvedTriggerColor = open ? '#FFFFFF' : (triggerColor || '#FFFFFF');

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        zIndex: open ? zIndex + 2 : 'auto',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Subtle translucent click-outside backdrop */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="hanging-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={handleClose}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.24)',
              backdropFilter: 'blur(2.5px)',
              WebkitBackdropFilter: 'blur(2.5px)',
              zIndex: zIndex,
            }}
          />
        )}
      </AnimatePresence>

      {/* Single Intelligent Trigger / Close Morph Button */}
      <motion.button
        type="button"
        aria-label={open ? 'Close menu' : ariaLabel}
        aria-expanded={open}
        onClick={toggleOpen}
        whileTap={{ scale: 0.9 }}
        animate={{
          boxShadow: open
            ? '0 8px 22px rgba(15, 23, 42, 0.34), 0 0 0 3px rgba(15, 23, 42, 0.14)'
            : '0 4px 12px rgba(0, 102, 204, 0.22)',
        }}
        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
        style={{
          position: 'relative',
          zIndex: zIndex + 3,
          height: btnDim,
          minWidth: triggerLabel && !open ? 'auto' : btnDim,
          padding: triggerLabel && !open ? '0 13px' : 0,
          borderRadius: 999,
          border: 'none',
          background: resolvedTriggerBg,
          color: resolvedTriggerColor,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          cursor: 'pointer',
          fontSize: 12.5,
          fontWeight: 700,
          letterSpacing: '-0.01em',
          WebkitTapHighlightColor: 'transparent',
          flexShrink: 0,
        }}
      >
        <motion.span
          animate={{ rotate: open ? 90 : 0, scale: open ? 1.04 : 1 }}
          transition={{ type: 'spring', stiffness: 480, damping: 24 }}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          {open ? <X size={size === 'sm' ? 16 : 18} strokeWidth={2.5} /> : (triggerIcon || <Plus size={size === 'sm' ? 17 : 19} strokeWidth={2.4} />)}
        </motion.span>
        {triggerLabel && !open && <span>{triggerLabel}</span>}
      </motion.button>

      {/* Vertical Hanging Action Rail */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="hanging-rail"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            style={{
              position: 'absolute',
              ...(isDown
                ? { top: btnDim + 10 }
                : { bottom: btnDim + 10 }),
              ...(isRight ? { right: 0 } : { left: 0 }),
              zIndex: zIndex + 3,
              display: 'flex',
              flexDirection: isDown ? 'column' : 'column-reverse',
              alignItems: isRight ? 'flex-end' : 'flex-start',
              gap: 9,
              pointerEvents: 'none',
            }}
          >
            {/* Delicate Vertical Hanging Cord / Stem */}
            <motion.div
              initial={{ scaleY: 0, opacity: 0 }}
              animate={{ scaleY: 1, opacity: 1 }}
              exit={{ scaleY: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 28 }}
              style={{
                position: 'absolute',
                ...(isDown ? { top: -12, bottom: itemDim / 2 } : { bottom: -12, top: itemDim / 2 }),
                ...(isRight ? { right: Math.round(itemDim / 2) - 1 } : { left: Math.round(itemDim / 2) - 1 }),
                width: 2,
                borderRadius: 999,
                background: 'linear-gradient(180deg, rgba(148,163,184,0.65), rgba(148,163,184,0.18))',
                transformOrigin: isDown ? 'top center' : 'bottom center',
                pointerEvents: 'none',
              }}
            />

            {visibleItems.map((item, idx) => {
              const iconColor = item.danger ? '#FFFFFF' : (item.iconColor || '#FFFFFF');
              const iconBg = item.danger
                ? 'linear-gradient(135deg, #EF4444, #DC2626)'
                : (item.bg || `linear-gradient(135deg, ${item.color || '#0066CC'}, ${item.color || '#0066CC'}dd)`);
              const delayIn = idx * 0.042;
              const delayOut = (visibleItems.length - 1 - idx) * 0.028;

              return (
                <motion.button
                  key={item.id || item.label}
                  type="button"
                  disabled={item.disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (item.disabled) return;
                    triggerHaptic(12);
                    setOpen(false);
                    item.onClick?.();
                  }}
                  initial={{
                    opacity: 0,
                    y: isDown ? -22 : 22,
                    scale: 0.65,
                    rotate: isRight ? 6 : -6,
                  }}
                  animate={{
                    opacity: item.disabled ? 0.45 : 1,
                    y: 0,
                    scale: 1,
                    rotate: 0,
                    transition: {
                      type: 'spring',
                      stiffness: 440,
                      damping: 22,
                      delay: delayIn,
                    },
                  }}
                  exit={{
                    opacity: 0,
                    y: isDown ? -16 : 16,
                    scale: 0.68,
                    transition: {
                      duration: 0.14,
                      delay: delayOut,
                    },
                  }}
                  whileTap={{ scale: 0.92 }}
                  style={{
                    pointerEvents: 'auto',
                    display: 'inline-flex',
                    flexDirection: isRight ? 'row' : 'row-reverse',
                    alignItems: 'center',
                    gap: 9,
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: item.disabled ? 'not-allowed' : 'pointer',
                    WebkitTapHighlightColor: 'transparent',
                    position: 'relative',
                    zIndex: 2,
                  }}
                >
                  {/* Crisp Glass Label Pill */}
                  <span
                    style={{
                      background: 'var(--evo-surface, #FFFFFF)',
                      color: item.danger ? '#DC2626' : 'var(--evo-text, #0F172A)',
                      border: '1px solid var(--evo-border, rgba(15,23,42,0.08))',
                      boxShadow: '0 6px 18px rgba(15, 23, 42, 0.14)',
                      padding: '6px 12px',
                      borderRadius: 999,
                      fontSize: 12.5,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      letterSpacing: '-0.01em',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    {item.label}
                    {item.badge ? (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: item.color ? `${item.color}1F` : 'rgba(0,102,204,0.12)',
                          color: item.color || '#0066CC',
                        }}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </span>

                  {/* Suspended Circular Icon Pendant */}
                  <span
                    style={{
                      width: itemDim,
                      height: itemDim,
                      borderRadius: '50%',
                      background: iconBg,
                      color: iconColor,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 6px 16px rgba(15, 23, 42, 0.22)',
                      border: '2px solid var(--evo-surface, #FFFFFF)',
                      flexShrink: 0,
                    }}
                  >
                    {item.icon}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
