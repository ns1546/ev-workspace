import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowRight, Clock, UserCheck, X } from 'lucide-react';
import { replanAfterDelay } from './engine';
import { reassignDeliverableStage, reportStageDelay } from './deliveryActions';

const DELAY_REASONS = [
  'Team member busy',
  'Client didn’t send content',
  'Shoot rescheduled',
  'Editing taking longer',
  'Revision requested',
  'Equipment / Tech issue',
  'Other',
];

export default function DelayReportSheet({
  deliverable,
  stageKey,
  offConfig,
  teamLoad = [],
  isManager = false,
  currentUser,
  userData,
  sendNotification,
  onClose,
  onDone,
}) {
  const [category, setCategory] = useState(DELAY_REASONS[0]);
  const [shiftDays, setShiftDays] = useState(2);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const stage = (deliverable?.stages || []).find((s) => s.key === stageKey);

  const preview = useMemo(() => {
    if (!deliverable || !stageKey) return null;
    return replanAfterDelay(deliverable, stageKey, shiftDays, offConfig);
  }, [deliverable, stageKey, shiftDays, offConfig]);

  // Suggest up to 3 least-loaded, non-busy team members as quick reassign alternatives
  const availableTeammates = useMemo(() => {
    return teamLoad
      .filter((t) => !t.isBusyToday && t.user.id !== stage?.ownerId)
      .sort((a, b) => a.estDays - b.estDays)
      .slice(0, 3);
  }, [teamLoad, stage?.ownerId]);

  if (!deliverable || !stage) return null;

  const handleConfirmDelay = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await reportStageDelay({
        deliverable,
        stageKey,
        shiftDays,
        category,
        reason: note,
        offConfig,
        byUid: currentUser?.uid,
        byName: userData?.name || 'Team',
        sendNotification,
      });
      onDone?.(
        res.pushesPastMonth
          ? `Delayed +${shiftDays}d — Warning: publish moved to ${res.newPublishDate} (next month)`
          : `Re-planned +${shiftDays}d — new publish date ${res.newPublishDate}`
      );
      onClose?.();
    } catch (err) {
      onDone?.('Delay update failed: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

  const handleQuickReassign = async (newOwnerId, name) => {
    if (saving) return;
    setSaving(true);
    try {
      await reassignDeliverableStage(deliverable, stageKey, newOwnerId, sendNotification);
      onDone?.(`Reassigned "${stage.label}" to ${name} (no delay needed!)`);
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.54)',
        backdropFilter: 'blur(4px)',
        zIndex: 10080,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '500px',
          maxHeight: '85dvh',
          background: '#FFFFFF',
          borderRadius: '22px 22px 0 0',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ padding: '12px 16px', borderBottom: '0.5px solid #E5E5EA', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#EA580C', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Report Delay & Auto Re-plan
            </div>
            <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>
              {deliverable.clientName} · {stage.label}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '16px 16px calc(44px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Reason Category Chips */}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748B', marginBottom: '8px' }}>Why is it delayed?</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {DELAY_REASONS.map((r) => {
                const active = category === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setCategory(r)}
                    style={{
                      padding: '7px 11px',
                      borderRadius: '10px',
                      border: active ? '1.5px solid #EA580C' : '1px solid #E2E8F0',
                      background: active ? '#FFF7ED' : '#FFFFFF',
                      color: active ? '#C2410C' : '#334155',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Shift Days Selector */}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748B', marginBottom: '8px' }}>Push schedule forward by (working days)</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {[1, 2, 3, 5, 7].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setShiftDays(d)}
                  style={{
                    flex: 1,
                    padding: '9px 6px',
                    borderRadius: '10px',
                    border: 'none',
                    background: shiftDays === d ? '#0066CC' : '#F1F5F9',
                    color: shiftDays === d ? '#FFFFFF' : '#334155',
                    fontSize: '13px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  +{d}d
                </button>
              ))}
            </div>
          </div>

          {/* Live Re-plan Impact Preview */}
          {preview && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '14px',
                background: preview.pushesPastMonth ? '#FEF2F2' : '#EFF6FF',
                border: preview.pushesPastMonth ? '1px solid #FECACA' : '1px solid #BFDBFE',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 800, color: preview.pushesPastMonth ? '#DC2626' : '#1D4ED8', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                {preview.pushesPastMonth ? <AlertTriangle size={14} /> : <Clock size={14} />}
                {preview.pushesPastMonth
                  ? `Warning: Publish spills into next month (${preview.newPublishDate})`
                  : `Auto Re-plan Preview (stays inside ${deliverable.cycle})`}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                <span>Publish: {deliverable.publishDate}</span>
                <ArrowRight size={14} color="#64748B" />
                <span style={{ color: preview.pushesPastMonth ? '#DC2626' : '#0066CC' }}>{preview.newPublishDate}</span>
              </div>
            </div>
          )}

          {/* Optional Note */}
          <input
            type="text"
            placeholder="Optional details (e.g. Cameraman at outdoor shoot until 5pm)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
          />

          {/* Smart Alternative: Quick Reassign instead of delaying */}
          {isManager && availableTeammates.length > 0 && (
            <div style={{ padding: '12px', borderRadius: '14px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0F172A', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <UserCheck size={13} color="#16A34A" /> Or reassign to available teammate (avoid delay):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {availableTeammates.map((t) => (
                  <button
                    key={t.user.id}
                    type="button"
                    disabled={saving}
                    onClick={() => handleQuickReassign(t.user.id, t.user.name || t.user.email)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #BBF7D0',
                      background: '#F0FDF4',
                      color: '#15803D',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t.user.name || t.user.email} ({t.activeCount} active)
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={handleConfirmDelay}
            style={{
              width: '100%',
              padding: '13px',
              borderRadius: '12px',
              border: 'none',
              background: '#EA580C',
              color: '#FFFFFF',
              fontSize: '14px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {saving ? 'Re-planning...' : `Confirm +${shiftDays}d Delay & Notify Team`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
