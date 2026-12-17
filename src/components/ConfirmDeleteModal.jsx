import React from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useIsMobile } from '../hooks/useIsMobile';

const ConfirmDeleteModal = ({ isOpen = true, title, message, onConfirm, onCancel, isDeleting }) => {
  const isMobile = useIsMobile();
  if (!isOpen) return null;
  return (
    <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
      <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '400px', height: 'auto', padding: isMobile ? '12px 20px 26px' : '30px', borderRadius: isMobile ? '26px 26px 0 0' : '24px', animation: 'float-in 0.25s ease-out', background: isMobile ? '#FFFFFF' : undefined }}>
        {isMobile && <div className="mobile-more-sheet__handle" style={{ marginBottom: '16px' }} />}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px' }}>
          <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
            <div style={{ width: '46px', height: '46px', borderRadius: '14px', background: 'rgba(239,68,68,0.1)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <AlertTriangle size={22} />
            </div>
            <div>
              <h3 style={{ margin: '0 0 4px 0', fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{title || 'Confirm Deletion'}</h3>
              <p style={{ margin: 0, fontSize: '14px', color: '#64748B', lineHeight: '1.45' }}>
                {message || 'Are you sure you want to delete this item? This action cannot be undone.'}
              </p>
            </div>
          </div>
          {!isMobile && (
            <button onClick={onCancel} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', alignSelf: 'flex-start' }}>
              <X size={20} color="var(--text-secondary)" />
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: '10px', justifyContent: isMobile ? 'stretch' : 'flex-end', marginTop: '22px' }}>
          <button onClick={onCancel} style={{ flex: isMobile ? 1 : 'none', minHeight: isMobile ? '48px' : 'auto', padding: '12px 20px', borderRadius: '14px', border: '1px solid rgba(15,23,42,0.1)', background: '#F2F2F7', color: '#0F172A', fontWeight: 700, fontSize: '15px', cursor: 'pointer' }}>
            Cancel
          </button>
          <button onClick={onConfirm} disabled={isDeleting} style={{ flex: isMobile ? 1 : 'none', minHeight: isMobile ? '48px' : 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px 20px', borderRadius: '14px', border: 'none', background: '#FF3B30', color: 'white', fontWeight: 700, fontSize: '15px', cursor: isDeleting ? 'not-allowed' : 'pointer', boxShadow: '0 4px 12px rgba(255,59,48,0.28)' }}>
            <Trash2 size={16}/> {isDeleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDeleteModal;
