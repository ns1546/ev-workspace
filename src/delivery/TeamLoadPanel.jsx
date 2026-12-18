import React, { useState } from 'react';
import { CalendarOff, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { toDateStr } from './engine';
import { saveDeliveryConfig } from './deliveryActions';

function getLoadBadge(status) {
  switch (status) {
    case 'overloaded':
      return { label: 'Overloaded', color: '#DC2626', bg: '#FEF2F2' };
    case 'heavy':
      return { label: 'Heavy', color: '#D97706', bg: '#FFFBEB' };
    case 'normal':
      return { label: 'Balanced', color: '#0066CC', bg: '#EFF6FF' };
    default:
      return { label: 'Available', color: '#15803D', bg: '#DCFCE7' };
  }
}

export default function TeamLoadPanel({
  teamLoad = [],
  users = [],
  offConfig,
  onConfigChange,
  isManager = false,
  currentUser,
  userData,
  onSelectDeliverable,
}) {
  const [busyOpen, setBusyOpen] = useState(false);
  const [busyUserId, setBusyUserId] = useState(currentUser?.uid || '');
  const [startDate, setStartDate] = useState(toDateStr(new Date()));
  const [endDate, setEndDate] = useState(toDateStr(new Date()));
  const [busyReason, setBusyReason] = useState('');
  const [expandedUserId, setExpandedUserId] = useState(null);

  const handleAddBusy = async (e) => {
    e.preventDefault();
    const uid = isManager ? busyUserId || currentUser?.uid : currentUser?.uid;
    if (!uid || !startDate) return;
    const entry = {
      id: `busy_${uid.slice(0, 8)}_${Date.now()}`,
      userId: uid,
      startDate,
      endDate: endDate >= startDate ? endDate : startDate,
      reason: busyReason.trim() || 'Busy / Unavailable',
    };
    const nextCfg = {
      ...offConfig,
      busyBlocks: [entry, ...(offConfig.busyBlocks || [])].slice(0, 60),
    };
    onConfigChange?.(nextCfg);
    await saveDeliveryConfig(nextCfg, userData?.name || 'Team');
    setBusyReason('');
    setBusyOpen(false);
  };

  const handleRemoveBusy = async (blockId) => {
    const nextCfg = {
      ...offConfig,
      busyBlocks: (offConfig.busyBlocks || []).filter((b) => b.id !== blockId),
    };
    onConfigChange?.(nextCfg);
    await saveDeliveryConfig(nextCfg, userData?.name || 'Team');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div>
          <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F172A' }}>Team Workload & Availability</div>
          <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
            Spot overloaded editors/cameramen & mark busy dates before delays happen.
          </div>
        </div>
        <button
          type="button"
          onClick={() => setBusyOpen((p) => !p)}
          style={{ padding: '8px 12px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px', flexShrink: 0, cursor: 'pointer' }}
        >
          <Plus size={14} /> Mark Busy
        </button>
      </div>

      {busyOpen && (
        <form
          onSubmit={handleAddBusy}
          style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', border: '1.5px solid #BFDBFE', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>Add Busy / Unavailable Block</div>
          {isManager && (
            <select
              value={busyUserId}
              onChange={(e) => setBusyUserId(e.target.value)}
              style={{ width: '100%', padding: '9px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.name || u.email}</option>
              ))}
            </select>
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={{ flex: 1, padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }} />
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} style={{ flex: 1, padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }} />
          </div>
          <input
            type="text"
            placeholder="Reason (e.g. Outdoor shoot, On leave, 3h busy)"
            value={busyReason}
            onChange={(e) => setBusyReason(e.target.value)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="submit" style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>Save Busy Block</button>
            <button type="button" onClick={() => setBusyOpen(false)} style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
          </div>
        </form>
      )}

      {teamLoad.map((entry) => {
        const badge = getLoadBadge(entry.loadStatus);
        const isExpanded = expandedUserId === entry.user.id;
        const pct = Math.min(100, Math.round((entry.estDays / 8) * 100));

        return (
          <div
            key={entry.user.id}
            style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', border: entry.loadStatus === 'overloaded' ? '1.5px solid rgba(220,38,38,0.3)' : '1px solid rgba(15,23,42,0.04)' }}
          >
            <div
              onClick={() => setExpandedUserId(isExpanded ? null : entry.user.id)}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '12px', background: '#EFF6FF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 }}>
                  {(entry.user.name || 'U').charAt(0).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {entry.user.name || entry.user.email}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
                    {entry.activeCount} active stages · ~{entry.estDays}d load
                    {entry.overdueCount > 0 ? ` · ${entry.overdueCount} overdue` : ''}
                  </div>
                </div>
              </div>
              <span style={{ fontSize: '11px', fontWeight: 800, padding: '4px 9px', borderRadius: '999px', background: badge.bg, color: badge.color, flexShrink: 0 }}>
                {badge.label}
              </span>
            </div>

            <div style={{ height: '6px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden', marginTop: '10px' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: entry.loadStatus === 'overloaded' ? '#EF4444' : entry.loadStatus === 'heavy' ? '#F59E0B' : '#10B981',
                }}
              />
            </div>

            {entry.busyBlocks.length > 0 && (
              <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {entry.busyBlocks.map((b) => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderRadius: '8px', background: '#FFF7ED', color: '#C2410C', fontSize: '11.5px', fontWeight: 700 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <CalendarOff size={12} /> {b.startDate}{b.endDate !== b.startDate ? ` → ${b.endDate}` : ''}: {b.reason}
                    </span>
                    {(isManager || b.userId === currentUser?.uid) && (
                      <button type="button" onClick={() => handleRemoveBusy(b.id)} style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 2 }}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {isExpanded && (
              <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {entry.stages.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <CheckCircle2 size={13} color="#16A34A" /> No active stages assigned right now.
                  </div>
                ) : (
                  entry.stages.map((st) => (
                    <div
                      key={`${st.deliverableId}_${st.stageKey}`}
                      onClick={() => onSelectDeliverable?.(st.deliverableId)}
                      style={{ padding: '8px 10px', borderRadius: '10px', background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0066CC' }}>{st.clientName}</div>
                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {st.deliverableTitle} · {st.stageLabel}
                        </div>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#475569', flexShrink: 0 }}>Due {st.dueDate}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
