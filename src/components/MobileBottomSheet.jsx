import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * MobileBottomSheet — Native-feel finger-tracking bottom sheet.
 * - Physically follows your finger as you drag down from the handle, header, or top of scroll body.
 * - Fades backdrop smoothly while dragging; snaps closed past 75px or on a quick downward flick.
 * - Tap outside on the backdrop to close.
 * - Clean centered grabber pill — no cluttered × cross button.
 */
export default function MobileBottomSheet({
  open,
  isOpen,
  onClose,
  disabled = false,
  maxWidth = '540px',
  maxHeight = '90dvh',
  background = 'var(--evo-canvas, #F4F7FB)',
  zIndex = 10100,
  header = null,
  title = '',
  subtitle = '',
  children,
}) {
  const resolvedOpen = open !== undefined ? open : (isOpen !== undefined ? isOpen : true);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const bodyRef = useRef(null);
  const dragState = useRef({
    active: false,
    startY: 0,
    startTime: 0,
    fromHeader: false,
  });

  if (!resolvedOpen) return null;

  const resolvedHeader = header || (title ? (
    <div>
      <div style={{ fontSize: 16.5, fontWeight: 800, color: 'var(--evo-text, #0F172A)' }}>{title}</div>
      {subtitle ? <div style={{ fontSize: 12, fontWeight: 500, color: '#64748B', marginTop: 2 }}>{subtitle}</div> : null}
    </div>
  ) : null);

  const beginDrag = (clientY, fromHeader) => {
    if (disabled) return;
    dragState.current = {
      active: true,
      startY: clientY,
      startTime: Date.now(),
      fromHeader,
    };
  };

  const handleTouchStart = (e, fromHeader = false) => {
    if (disabled || !e.touches || e.touches.length !== 1) return;
    if (!fromHeader) {
      const scrollEl = bodyRef.current;
      if (scrollEl && scrollEl.scrollTop > 2) return;
    }
    beginDrag(e.touches[0].clientY, fromHeader);
  };

  const handleTouchMove = (e) => {
    if (!dragState.current.active || disabled || !e.touches || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragState.current.startY;
    if (dy <= 0) {
      if (isDragging) setDragY(0);
      return;
    }
    if (!dragState.current.fromHeader) {
      const scrollEl = bodyRef.current;
      if (scrollEl && scrollEl.scrollTop > 2) {
        dragState.current.active = false;
        setIsDragging(false);
        setDragY(0);
        return;
      }
    }
    if (!isDragging && dy > 6) setIsDragging(true);
    setDragY(dy);
  };

  const handleTouchEnd = () => {
    if (!dragState.current.active) return;
    const elapsed = Math.max(1, Date.now() - dragState.current.startTime);
    const velocity = dragY / elapsed; // px per ms
    const shouldClose = dragY > 75 || (dragY > 28 && velocity > 0.45);
    dragState.current.active = false;
    setIsDragging(false);
    if (shouldClose && !disabled) {
      setDragY(0);
      onClose?.();
    } else {
      setDragY(0);
    }
  };

  const backdropOpacity = Math.max(0.12, 0.52 * (1 - dragY / 360));

  return createPortal(
    <div
      onClick={() => !disabled && onClose?.()}
      style={{
        position: 'fixed',
        inset: 0,
        background: `rgba(15,23,42,${backdropOpacity.toFixed(3)})`,
        backdropFilter: 'blur(4px)',
        zIndex,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        transition: isDragging ? 'none' : 'background 0.2s ease',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => handleTouchStart(e, false)}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          width: '100%',
          maxWidth,
          maxHeight,
          background,
          borderRadius: '24px 24px 0 0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 -12px 42px rgba(15,23,42,0.26)',
          transform: `translateY(${dragY}px)`,
          transition: isDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
        }}
      >
        {/* Drag Handle + Optional Header (always draggable!) */}
        <div
          onTouchStart={(e) => {
            e.stopPropagation();
            handleTouchStart(e, true);
          }}
          onTouchMove={(e) => {
            e.stopPropagation();
            handleTouchMove(e);
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            handleTouchEnd();
          }}
          style={{
            background: 'var(--evo-surface, #FFFFFF)',
            padding: resolvedHeader ? '8px 16px 12px' : '10px 16px 6px',
            borderBottom: resolvedHeader ? '0.5px solid var(--evo-border, #E2E8F0)' : 'none',
            flexShrink: 0,
            touchAction: 'none',
            cursor: 'grab',
          }}
        >
          <div
            style={{
              width: 42,
              height: 4.5,
              borderRadius: 99,
              background: '#CBD5E1',
              margin: resolvedHeader ? '0 auto 10px' : '0 auto 2px',
            }}
          />
          {resolvedHeader}
        </div>

        {/* Scrollable Body (drags sheet when scrolled to top!) */}
        <div
          ref={bodyRef}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
