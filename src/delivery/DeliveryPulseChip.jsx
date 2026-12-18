import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowRight, Layers } from 'lucide-react';
import { db } from '../firebase';
import { computeRisk, formatCycle } from './engine';

/**
 * Compact live Delivery Pulse chip for Dashboard.
 * Shows late + at-risk + pending-verify counts and jumps straight to Delivery Hub on tap.
 */
export default function DeliveryPulseChip({ onOpenDelivery }) {
  const [stats, setStats] = useState({ total: 0, done: 0, late: 0, verify: 0 });

  useEffect(() => {
    const cycle = formatCycle(new Date());
    const unsub = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', cycle)),
      (snap) => {
        const now = new Date();
        let total = 0;
        let done = 0;
        let late = 0;
        let verify = 0;
        snap.forEach((d) => {
          const item = d.data();
          if (item.status === 'skipped') return;
          total++;
          if (item.status === 'published') {
            done++;
            return;
          }
          if (computeRisk(item, now) === 'late') late++;
          if ((item.stages || []).some((s) => s.status === 'pending_verify')) verify++;
        });
        setStats({ total, done, late, verify });
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const hasUrgent = stats.late > 0 || stats.verify > 0;

  return (
    <button
      type="button"
      onClick={() => {
        if (onOpenDelivery) onOpenDelivery();
        else window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: 'delivery' } }));
      }}
      style={{
        width: '100%',
        padding: '11px 14px',
        borderRadius: '14px',
        border: hasUrgent ? '1px solid rgba(234,88,12,0.28)' : '1px solid rgba(15,23,42,0.08)',
        background: hasUrgent ? 'linear-gradient(135deg, #FFF7ED, #FFFFFF)' : '#FFFFFF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        cursor: 'pointer',
        boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
        marginBottom: '12px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <div
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '10px',
            background: hasUrgent ? 'rgba(234,88,12,0.14)' : 'rgba(175,82,222,0.14)',
            color: hasUrgent ? '#EA580C' : '#AF52DE',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Layers size={17} />
        </div>
        <div style={{ textAlign: 'left', minWidth: 0 }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>
            Delivery Pulse · {stats.done}/{stats.total} Published
          </div>
          <div style={{ fontSize: '11.5px', fontWeight: 600, color: hasUrgent ? '#C2410C' : '#64748B' }}>
            {stats.late > 0 ? `${stats.late} late` : 'All on schedule'}
            {stats.verify > 0 ? ` · ${stats.verify} waiting verify` : ''}
          </div>
        </div>
      </div>
      <ArrowRight size={16} color="#0066CC" style={{ flexShrink: 0 }} />
    </button>
  );
}
