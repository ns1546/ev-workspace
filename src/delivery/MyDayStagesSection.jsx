import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { CheckCircle2, ExternalLink, Layers, Link2, X } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { isUserAdmin } from '../utils/permissions';
import { formatCycle } from './engine';
import { openWorkLink } from './templates';
import { performStageAction } from './deliveryActions';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import MobileExpandableText from '../components/MobileExpandableText';
import MobileBottomSheet from '../components/MobileBottomSheet';

/**
 * MyDayStagesSection — Shows a user's assigned multi-stage deliverables in My Day.
 * - If a user owns all 3 stages of a task, ALL their stages appear grouped together in ONE clean card.
 * - If different users own different stages, completing a stage automatically hands off to the next user.
 */
export default function MyDayStagesSection({
  users = [],
  searchQuery = '',
  selectedMonth = 'all', // 'all' | 'YYYY-MM'
  sortBy = 'priority',
  allowQuickSubmit = false,
  onToast,
  onCountChange,
}) {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const [deliverables, setDeliverables] = useState([]);
  const [activeSubmit, setActiveSubmit] = useState(null); // { deliverable, stage }
  const [workLink, setWorkLink] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const role = (userData?.role || '').toLowerCase();
  const isManager = isUserAdmin(userData) || role === 'manager' || role === 'lead';

  useEffect(() => {
    if (!currentUser?.uid) return undefined;
    const qRef =
      selectedMonth && selectedMonth !== 'all'
        ? query(collection(db, 'deliverables'), where('cycle', '==', selectedMonth))
        : collection(db, 'deliverables');
    const unsub = onSnapshot(
      qRef,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setDeliverables(list);
      },
      () => {}
    );
    return () => unsub();
  }, [currentUser?.uid, selectedMonth]);

  const userNameMap = useMemo(() => {
    const map = {};
    users.forEach((u) => {
      map[u.id] = u.name || u.email || 'Teammate';
    });
    return map;
  }, [users]);

  // Group deliverables where currentUser owns >= 1 pending/active stage
  const myDeliverables = useMemo(() => {
    const uid = currentUser?.uid;
    if (!uid) return [];
    const q = (searchQuery || '').trim().toLowerCase();
    return deliverables
      .filter((d) => {
        if (d.status === 'published' || d.status === 'skipped') return false;
        const ownsStage = (d.stages || []).some(
          (s) => s.ownerId === uid && s.status !== 'done' && s.status !== 'skipped'
        );
        if (!ownsStage) return false;
        if (q) {
          const hay = `${d.clientName || ''} ${d.title || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'client') {
          return String(a.clientName || '').localeCompare(String(b.clientName || ''));
        }
        if (sortBy === 'due_date') {
          return String(a.publishDate || '9999').localeCompare(String(b.publishDate || '9999'));
        }
        if (sortBy === 'oldest') {
          return (a.createdAt || 0) - (b.createdAt || 0);
        }
        if (sortBy === 'newest') {
          return (b.createdAt || 0) - (a.createdAt || 0);
        }
        const aMyActive = (a.stages || []).some((s) => s.key === a.currentStage && s.ownerId === uid) ? 0 : 1;
        const bMyActive = (b.stages || []).some((s) => s.key === b.currentStage && s.ownerId === uid) ? 0 : 1;
        if (aMyActive !== bMyActive) return aMyActive - bMyActive;
        return String(a.publishDate || '9999').localeCompare(String(b.publishDate || '9999'));
      });
  }, [deliverables, currentUser?.uid, searchQuery, sortBy]);

  useEffect(() => {
    onCountChange?.(myDeliverables.length);
  }, [myDeliverables.length, onCountChange]);

  if (myDeliverables.length === 0) return null;

  const handleComplete = async () => {
    if (!activeSubmit || saving) return;
    if (!allowQuickSubmit && !String(notes || '').trim()) {
      onToast?.('Please write submission notes before marking done');
      return;
    }
    setSaving(true);
    try {
      const { deliverable, stage } = activeSubmit;
      const action = stage.needsVerify && !isManager ? 'submit_for_verify' : 'done';
      await performStageAction({
        deliverable,
        stageKey: stage.key,
        action,
        workLink,
        notes,
        byUid: currentUser?.uid,
        byName: userData?.name || 'Team',
        sendNotification,
      });
      setActiveSubmit(null);
      setWorkLink('');
      setNotes('');
      onToast?.(
        action === 'submit_for_verify'
          ? 'Submitted for verification!'
          : 'Stage done — passed to next step!'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: '4px 14px 8px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#7C3AED', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <Layers size={13} /> Client Package Work ({myDeliverables.length})
        </span>
      </div>

      {myDeliverables.map((d) => {
        const uid = currentUser?.uid;
        const myStages = (d.stages || []).filter((s) => s.ownerId === uid);
        const activeStage = (d.stages || []).find((s) => s.key === d.currentStage);
        const isMyTurn = activeStage && activeStage.ownerId === uid && activeStage.status !== 'pending_verify';
        const isWaitingVerify = activeStage && activeStage.ownerId === uid && activeStage.status === 'pending_verify';
        const latestLink = [...(d.stages || [])].reverse().find((s) => s.workLink)?.workLink || '';

        return (
          <div
            key={d.id}
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              padding: '13px 14px',
              boxShadow: '0 2px 8px rgba(15,23,42,0.06)',
              border: isMyTurn ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.06)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{d.clientName}</span>
              <span style={{ fontSize: '11px', fontWeight: 700, color: isMyTurn ? '#0066CC' : '#64748B', background: isMyTurn ? '#EFF6FF' : '#F1F5F9', padding: '2px 8px', borderRadius: '7px' }}>
                {isMyTurn
                  ? (activeStage.dueDate ? `Your Turn · Due ${activeStage.dueDate}` : 'Your Turn · Flexible')
                  : isWaitingVerify
                  ? 'Waiting Admin Verify'
                  : `Waiting on ${activeStage?.ownerId ? userNameMap[activeStage.ownerId] || 'Teammate' : 'Unassigned'}`}
              </span>
            </div>

            <MobileExpandableText
              text={d.title}
              title={d.clientName}
              subtitle={d.publishDate ? `Target ${d.publishDate}` : 'Flexible Schedule'}
              maxLines={2}
              threshold={68}
              fontSize={14.5}
              fontWeight={700}
              color="#0F172A"
            />

            {/* All stages assigned to this user grouped together in one place */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {myStages.map((st, idx) => {
                const isActive = st.key === d.currentStage;
                const isDone = st.status === 'done' || st.status === 'skipped';
                return (
                  <span
                    key={st.key}
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 700,
                      padding: '4px 8px',
                      borderRadius: '8px',
                      background: isDone ? '#DCFCE7' : isActive ? '#EFF6FF' : '#F8FAFC',
                      color: isDone ? '#15803D' : isActive ? '#0066CC' : '#64748B',
                      border: isActive ? '1px solid #BFDBFE' : '1px solid #E2E8F0',
                    }}
                  >
                    {isDone ? '✓ ' : isActive ? '● ' : `${idx + 1}. `}
                    {st.label}
                  </span>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {latestLink && (
                <button
                  type="button"
                  onClick={() => openWorkLink(latestLink)}
                  style={{ padding: '8px 10px', borderRadius: '10px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                >
                  <ExternalLink size={12} /> Link
                </button>
              )}
              {isMyTurn && (
                allowQuickSubmit ? (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          const action = activeStage.needsVerify && !isManager ? 'submit_for_verify' : 'done';
                          await performStageAction({
                            deliverable: d,
                            stageKey: activeStage.key,
                            action,
                            byUid: currentUser?.uid,
                            byName: userData?.name || 'Team',
                            sendNotification,
                          });
                          onToast?.(action === 'submit_for_verify' ? 'Submitted for verification!' : `"${activeStage.label}" Done → Next!`);
                        } finally {
                          setSaving(false);
                        }
                      }}
                      style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                    >
                      <CheckCircle2 size={14} /> Quick Done
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubmit({ deliverable: d, stage: activeStage });
                        setWorkLink(activeStage.workLink || '');
                        setNotes(activeStage.notes || '');
                      }}
                      style={{ padding: '9px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Notes / Link
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubmit({ deliverable: d, stage: activeStage });
                      setWorkLink(activeStage.workLink || '');
                      setNotes(activeStage.notes || '');
                    }}
                    style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                  >
                    <CheckCircle2 size={14} /> Submit Notes &amp; Done
                  </button>
                )
              )}
            </div>
          </div>
        );
      })}

      {/* Stage Submit + Drive Link Bottom Sheet (Native Finger-Drag to Close, No × Button) */}
      <MobileBottomSheet
        open={Boolean(activeSubmit)}
        onClose={() => setActiveSubmit(null)}
        disabled={saving}
        maxWidth="480px"
        maxHeight="85dvh"
        background="#FFFFFF"
        header={
          activeSubmit && (
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{activeSubmit.deliverable.clientName}</div>
              <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>
                {activeSubmit.deliverable.title} · {activeSubmit.stage.label}
              </div>
            </div>
          )
        }
      >
        {activeSubmit && (
          <div style={{ padding: '16px 16px calc(38px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>Google Drive / Work Link</span>
              <button
                type="button"
                onClick={() => openWorkLink('https://drive.google.com')}
                style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: '8px', padding: '5px 9px', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
              >
                <ExternalLink size={12} /> Open Drive
              </button>
            </div>
            <input
              type="url"
              placeholder="Paste Google Drive or file link..."
              value={workLink}
              onChange={(e) => setWorkLink(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
            />
            {workLink.trim() && (
              <button
                type="button"
                onClick={() => openWorkLink(workLink)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><Link2 size={13} /> Test Click Link</span>
                <ExternalLink size={13} />
              </button>
            )}
            <AutoGrowTextarea
              minHeight={56}
              maxHeight={150}
              placeholder="Notes or summary (optional)..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleComplete}
              style={{ width: '100%', padding: '13px', borderRadius: '12px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '14px', fontWeight: 800, cursor: 'pointer' }}
            >
              {saving
                ? 'Saving...'
                : activeSubmit.stage.needsVerify && !isManager
                ? 'Submit for Verification'
                : 'Complete & Pass to Next Step'}
            </button>
          </div>
        )}
      </MobileBottomSheet>
    </div>
  );
}
