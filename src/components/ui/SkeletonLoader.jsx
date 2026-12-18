import React from 'react';

export function SkeletonBox({ width = '100%', height = 16, radius = 10, style = {} }) {
  return (
    <div
      className="evo-skeleton"
      style={{ width, height, borderRadius: radius, flexShrink: 0, ...style }}
    />
  );
}

export function SkeletonKpiStrip({ cols = 4 }) {
  return (
    <div
      style={{
        background: 'var(--evo-surface, #FFFFFF)',
        borderRadius: '16px',
        padding: '10px',
        border: '1px solid var(--evo-border, rgba(15,23,42,0.06))',
        display: 'grid',
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gap: '8px',
      }}
    >
      {Array.from({ length: cols }).map((_, idx) => (
        <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', padding: '4px 0' }}>
          <SkeletonBox width={34} height={20} radius={7} />
          <SkeletonBox width={46} height={11} radius={6} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonWorkCard() {
  return (
    <div
      style={{
        background: 'var(--evo-surface, #FFFFFF)',
        borderRadius: '16px',
        padding: '14px',
        border: '1px solid var(--evo-border, rgba(15,23,42,0.06))',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <SkeletonBox width={96} height={13} radius={6} />
          <SkeletonBox width={58} height={18} radius={99} />
        </div>
        <SkeletonBox width={64} height={18} radius={8} />
      </div>
      <SkeletonBox width="82%" height={17} radius={7} />
      <SkeletonBox width="100%" height={5} radius={99} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px' }}>
        <SkeletonBox width={78} height={24} radius={99} />
        <div style={{ display: 'flex', gap: '6px' }}>
          <SkeletonBox width={66} height={30} radius={9} />
          <SkeletonBox width={52} height={30} radius={9} />
        </div>
      </div>
    </div>
  );
}

export function SkeletonList({ count = 4 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '6px 12px' }}>
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonWorkCard key={i} />
      ))}
    </div>
  );
}
