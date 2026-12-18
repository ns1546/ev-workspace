import React from 'react';

/**
 * EvoriseMark — Crisp, vector-sharp brand emblem faithful to the Evorise Solutions mark.
 * Renders cleanly at any size on both light and dark surfaces with zero unreadable micro-text.
 */
export default function EvoriseMark({
  size = 32,
  theme = 'dark', // 'dark' (for dark obsidian surfaces) | 'light' (for light surfaces)
  style = {},
  className = '',
}) {
  const isDark = theme === 'dark';
  const teal = isDark ? '#38B8CC' : '#2D8FA2';
  const orange = isDark ? '#FB923C' : '#F57C00';
  const base = isDark ? '#F1F5F9' : '#0F172A';
  const height = Math.round(size * 0.72);

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 64 46"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ display: 'block', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      {/* Left ascending teal bar */}
      <polygon points="8.5,31 12.2,17.2 24.4,14.8 20.7,31" fill={teal} />
      {/* Middle ascending teal bar */}
      <polygon points="24.2,31 28.9,12.4 41.3,9.6 36.6,31" fill={teal} />
      {/* Right tallest ascending orange bar */}
      <polygon points="40.2,31 46.2,6.4 59.6,2.8 53.6,31" fill={orange} />
      {/* Solid horizontal slanted plinth — crisp pearl on dark, obsidian on light */}
      <polygon points="6.2,39.8 7.8,33.2 53.2,33.2 51.6,39.8" fill={base} />
    </svg>
  );
}
