import React, { useEffect, useRef } from 'react';

/**
 * AutoGrowTextarea — Flexible text input that grows naturally with what the user writes,
 * up to a safe `maxHeight` so huge text never breaks layouts or pushes buttons off-screen.
 * Beyond `maxHeight`, it scrolls smoothly inside the input.
 */
export default function AutoGrowTextarea({
  value = '',
  onChange,
  placeholder = '',
  minHeight = 46,
  maxHeight = 168,
  disabled = false,
  required = false,
  onBlur,
  onKeyDown,
  style = {},
  className = '',
  ariaLabel,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(Math.max(el.scrollHeight, minHeight), maxHeight);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [value, minHeight, maxHeight]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      disabled={disabled}
      required={required}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={className}
      style={{
        width: '100%',
        minHeight: `${minHeight}px`,
        maxHeight: `${maxHeight}px`,
        padding: '10px 12px',
        borderRadius: '10px',
        border: '1px solid #CBD5E1',
        fontSize: '14px',
        lineHeight: 1.45,
        fontFamily: 'inherit',
        resize: 'none',
        boxSizing: 'border-box',
        WebkitOverflowScrolling: 'touch',
        outline: 'none',
        ...style,
      }}
    />
  );
}
