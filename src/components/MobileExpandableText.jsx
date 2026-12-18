import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Copy, Check, Maximize2 } from 'lucide-react';
import Linkify from './Linkify';

/**
 * MobileExpandableText — Keeps cards and feeds crisp and scannable (2-3 lines max).
 * When text is long, tapping "Read full" opens a clean, dedicated full-screen Reader Page
 * with a native Back header, metadata subtitle, clickable links, and full scrolling.
 */
const MobileExpandableText = ({
  text = '',
  title = 'Full Details',
  subtitle = '',
  maxLines = 2,
  threshold = 85,
  useSheet = true,
  fontSize = 13.5,
  fontWeight = 500,
  color = '#475569',
  textDecoration = 'none',
}) => {
  const [expanded, setExpanded] = useState(false);
  const [pageOpen, setPageOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeText = typeof text === 'string' ? text.trim() : String(text || '');
  if (!safeText) return null;

  const isLong = safeText.length > threshold || safeText.includes('\n');

  const handleOpen = (e) => {
    e.stopPropagation();
    if (useSheet) {
      setPageOpen(true);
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
                  fontWeight,
                  color,
                  textDecoration,
                  lineHeight: 1.45,
                  display: '-webkit-box',
                  WebkitLineClamp: maxLines,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                }
              : {
                  fontSize,
                  fontWeight,
                  color,
                  textDecoration,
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
              onClick={handleOpen}
              className="evo-read-more-btn"
              style={{
                background: '#EFF6FF',
                color: '#0066CC',
                border: 'none',
                borderRadius: '7px',
                padding: '4px 9px',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
              }}
            >
              {useSheet ? (
                <>
                  <Maximize2 size={11} /> Read Full Page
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

      {pageOpen &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: '100dvh',
              background: '#F2F2F7',
              zIndex: 10120,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Dedicated Full-Screen Page Top Bar */}
            <div
              style={{
                paddingTop: 'calc(12px + env(safe-area-inset-top))',
                paddingBottom: '12px',
                paddingLeft: '14px',
                paddingRight: '14px',
                background: '#FFFFFF',
                borderBottom: '0.5px solid rgba(15,23,42,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setPageOpen(false)}
                style={{
                  background: '#EFF6FF',
                  color: '#0066CC',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '7px 11px',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <ChevronLeft size={16} /> Back
              </button>

              <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {title}
                </div>
                {subtitle && (
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {subtitle}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopy}
                style={{
                  padding: '7px 11px',
                  borderRadius: '10px',
                  border: '1px solid rgba(0,102,204,0.18)',
                  background: '#EFF6FF',
                  color: '#0066CC',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            {/* Full Scrollable Reader Body */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                padding: '16px 16px calc(40px + env(safe-area-inset-bottom))',
              }}
            >
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '18px',
                  boxShadow: '0 2px 10px rgba(15,23,42,0.05)',
                  fontSize: '15.5px',
                  lineHeight: 1.65,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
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
