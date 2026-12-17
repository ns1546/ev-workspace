import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Copy, Check, Maximize2 } from 'lucide-react';
import Linkify from './Linkify';

/**
 * MobileExpandableText — Keeps mobile feeds crisp, scannable, and compact (2-3 lines max),
 * while allowing users to read the full text comfortably either inline or in a touch bottom sheet.
 */
const MobileExpandableText = ({
  text = '',
  title = 'Full Details',
  maxLines = 2,
  threshold = 85,
  useSheet = false,
  fontSize = 13.5,
  color = '#475569',
}) => {
  const [expanded, setExpanded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeText = typeof text === 'string' ? text.trim() : String(text || '');
  if (!safeText) return null;

  const isLong = safeText.length > threshold || safeText.includes('\n');

  const handleToggle = (e) => {
    e.stopPropagation();
    if (useSheet) {
      setSheetOpen(true);
    } else {
      setExpanded((v) => !v);
    }
  };

  const handleCopy = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(safeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div
          style={
            !expanded && isLong
              ? {
                  fontSize,
                  color,
                  lineHeight: 1.45,
                  display: '-webkit-box',
                  WebkitLineClamp: maxLines,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                }
              : {
                  fontSize,
                  color,
                  lineHeight: 1.52,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }
          }
        >
          <Linkify text={safeText} />
        </div>
        {isLong && (
          <div>
            <button
              type="button"
              onClick={handleToggle}
              className="evo-read-more-btn"
            >
              {useSheet ? (
                <>
                  <Maximize2 size={11} /> Read full
                </>
              ) : expanded ? (
                'Show less'
              ) : (
                'Read full'
              )}
            </button>
          </div>
        )}
      </div>

      {sheetOpen &&
        createPortal(
          <div
            className="mobile-bottom-sheet-overlay"
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.48)',
              backdropFilter: 'blur(6px)',
              zIndex: 99999,
              display: 'flex',
              alignItems: 'flex-end',
            }}
            onClick={(e) => {
              e.stopPropagation();
              setSheetOpen(false);
            }}
          >
            <div
              className="mobile-bottom-sheet"
              style={{
                width: '100%',
                maxHeight: '82dvh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mobile-more-sheet__handle" />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 18px 12px',
                  borderBottom: '0.5px solid rgba(15,23,42,0.08)',
                }}
              >
                <span style={{ fontSize: 16.5, fontWeight: 800, color: '#0F172A' }}>{title}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={handleCopy}
                    style={{
                      padding: '6px 11px',
                      minHeight: 32,
                      borderRadius: 10,
                      border: '1px solid rgba(0,102,204,0.18)',
                      background: 'rgba(0,102,204,0.08)',
                      color: '#0066CC',
                      fontSize: 12,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      cursor: 'pointer',
                    }}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetOpen(false)}
                    style={{
                      width: 32,
                      height: 32,
                      minHeight: 32,
                      borderRadius: '50%',
                      border: 'none',
                      background: '#E5E5EA',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={17} color="#0F172A" />
                  </button>
                </div>
              </div>
              <div
                style={{
                  padding: '16px 18px calc(24px + env(safe-area-inset-bottom))',
                  overflowY: 'auto',
                  fontSize: 15,
                  lineHeight: 1.6,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  background: '#FFFFFF',
                }}
              >
                <Linkify text={safeText} />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export default MobileExpandableText;
