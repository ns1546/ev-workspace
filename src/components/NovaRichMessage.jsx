import React, { useState } from 'react';
import { Copy, Check, ArrowUpRight, AlertCircle, CheckCircle2, Clock } from 'lucide-react';

/**
 * Renders inline formatting: **bold**, `code/tag`, and semantic status pills
 * (OVERDUE, URGENT, HIGH, DONE, IN PROGRESS, PENDING).
 */
const renderInline = (text) => {
  if (!text) return null;
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const inner = tok.slice(2, -2);
      return (
        <strong key={idx} style={{ fontWeight: 800, color: '#0F172A' }}>
          {inner}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`')) {
      const inner = tok.slice(1, -1);
      return (
        <code
          key={idx}
          style={{
            background: 'rgba(0, 102, 204, 0.08)',
            color: '#0066CC',
            padding: '1px 6px',
            borderRadius: '6px',
            fontSize: '12.5px',
            fontWeight: 700,
            fontFamily: 'inherit',
          }}
        >
          {inner}
        </code>
      );
    }
    // Highlight status tags inside plain fragments
    const badgeParts = tok.split(/\b(OVERDUE|URGENT|HIGH PRIORITY|DONE|COMPLETED|IN PROGRESS)\b/gi);
    return badgeParts.map((part, bIdx) => {
      const up = part.toUpperCase();
      if (up === 'OVERDUE' || up === 'URGENT') {
        return (
          <span
            key={`${idx}-${bIdx}`}
            style={{
              background: 'rgba(255,59,48,0.12)',
              color: '#D92D20',
              fontSize: '11px',
              fontWeight: 800,
              padding: '1px 6px',
              borderRadius: '6px',
              margin: '0 2px',
            }}
          >
            {part}
          </span>
        );
      }
      if (up === 'HIGH PRIORITY') {
        return (
          <span
            key={`${idx}-${bIdx}`}
            style={{
              background: 'rgba(255,104,32,0.12)',
              color: '#D9531E',
              fontSize: '11px',
              fontWeight: 800,
              padding: '1px 6px',
              borderRadius: '6px',
              margin: '0 2px',
            }}
          >
            {part}
          </span>
        );
      }
      if (up === 'DONE' || up === 'COMPLETED') {
        return (
          <span
            key={`${idx}-${bIdx}`}
            style={{
              background: 'rgba(52,199,89,0.12)',
              color: '#1E8E3E',
              fontSize: '11px',
              fontWeight: 800,
              padding: '1px 6px',
              borderRadius: '6px',
              margin: '0 2px',
            }}
          >
            {part}
          </span>
        );
      }
      if (up === 'IN PROGRESS') {
        return (
          <span
            key={`${idx}-${bIdx}`}
            style={{
              background: 'rgba(0,102,204,0.1)',
              color: '#0066CC',
              fontSize: '11px',
              fontWeight: 800,
              padding: '1px 6px',
              borderRadius: '6px',
              margin: '0 2px',
            }}
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={`${idx}-${bIdx}`}>{part}</React.Fragment>;
    });
  });
};

/**
 * Parses Nova's Markdown/structured response into mobile-friendly, executive-grade UI blocks.
 */
const parseBlocks = (raw = '') => {
  const lines = String(raw || '').split('\n');
  const blocks = [];
  let tableRows = [];

  const flushTable = () => {
    if (tableRows.length > 0) {
      blocks.push({ type: 'table', rows: tableRows });
      tableRows = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (!line) {
      flushTable();
      continue;
    }

    // Detect Markdown table line
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      const isSeparator = cells.every((c) => /^[-:\s]+$/.test(c));
      if (!isSeparator && cells.some((c) => c.length > 0)) {
        tableRows.push(cells);
      }
      continue;
    } else {
      flushTable();
    }

    // Heading (#, ##, ###)
    const hMatch = line.match(/^#{1,4}\s+(.*)$/);
    if (hMatch) {
      blocks.push({ type: 'heading', text: hMatch[1].replace(/\*\*/g, '') });
      continue;
    }

    // Numbered list item (1. ...)
    const numMatch = line.match(/^(\d+)[.)]\s+(.*)$/);
    if (numMatch) {
      blocks.push({ type: 'numbered', num: numMatch[1], text: numMatch[2] });
      continue;
    }

    // Bullet item (- , * , • )
    const bulMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulMatch) {
      blocks.push({ type: 'bullet', text: bulMatch[1] });
      continue;
    }

    // Divider (---)
    if (/^[-*_]{3,}$/.test(line)) {
      blocks.push({ type: 'divider' });
      continue;
    }

    blocks.push({ type: 'paragraph', text: line });
  }
  flushTable();
  return blocks;
};

const NovaRichMessage = ({ text = '', onQuickNavigate }) => {
  const [copied, setCopied] = useState(false);
  const blocks = parseBlocks(text);

  // Detect relevant workspace shortcuts mentioned by Nova
  const lower = String(text || '').toLowerCase();
  const quickLinks = [];
  if (lower.includes('my day') || lower.includes('overdue') || lower.includes('pending')) {
    quickLinks.push({ label: 'My Day', menu: 'myday' });
  }
  if (lower.includes('alarm') || lower.includes('wake')) {
    quickLinks.push({ label: 'Work Alarms', menu: 'alarms' });
  }
  if (lower.includes('evoboard') || lower.includes('board')) {
    quickLinks.push({ label: 'EvoBoard', menu: 'evoboard' });
  }
  if (lower.includes('instant') || lower.includes('timer') || lower.includes('sprint')) {
    quickLinks.push({ label: 'Instant Work', menu: 'instant' });
  }

  const handleCopy = () => {
    navigator.clipboard?.writeText(String(text || ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {blocks.map((b, idx) => {
        if (b.type === 'heading') {
          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                marginTop: idx === 0 ? 0 : 6,
                paddingBottom: 3,
                borderBottom: '1px solid rgba(0, 102, 204, 0.12)',
              }}
            >
              <span style={{ width: 4, height: 14, borderRadius: 4, background: '#0066CC', flexShrink: 0 }} />
              <span style={{ fontSize: 13.5, fontWeight: 800, color: '#0066CC', letterSpacing: '-0.01em' }}>
                {b.text}
              </span>
            </div>
          );
        }

        if (b.type === 'numbered') {
          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                background: '#F6F8FC',
                padding: '8px 10px',
                borderRadius: 11,
                border: '1px solid rgba(15, 23, 42, 0.05)',
              }}
            >
              <span
                style={{
                  minWidth: 20,
                  height: 20,
                  borderRadius: 7,
                  background: '#0066CC',
                  color: '#FFFFFF',
                  fontSize: 11,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                {b.num}
              </span>
              <div style={{ fontSize: 13.5, lineHeight: 1.48, color: '#1E293B', flex: 1 }}>
                {renderInline(b.text)}
              </div>
            </div>
          );
        }

        if (b.type === 'bullet') {
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, paddingLeft: 2 }}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#FF6820',
                  marginTop: 7,
                  flexShrink: 0,
                }}
              />
              <div style={{ fontSize: 13.5, lineHeight: 1.5, color: '#1E293B', flex: 1 }}>
                {renderInline(b.text)}
              </div>
            </div>
          );
        }

        if (b.type === 'table') {
          const headers = b.rows[0] || [];
          const dataRows = b.rows.slice(1);
          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '4px 0' }}>
              {(dataRows.length > 0 ? dataRows : [headers]).map((row, rIdx) => (
                <div
                  key={rIdx}
                  style={{
                    background: '#F6F8FC',
                    borderRadius: 12,
                    padding: '9px 11px',
                    borderLeft: '3px solid #0066CC',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  {row.map((cell, cIdx) => (
                    <div key={cIdx} style={{ fontSize: cIdx === 0 ? 13.5 : 12.5, lineHeight: 1.4 }}>
                      {headers[cIdx] && dataRows.length > 0 && cIdx > 0 && (
                        <span style={{ fontWeight: 700, color: '#64748B', marginRight: 5 }}>
                          {headers[cIdx]}:
                        </span>
                      )}
                      {renderInline(cell)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          );
        }

        if (b.type === 'divider') {
          return <hr key={idx} style={{ border: 'none', borderTop: '1px solid rgba(15,23,42,0.08)', margin: '4px 0' }} />;
        }

        return (
          <div key={idx} style={{ fontSize: 13.8, lineHeight: 1.55, color: '#0F172A' }}>
            {renderInline(b.text)}
          </div>
        );
      })}

      {/* Quick Action Footer Row inside Bubble */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 6,
          marginTop: 4,
          paddingTop: 6,
          borderTop: '0.5px solid rgba(15,23,42,0.07)',
        }}
      >
        {quickLinks.slice(0, 2).map((q) => (
          <button
            key={q.menu}
            type="button"
            onClick={() => onQuickNavigate && onQuickNavigate(q.menu)}
            style={{
              border: 'none',
              background: 'rgba(0, 102, 204, 0.08)',
              color: '#0066CC',
              fontSize: 11.5,
              fontWeight: 700,
              padding: '4px 9px',
              minHeight: 26,
              borderRadius: 999,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
            }}
          >
            <span>{q.label}</span>
            <ArrowUpRight size={12} />
          </button>
        ))}
        <button
          type="button"
          onClick={handleCopy}
          style={{
            marginLeft: 'auto',
            border: 'none',
            background: 'rgba(15, 23, 42, 0.05)',
            color: copied ? '#1E8E3E' : '#64748B',
            fontSize: 11,
            fontWeight: 700,
            padding: '4px 8px',
            minHeight: 26,
            borderRadius: 999,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            cursor: 'pointer',
          }}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
};

export default NovaRichMessage;
