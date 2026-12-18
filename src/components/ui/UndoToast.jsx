import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, RotateCcw } from 'lucide-react';

/**
 * UndoToast — Global portaled floating pill toast with optional Undo button.
 * Trigger from anywhere via `showSmartToast('Marked done', { type: 'success', onUndo: () => ... })`.
 */
export default function UndoToast() {
  const [toast, setToast] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const onToast = (e) => {
      const detail = e?.detail;
      if (!detail?.message) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      const id = Date.now();
      setToast({ id, ...detail });
      timerRef.current = setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, detail.duration || 3000);
    };
    window.addEventListener('evorise-toast', onToast);
    return () => {
      window.removeEventListener('evorise-toast', onToast);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleUndo = async () => {
    if (!toast?.onUndo) return;
    const fn = toast.onUndo;
    if (timerRef.current) clearTimeout(timerRef.current);
    setToast(null);
    try {
      await fn();
    } catch (err) {
      console.error('Undo action failed:', err);
    }
  };

  const iconColor =
    toast?.type === 'success'
      ? '#34D399'
      : toast?.type === 'error'
      ? '#F87171'
      : toast?.type === 'warning'
      ? '#FBBF24'
      : '#38BDF8';

  const Icon =
    toast?.type === 'success'
      ? CheckCircle2
      : toast?.type === 'error' || toast?.type === 'warning'
      ? AlertCircle
      : Info;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 10250,
        pointerEvents: 'none',
        width: 'min(92vw, 420px)',
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            style={{
              pointerEvents: 'auto',
              background: '#0F172A',
              color: '#F8FAFC',
              padding: '10px 14px',
              borderRadius: '999px',
              boxShadow: '0 10px 30px rgba(15, 23, 42, 0.34)',
              border: '1px solid rgba(255,255,255,0.1)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '9px',
              maxWidth: '100%',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            <Icon size={16} color={iconColor} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {toast.message}
            </span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={handleUndo}
                style={{
                  marginLeft: '4px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  border: 'none',
                  background: 'rgba(56, 189, 248, 0.18)',
                  color: '#38BDF8',
                  fontSize: '12px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <RotateCcw size={12} /> {toast.undoLabel || 'Undo'}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
}
