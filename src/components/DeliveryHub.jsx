import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  FastForward,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useIsMobile } from '../hooks/useIsMobile';
import { canEditPage, isUserAdmin } from '../utils/permissions';
import {
  computePace,
  computeRisk,
  computeTeamLoad,
  formatCycle,
  formatCycleLabel,
  getNextCycle,
  getPrevCycle,
  summarizeDelayReasons,
  toDateStr,
} from '../delivery/engine';
import DelayReportSheet from '../delivery/DelayReportSheet';
import TeamLoadPanel from '../delivery/TeamLoadPanel';
import ClientRoadmapPanel from '../delivery/ClientRoadmapPanel';
import IdeaVaultPanel from '../delivery/IdeaVaultPanel';
import AutoGrowTextarea from './AutoGrowTextarea';
import MobileExpandableText from './MobileExpandableText';
import {
  DEFAULT_OFF_CONFIG,
  DEFAULT_PIPELINE_TEMPLATES,
  openWorkLink,
} from '../delivery/templates';
import {
  createAddOnDeliverable,
  deleteDeliverable,
  generateMonthlyCycle,
  loadDeliveryConfig,
  performStageAction,
  reassignDeliverableStage,
  renameDeliverable,
  rewindDeliverableToStage,
  saveDeliveryConfig,
  skipDeliverable,
  updateDeliverableStageFields,
} from '../delivery/deliveryActions';

const WEEKDAYS = [
  { day: 0, short: 'Sun' },
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
];

function getDueBadge(dueDate, nowStr) {
  if (!dueDate) return { label: 'No date', color: '#64748B', bg: '#F1F5F9' };
  const diffDays = Math.round(
    (new Date(`${dueDate}T12:00:00`).getTime() - new Date(`${nowStr}T12:00:00`).getTime()) / 86400000
  );
  if (diffDays < 0) return { label: `${Math.abs(diffDays)}d overdue`, color: '#DC2626', bg: '#FEF2F2' };
  if (diffDays === 0) return { label: 'Due today', color: '#EA580C', bg: '#FFF7ED' };
  if (diffDays === 1) return { label: 'Due tomorrow', color: '#D97706', bg: '#FFFBEB' };
  return { label: `In ${diffDays}d · ${dueDate.slice(5)}`, color: '#475569', bg: '#F1F5F9' };
}

function getPaceBadge(status) {
  switch (status) {
    case 'complete':
      return { label: 'Complete', color: '#15803D', bg: '#DCFCE7' };
    case 'critical':
      return { label: 'Critical', color: '#DC2626', bg: '#FEF2F2' };
    case 'at_risk':
      return { label: 'At Risk', color: '#D97706', bg: '#FFFBEB' };
    default:
      return { label: 'On Track', color: '#0066CC', bg: '#EFF6FF' };
  }
}

export default function DeliveryHub({ embedded = false, initialTab = 'today', lockedClientId = null }) {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const isMobile = useIsMobile();

  const role = (userData?.role || '').toLowerCase();
  const isAdmin = isUserAdmin(userData);
  const isManager = isAdmin || role === 'manager' || role === 'lead';
  // Admin can grant regular employees full-client visibility via delivery.edit permission
  const canViewAllClients = isManager || canEditPage(userData, 'delivery');

  const [cycle, setCycle] = useState(() => formatCycle(new Date()));
  const [activeTab, setActiveTab] = useState(initialTab); // today | clients | pipeline | team | roadmaps | ideas | gap

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);
  const [deliverables, setDeliverables] = useState([]);
  const [clients, setClients] = useState([]);
  const [users, setUsers] = useState([]);
  const [offConfig, setOffConfig] = useState(DEFAULT_OFF_CONFIG);
  const [syncing, setSyncing] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Filters
  const [pipelineClientFilter, setPipelineClientFilter] = useState('all');
  const [pipelineOwnerFilter, setPipelineOwnerFilter] = useState('all');

  // Modals / Bottom Sheets
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [activeModalDeliv, setActiveModalDeliv] = useState(null); // deliverable being inspected/submitted
  const [delayTarget, setDelayTarget] = useState(null); // { deliverable, stageKey }
  const [workLinkInput, setWorkLinkInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Add-On Modal
  const [addOnOpen, setAddOnOpen] = useState(false);
  const [addOnForm, setAddOnForm] = useState({
    clientId: '',
    title: '',
    templateId: 'graphic',
    publishDate: toDateStr(new Date()),
    isAddOn: true,
  });

  // Admin Off-Day Modal
  const [offDayOpen, setOffDayOpen] = useState(false);
  const [newOffDate, setNewOffDate] = useState(toDateStr(new Date()));
  const [newOffType, setNewOffType] = useState('full'); // full | partial | working
  const [newOffHours, setNewOffHours] = useState('3');
  const [newOffNote, setNewOffNote] = useState('');

  // Swipe-to-close state for bottom sheets
  const [sheetTouchY, setSheetTouchY] = useState(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3200);
  };

  useEffect(() => {
    loadDeliveryConfig().then(setOffConfig).catch(() => {});
  }, []);

  useEffect(() => {
    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setClients(list);
    });
    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setUsers(list);
    });
    return () => {
      unsubClients();
      unsubUsers();
    };
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', cycle)),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setDeliverables(list);
      }
    );
    return () => unsub();
  }, [cycle]);

  // Keep activeModalDeliv fresh if Firestore updates while open
  useEffect(() => {
    if (!activeModalDeliv?.id) return;
    const fresh = deliverables.find((d) => d.id === activeModalDeliv.id);
    if (fresh) setActiveModalDeliv(fresh);
  }, [deliverables, activeModalDeliv?.id]);

  const now = useMemo(() => new Date(), []);
  const nowStr = useMemo(() => toDateStr(now), [now]);

  const userNameMap = useMemo(() => {
    const map = {};
    users.forEach((u) => {
      map[u.id] = u.name || u.email || 'Team';
    });
    return map;
  }, [users]);

  // Scope deliverables based on Admin/Manager vs Employee permission (plus optional lockedClientId)
  const visibleDeliverables = useMemo(() => {
    const base = lockedClientId
      ? deliverables.filter((d) => d.clientId === lockedClientId)
      : deliverables;
    if (canViewAllClients) return base;
    const uid = currentUser?.uid;
    if (!uid) return [];
    return base.filter((d) =>
      (d.stages || []).some((s) => s.ownerId === uid)
    );
  }, [deliverables, canViewAllClients, currentUser?.uid, lockedClientId]);

  // Overall month pace
  const overallPace = useMemo(
    () => computePace(visibleDeliverables, cycle, now, offConfig),
    [visibleDeliverables, cycle, now, offConfig]
  );

  // Team workload & delay root-cause analytics (Phase 2)
  const teamLoad = useMemo(
    () => computeTeamLoad(deliverables, users, offConfig.busyBlocks || [], now),
    [deliverables, users, offConfig.busyBlocks, now]
  );

  const delaySummary = useMemo(
    () => summarizeDelayReasons(visibleDeliverables),
    [visibleDeliverables]
  );

  // Urgent action items for "Today" tab
  const actionItems = useMemo(() => {
    const list = [];
    visibleDeliverables.forEach((d) => {
      if (d.status === 'published' || d.status === 'skipped') return;
      const activeStage =
        (d.stages || []).find((s) => s.key === d.currentStage) ||
        (d.stages || []).find((s) => s.status === 'active' || s.status === 'pending_verify');
      if (!activeStage) return;
      if (!canViewAllClients && activeStage.ownerId !== currentUser?.uid) return;

      const risk = computeRisk(d, now);
      const isPendingVerify = activeStage.status === 'pending_verify';
      let urgency = 3;
      if (isPendingVerify && isManager) urgency = 0;
      else if (risk === 'late') urgency = 1;
      else if (risk === 'at_risk') urgency = 2;

      list.push({
        deliverable: d,
        stage: activeStage,
        risk,
        isPendingVerify,
        urgency,
      });
    });

    list.sort((a, b) => {
      if (a.urgency !== b.urgency) return a.urgency - b.urgency;
      return String(a.stage.dueDate || '9999').localeCompare(String(b.stage.dueDate || '9999'));
    });
    return list;
  }, [visibleDeliverables, canViewAllClients, currentUser?.uid, isManager, now]);

  // Per-client health summary
  const clientSummaries = useMemo(() => {
    const activeClients = clients.filter((c) => c.status !== 'Closed');
    return activeClients
      .map((client) => {
        const items = visibleDeliverables.filter((d) => d.clientId === client.id);
        const pace = computePace(items, cycle, now, offConfig);
        const byService = {};
        items.forEach((d) => {
          if (d.status === 'skipped') return;
          const k = d.serviceName || 'Deliverable';
          if (!byService[k]) byService[k] = { total: 0, done: 0 };
          byService[k].total++;
          if (d.status === 'published') byService[k].done++;
        });
        const nextDue = items
          .filter((d) => d.status !== 'published' && d.status !== 'skipped' && d.publishDate)
          .sort((a, b) => a.publishDate.localeCompare(b.publishDate))[0]?.publishDate;
        return { client, items, pace, byService, nextDue };
      })
      .sort((a, b) => {
        const rank = { critical: 0, at_risk: 1, on_track: 2, complete: 3 };
        if (rank[a.pace.status] !== rank[b.pace.status]) {
          return rank[a.pace.status] - rank[b.pace.status];
        }
        return b.pace.remaining - a.pace.remaining;
      });
  }, [clients, visibleDeliverables, cycle, now, offConfig]);

  // Pipeline grouping
  const pipelineGroups = useMemo(() => {
    const filtered = visibleDeliverables.filter((d) => {
      if (d.status === 'skipped') return false;
      if (pipelineClientFilter !== 'all' && d.clientId !== pipelineClientFilter) return false;
      if (pipelineOwnerFilter !== 'all') {
        const activeSt = (d.stages || []).find((s) => s.key === d.currentStage);
        if (activeSt?.ownerId !== pipelineOwnerFilter) return false;
      }
      return true;
    });

    const buckets = [
      { key: 'plan', label: 'Brief / Script / Plan', items: [] },
      { key: 'shoot', label: 'Shoot / Setup', items: [] },
      { key: 'edit', label: 'Design / Edit / Execute', items: [] },
      { key: 'review', label: 'Verify & Review', items: [] },
      { key: 'publish', label: 'Ready to Publish', items: [] },
      { key: 'published', label: 'Published', items: [] },
    ];

    filtered.forEach((d) => {
      if (d.status === 'published') {
        buckets[5].items.push(d);
        return;
      }
      const stKey = d.currentStage || '';
      const activeSt = (d.stages || []).find((s) => s.key === stKey);
      if (activeSt?.status === 'pending_verify' || /review|report/.test(stKey)) {
        buckets[3].items.push(d);
      } else if (/script|brief|write|plan/.test(stKey)) {
        buckets[0].items.push(d);
      } else if (/shoot|setup/.test(stKey)) {
        buckets[1].items.push(d);
      } else if (/edit|design|execute/.test(stKey)) {
        buckets[2].items.push(d);
      } else {
        buckets[4].items.push(d);
      }
    });
    return buckets;
  }, [visibleDeliverables, pipelineClientFilter, pipelineOwnerFilter]);

  const handleSyncCycle = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const created = await generateMonthlyCycle(cycle, { offConfig });
      showToast(
        created > 0
          ? `Generated ${created} deliverables for ${formatCycleLabel(cycle)}`
          : `All ${formatCycleLabel(cycle)} deliverables are already up to date`
      );
    } catch (err) {
      showToast('Sync error: ' + (err?.message || 'Failed'));
    } finally {
      setSyncing(false);
    }
  };

  const openDeliverableModal = (deliv) => {
    const activeStage = (deliv.stages || []).find((s) => s.key === deliv.currentStage);
    setActiveModalDeliv(deliv);
    setWorkLinkInput(activeStage?.workLink || '');
    setNotesInput(activeStage?.notes || '');
    setFeedbackInput('');
    setEditingTitle(false);
    setTitleDraft(deliv.title || '');
  };

  const handleStageAction = async (deliv, stageKey, action) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await performStageAction({
        deliverable: deliv,
        stageKey,
        action,
        workLink: workLinkInput,
        notes: notesInput,
        reason: notesInput || 'Skipped',
        feedback: feedbackInput || 'Please revise and re-submit',
        byUid: currentUser?.uid,
        byName: userData?.name || 'Team',
        sendNotification,
      });
      setWorkLinkInput('');
      setNotesInput('');
      setFeedbackInput('');
      showToast(
        action === 'skip'
          ? 'Stage skipped — moved to next step'
          : action === 'submit_for_verify'
          ? 'Submitted for verification'
          : action === 'verify_approve'
          ? 'Verified & advanced!'
          : action === 'request_changes'
          ? 'Sent back for changes'
          : 'Stage completed!'
      );
    } catch (err) {
      showToast('Error: ' + (err?.message || 'Update failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAddOn = async (e) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === addOnForm.clientId);
    if (!client || !addOnForm.title.trim()) return;
    setSubmitting(true);
    try {
      await createAddOnDeliverable({
        client,
        title: addOnForm.title.trim(),
        serviceName: addOnForm.title.trim(),
        templateId: addOnForm.templateId,
        cycle,
        publishDate: addOnForm.publishDate,
        isAddOn: addOnForm.isAddOn,
        offConfig,
        createdBy: currentUser?.uid,
      });
      setAddOnOpen(false);
      setAddOnForm({
        clientId: '',
        title: '',
        templateId: 'graphic',
        publishDate: toDateStr(new Date()),
        isAddOn: true,
      });
      showToast(`Added "${addOnForm.title.trim()}" for ${client.name}`);
    } catch (err) {
      showToast('Failed to add: ' + (err?.message || 'Error'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleWeeklyOffDay = async (dayNum) => {
    const exists = (offConfig.weeklyOffDays || []).includes(dayNum);
    const nextWeekly = exists
      ? offConfig.weeklyOffDays.filter((d) => d !== dayNum)
      : [...(offConfig.weeklyOffDays || []), dayNum];
    const nextCfg = { ...offConfig, weeklyOffDays: nextWeekly };
    setOffConfig(nextCfg);
    await saveDeliveryConfig(nextCfg, userData?.name || 'Admin');
  };

  const addCustomOffDate = async () => {
    if (!newOffDate) return;
    const entry = {
      date: newOffDate,
      type: newOffType,
      hoursOff: newOffType === 'partial' ? parseFloat(newOffHours) || 2 : 0,
      note: newOffNote.trim(),
    };
    const filtered = (offConfig.customOffDates || []).filter((c) => c.date !== newOffDate);
    const nextCfg = { ...offConfig, customOffDates: [entry, ...filtered].slice(0, 40) };
    setOffConfig(nextCfg);
    await saveDeliveryConfig(nextCfg, userData?.name || 'Admin');
    setNewOffNote('');
    showToast(`Saved ${newOffDate} (${newOffType})`);
  };

  const removeCustomOffDate = async (dateStr) => {
    const nextCfg = {
      ...offConfig,
      customOffDates: (offConfig.customOffDates || []).filter((c) => c.date !== dateStr),
    };
    setOffConfig(nextCfg);
    await saveDeliveryConfig(nextCfg, userData?.name || 'Admin');
  };

  const selectedClientSummary = useMemo(
    () => clientSummaries.find((s) => s.client.id === selectedClientId) || null,
    [clientSummaries, selectedClientId]
  );

  const tabs = canViewAllClients
    ? [
        { key: 'today', label: `Today (${actionItems.length})` },
        { key: 'clients', label: `Clients (${clientSummaries.length})` },
        { key: 'pipeline', label: 'Pipeline' },
        { key: 'team', label: 'Team Load' },
        { key: 'roadmaps', label: 'Roadmaps' },
        { key: 'ideas', label: 'Idea Vault' },
        { key: 'gap', label: 'Gap Report' },
      ]
    : [
        { key: 'today', label: `My Stages (${actionItems.length})` },
        { key: 'pipeline', label: 'Pipeline' },
        { key: 'team', label: 'My Availability' },
        { key: 'ideas', label: 'Idea Vault' },
      ];

  const paceBadge = getPaceBadge(overallPace.status);

  const showCycleBar = !embedded || ['today', 'clients', 'pipeline', 'gap'].includes(activeTab);
  const showPulseStrip = !embedded || ['today', 'clients', 'gap'].includes(activeTab);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: embedded ? 'auto' : '100%',
        minHeight: 0,
        overflow: embedded ? 'visible' : 'hidden',
        background: isMobile ? '#F2F2F7' : 'transparent',
      }}
    >
      {/* Compact Top Bar: Month Cycle + Admin Controls (hidden on Roadmaps/Ideas/Team when embedded) */}
      {(showCycleBar || !embedded || toastMsg) && (
        <div
          style={{
            padding: embedded ? '4px 12px 6px' : (isMobile ? '8px 14px 6px' : '4px 0 12px'),
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            flexShrink: 0,
            background: isMobile ? '#F2F2F7' : 'transparent',
          }}
        >
          {showCycleBar && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => setCycle(getPrevCycle(cycle))}
                  aria-label="Previous month"
                  style={{ width: 28, height: 28, borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <ChevronLeft size={15} />
                </button>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', minWidth: '106px', textAlign: 'center' }}>
                  {formatCycleLabel(cycle)}
                </div>
                <button
                  type="button"
                  onClick={() => setCycle(getNextCycle(cycle))}
                  aria-label="Next month"
                  style={{ width: 28, height: 28, borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <ChevronRight size={15} />
                </button>
              </div>

              {canViewAllClients && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setOffDayOpen(true)}
                      title="Off-Days"
                      style={{ height: 28, padding: '0 8px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#334155', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                    >
                      <Calendar size={12} /> Off
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSyncCycle}
                    disabled={syncing}
                    title="Sync Month"
                    style={{ height: 28, padding: '0 8px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#0066CC', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                  >
                    <RefreshCw size={12} className={syncing ? 'spin' : ''} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent('open-give-work', {
                          detail: {
                            mode: 'steps',
                            clientId: lockedClientId || clients.find((c) => c.status !== 'Closed')?.id || '',
                          },
                        })
                      );
                    }}
                    style={{ height: 28, padding: '0 9px', borderRadius: 8, border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                  >
                    <Plus size={13} /> Give Work
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Only show internal pill tabs when NOT embedded inside EvoBoard (zero duplicate nav!) */}
          {!embedded && (
            <div
              style={{
                display: 'flex',
                gap: '6px',
                overflowX: 'auto',
                WebkitOverflowScrolling: 'touch',
                paddingBottom: '2px',
                scrollbarWidth: 'none',
              }}
            >
              {tabs.map((t) => {
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    style={{
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                      padding: '7px 12px',
                      borderRadius: '10px',
                      border: active ? '1px solid #0066CC' : '1px solid rgba(15,23,42,0.08)',
                      background: active ? '#0066CC' : '#FFFFFF',
                      color: active ? '#FFFFFF' : '#334155',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}

          {toastMsg && (
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#0F172A', color: '#FFFFFF', fontSize: '12px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '7px' }}>
              <Sparkles size={13} color="#38BDF8" />
              <span>{toastMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Scrollable Body */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: embedded ? 'visible' : 'auto',
          WebkitOverflowScrolling: 'touch',
          padding: embedded ? '4px 12px 24px' : (isMobile ? '4px 14px 96px' : '4px 0 36px'),
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {/* Ultra-Compact Month Pulse Strip */}
        {showPulseStrip && (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '9px 12px',
              boxShadow: '0 1px 3px rgba(15,23,42,0.05)',
              border: '1px solid rgba(15,23,42,0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0F172A' }}>
                {overallPace.published}/{overallPace.committed} Delivered ({overallPace.percentDone}%)
                {overallPace.lateCount > 0 && (
                  <span style={{ color: '#DC2626', marginLeft: '6px' }}>· {overallPace.lateCount} late</span>
                )}
              </span>
              <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: paceBadge.bg, color: paceBadge.color }}>
                {paceBadge.label} · {overallPace.workingDaysLeft}d left
              </span>
            </div>
            <div style={{ height: '5px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${overallPace.percentDone}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background:
                    overallPace.status === 'critical'
                      ? '#EF4444'
                      : overallPace.status === 'at_risk'
                      ? '#F59E0B'
                      : '#10B981',
                }}
              />
            </div>
          </div>
        )}

        {/* TAB 1: TODAY / COMMAND CENTER */}
        {activeTab === 'today' && (
          <>
            {actionItems.length === 0 ? (
              <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '36px 20px', textAlign: 'center', boxShadow: '0 1px 4px rgba(15,23,42,0.05)' }}>
                <CheckCircle2 size={38} color="#34C759" style={{ marginBottom: '10px' }} />
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>No pending stages right now</div>
                <div style={{ fontSize: '13px', color: '#64748B', marginTop: '4px' }}>
                  {canViewAllClients
                    ? 'Tap "Sync" to generate deliverables from client packages, or "+ Add-On" to add extra work.'
                    : 'All your assigned production stages are complete.'}
                </div>
              </div>
            ) : (
              actionItems.map(({ deliverable, stage, isPendingVerify }) => {
                const due = getDueBadge(stage.dueDate, nowStr);
                const ownerName = stage.ownerId ? userNameMap[stage.ownerId] || 'Assigned' : 'Unassigned';
                const latestLink =
                  stage.workLink ||
                  [...(deliverable.stages || [])].reverse().find((s) => s.workLink)?.workLink ||
                  '';

                return (
                  <div
                    key={`${deliverable.id}_${stage.key}`}
                    onClick={() => openDeliverableModal(deliverable)}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      padding: '14px',
                      boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
                      border: isPendingVerify
                        ? '1.5px solid #8B5CF6'
                        : due.color === '#DC2626'
                        ? '1.5px solid rgba(220,38,38,0.28)'
                        : '1px solid rgba(15,23,42,0.05)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {deliverable.clientName}
                        </span>
                        {deliverable.isAddOn ? (
                          <span style={{ fontSize: '10px', fontWeight: 800, color: '#EA580C', background: '#FFF7ED', border: '1px solid #FED7AA', padding: '2px 7px', borderRadius: '999px', flexShrink: 0 }}>
                            ⚡ Extra
                          </span>
                        ) : (
                          <span style={{ fontSize: '10px', fontWeight: 800, color: '#0066CC', background: '#EFF6FF', padding: '2px 7px', borderRadius: '999px', flexShrink: 0 }}>
                            📦 Package
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: due.color, background: due.bg, padding: '3px 8px', borderRadius: '8px', flexShrink: 0 }}>
                        {due.label}
                      </span>
                    </div>

                    <div style={{ marginBottom: '8px' }}>
                      <MobileExpandableText
                        text={deliverable.title}
                        title={deliverable.clientName}
                        subtitle={`${stage.label} · Due ${stage.dueDate}`}
                        maxLines={2}
                        threshold={68}
                        fontSize={15}
                        fontWeight={700}
                        color="#0F172A"
                      />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: isPendingVerify ? '#6D28D9' : '#0F172A', background: isPendingVerify ? '#EDE9FE' : '#F1F5F9', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {isPendingVerify ? <ShieldCheck size={12} /> : <Layers size={12} />}
                        {stage.label}{isPendingVerify ? ' · Needs Verify' : ''}
                      </span>
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#475569', background: '#F8FAFC', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <User size={11} /> {ownerName}
                      </span>
                      {latestLink && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openWorkLink(latestLink);
                          }}
                          style={{ fontSize: '11.5px', fontWeight: 700, color: '#0066CC', background: '#EFF6FF', border: 'none', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                        >
                          <ExternalLink size={11} /> Open Link
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeliverableModal(deliverable);
                        }}
                        style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: 'none', background: isPendingVerify && isManager ? '#7C3AED' : '#0066CC', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {isPendingVerify && isManager
                          ? 'Verify / Review'
                          : stage.needsVerify && !isManager
                          ? 'Submit + Drive Link'
                          : 'Done + Drive Link'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDelayTarget({ deliverable, stageKey: stage.key });
                        }}
                        style={{ padding: '9px 11px', borderRadius: '10px', border: '1px solid #FED7AA', background: '#FFF7ED', color: '#C2410C', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Delay
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStageAction(deliverable, stage.key, 'skip');
                        }}
                        style={{ padding: '9px 11px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <FastForward size={13} /> Skip
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {/* TAB 2: CLIENTS HEALTH GRID */}
        {activeTab === 'clients' && canViewAllClients && (
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(320px, 1fr))', gap: '12px' }}>
            {clientSummaries.map(({ client, pace, byService, nextDue }) => {
              const badge = getPaceBadge(pace.status);
              return (
                <div
                  key={client.id}
                  onClick={() => setSelectedClientId(client.id)}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '15px',
                    boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
                    border: '1px solid rgba(15,23,42,0.05)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '10px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {client.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
                        {pace.published}/{pace.committed} delivered
                        {pace.addOnCount > 0 ? ` · ${pace.addOnCount} add-on` : ''}
                      </div>
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 9px', borderRadius: '999px', background: badge.bg, color: badge.color, flexShrink: 0 }}>
                      {badge.label}
                    </span>
                  </div>

                  <div style={{ height: '6px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden', marginBottom: '10px' }}>
                    <div
                      style={{
                        width: `${pace.percentDone}%`,
                        height: '100%',
                        background: pace.status === 'critical' ? '#EF4444' : pace.status === 'at_risk' ? '#F59E0B' : '#10B981',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {Object.entries(byService).length === 0 ? (
                      <span style={{ fontSize: '12px', color: '#94A3B8' }}>No services scheduled this month</span>
                    ) : (
                      Object.entries(byService).map(([svcName, counts]) => (
                        <span key={svcName} style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155', background: '#F1F5F9', padding: '3px 8px', borderRadius: '7px' }}>
                          {svcName}: {counts.done}/{counts.total}
                        </span>
                      ))
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: '#64748B', fontWeight: 600 }}>
                    <span>{nextDue ? `Next due: ${nextDue}` : pace.committed > 0 ? 'All done this month' : 'Tap to add work'}</span>
                    <span style={{ color: '#0066CC', fontWeight: 700 }}>Open ›</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: PIPELINE BY STAGE */}
        {activeTab === 'pipeline' && (
          <>
            {canViewAllClients && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <select
                  value={pipelineClientFilter}
                  onChange={(e) => setPipelineClientFilter(e.target.value)}
                  style={{ flex: 1, minWidth: '140px', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#FFFFFF', fontSize: '13px', fontWeight: 600 }}
                >
                  <option value="all">All Clients</option>
                  {clients.filter((c) => c.status !== 'Closed').map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={pipelineOwnerFilter}
                  onChange={(e) => setPipelineOwnerFilter(e.target.value)}
                  style={{ flex: 1, minWidth: '140px', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#FFFFFF', fontSize: '13px', fontWeight: 600 }}
                >
                  <option value="all">All Team</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name || u.email}</option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {pipelineGroups.map((group) => (
                <div key={group.key} style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>{group.label}</span>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', background: group.items.length > 0 ? '#EFF6FF' : '#F1F5F9', color: group.items.length > 0 ? '#0066CC' : '#94A3B8' }}>
                      {group.items.length}
                    </span>
                  </div>
                  {group.items.length === 0 ? (
                    <div style={{ fontSize: '12.5px', color: '#94A3B8' }}>None in this stage</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {group.items.map((d) => {
                        const st = (d.stages || []).find((s) => s.key === d.currentStage);
                        const due = getDueBadge(st?.dueDate || d.publishDate, nowStr);
                        return (
                          <div
                            key={d.id}
                            onClick={() => openDeliverableModal(d)}
                            style={{ padding: '10px 12px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '11px', fontWeight: 700, color: '#0066CC' }}>{d.clientName}</div>
                              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.title}
                              </div>
                            </div>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: d.status === 'published' ? '#15803D' : due.color, background: d.status === 'published' ? '#DCFCE7' : due.bg, padding: '3px 8px', borderRadius: '7px', flexShrink: 0 }}>
                              {d.status === 'published' ? 'Published' : due.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {/* TAB 4: TEAM LOAD & BUSY AVAILABILITY */}
        {activeTab === 'team' && (
          <TeamLoadPanel
            teamLoad={canViewAllClients ? teamLoad : teamLoad.filter((t) => t.user.id === currentUser?.uid)}
            users={users}
            offConfig={offConfig}
            onConfigChange={setOffConfig}
            isManager={isManager}
            currentUser={currentUser}
            userData={userData}
            onSelectDeliverable={(id) => {
              const found = deliverables.find((d) => d.id === id);
              if (found) openDeliverableModal(found);
            }}
          />
        )}

        {/* TAB 5: CLIENT ROADMAPS */}
        {activeTab === 'roadmaps' && canViewAllClients && (
          <ClientRoadmapPanel
            clients={clients}
            deliverables={deliverables}
            cycle={cycle}
            offConfig={offConfig}
            isManager={isManager}
            currentUser={currentUser}
            userData={userData}
            onToast={showToast}
          />
        )}

        {/* TAB 5.5: IDEA VAULT */}
        {activeTab === 'ideas' && (
          <IdeaVaultPanel
            clients={clients}
            cycle={cycle}
            offConfig={offConfig}
            currentUser={currentUser}
            userData={userData}
            isManager={isManager}
            onToast={showToast}
          />
        )}

        {/* TAB 6: MONTH-END GAP REPORT */}
        {activeTab === 'gap' && canViewAllClients && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F172A', marginBottom: '4px' }}>
                Month-End Gap Report — {formatCycleLabel(cycle)}
              </div>
              <div style={{ fontSize: '12.5px', color: '#64748B' }}>
                {overallPace.workingDaysLeft} working days left · {overallPace.remaining} deliverables still owed across clients.
              </div>
            </div>

            {delaySummary.totalDelays > 0 && (
              <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)' }}>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#C2410C', marginBottom: '8px' }}>
                  Delay Root-Causes ({delaySummary.totalDelays} delays · +{delaySummary.totalShiftDays}d shifted)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {delaySummary.breakdown.map((b) => (
                    <span key={b.category} style={{ fontSize: '11.5px', fontWeight: 700, background: '#FFF7ED', color: '#C2410C', padding: '4px 9px', borderRadius: '8px' }}>
                      {b.category}: {b.count} ({b.percent}%)
                    </span>
                  ))}
                </div>
              </div>
            )}

            {clientSummaries
              .filter((s) => s.pace.committed > 0)
              .map(({ client, items, pace }) => {
                const skipped = items.filter((i) => i.status === 'skipped');
                const pending = items.filter((i) => i.status !== 'published' && i.status !== 'skipped');
                return (
                  <div
                    key={client.id}
                    onClick={() => setSelectedClientId(client.id)}
                    style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>{client.name}</span>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: pace.remaining > 0 ? '#DC2626' : '#15803D' }}>
                        {pace.remaining > 0 ? `${pace.remaining} owed` : '100% Fulfilled'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12.5px', color: '#475569', marginBottom: pending.length > 0 ? '8px' : 0 }}>
                      Delivered: <strong>{pace.published}/{pace.committed}</strong> · Add-ons: <strong>{pace.addOnCount}</strong> · Skipped: <strong>{skipped.length}</strong>
                    </div>
                    {pending.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {pending.slice(0, 5).map((p) => (
                          <span key={p.id} style={{ fontSize: '11px', fontWeight: 600, background: '#FEF2F2', color: '#B91C1C', padding: '3px 8px', borderRadius: '6px' }}>
                            {p.title}
                          </span>
                        ))}
                        {pending.length > 5 && (
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>+{pending.length - 5} more</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>

      {/* CLIENT MONTH DETAIL BOTTOM SHEET */}
      {selectedClientSummary && createPortal(
        <div
          onClick={() => setSelectedClientId(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(3px)', zIndex: 10050, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '560px', maxHeight: '85dvh', background: '#F2F2F7', borderRadius: '22px 22px 0 0', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <div
              onTouchStart={(e) => setSheetTouchY(e.touches?.[0]?.clientY ?? null)}
              onTouchEnd={(e) => {
                const endY = e.changedTouches?.[0]?.clientY;
                if (sheetTouchY != null && endY != null && endY - sheetTouchY > 70) setSelectedClientId(null);
                setSheetTouchY(null);
              }}
              style={{ background: '#FFFFFF', padding: '10px 16px 14px', borderBottom: '0.5px solid #E5E5EA', flexShrink: 0 }}
            >
              <div style={{ width: '38px', height: '4px', borderRadius: '999px', background: '#CBD5E1', margin: '0 auto 10px' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>{selectedClientSummary.client.name}</div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
                    {formatCycleLabel(cycle)} · {selectedClientSummary.pace.published}/{selectedClientSummary.pace.committed} delivered
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setAddOnForm((p) => ({ ...p, clientId: selectedClientSummary.client.id }));
                      setAddOnOpen(true);
                    }}
                    style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: '8px', padding: '6px 10px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    + Add-On
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedClientId(null)}
                    style={{ background: '#F1F5F9', color: '#007AFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '14px 14px calc(40px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {selectedClientSummary.items.length === 0 ? (
                <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px', textAlign: 'center', color: '#64748B', fontSize: '13.5px' }}>
                  No deliverables for this client in {formatCycleLabel(cycle)}.
                </div>
              ) : (
                selectedClientSummary.items.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => openDeliverableModal(d)}
                    style={{ background: '#FFFFFF', borderRadius: '14px', padding: '13px 14px', boxShadow: '0 1px 3px rgba(15,23,42,0.05)', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: d.status === 'skipped' ? '#94A3B8' : '#0F172A', textDecoration: d.status === 'skipped' ? 'line-through' : 'none' }}>
                        {d.title}
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: d.status === 'published' ? '#15803D' : '#475569', background: d.status === 'published' ? '#DCFCE7' : '#F1F5F9', padding: '2px 8px', borderRadius: '6px' }}>
                        {d.status === 'published' ? 'Published' : d.status === 'skipped' ? 'Skipped' : d.publishDate}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {(d.stages || []).map((st) => (
                        <span
                          key={st.key}
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background:
                              st.status === 'done'
                                ? '#DCFCE7'
                                : st.status === 'skipped'
                                ? '#F1F5F9'
                                : st.status === 'pending_verify'
                                ? '#EDE9FE'
                                : st.status === 'active'
                                ? '#EFF6FF'
                                : '#F8FAFC',
                            color:
                              st.status === 'done'
                                ? '#15803D'
                                : st.status === 'skipped'
                                ? '#94A3B8'
                                : st.status === 'pending_verify'
                                ? '#6D28D9'
                                : st.status === 'active'
                                ? '#0066CC'
                                : '#94A3B8',
                          }}
                        >
                          {st.status === 'done' ? '✓ ' : st.status === 'skipped' ? '↷ ' : ''}
                          {st.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* DELIVERABLE STAGE WORK / SUBMIT / VERIFY / DRIVE LINK MODAL */}
      {activeModalDeliv && createPortal(
        <div
          onClick={() => setActiveModalDeliv(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', backdropFilter: 'blur(4px)', zIndex: 10060, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '520px', maxHeight: '85dvh', background: '#FFFFFF', borderRadius: '22px 22px 0 0', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <div
              onTouchStart={(e) => setSheetTouchY(e.touches?.[0]?.clientY ?? null)}
              onTouchEnd={(e) => {
                const endY = e.changedTouches?.[0]?.clientY;
                if (sheetTouchY != null && endY != null && endY - sheetTouchY > 70) setActiveModalDeliv(null);
                setSheetTouchY(null);
              }}
              style={{ padding: '10px 16px 12px', borderBottom: '0.5px solid #E5E5EA', flexShrink: 0 }}
            >
              <div style={{ width: '38px', height: '4px', borderRadius: '999px', background: '#CBD5E1', margin: '0 auto 8px' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{activeModalDeliv.clientName}</div>
                  {editingTitle && isManager ? (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                      <input
                        type="text"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter' && titleDraft.trim()) {
                            await renameDeliverable(activeModalDeliv, titleDraft);
                            setEditingTitle(false);
                            showToast('Task name updated & synced to EvoBoard');
                          }
                        }}
                        style={{ flex: 1, padding: '6px 9px', borderRadius: '8px', border: '1.5px solid #0066CC', fontSize: '14px', fontWeight: 700, minWidth: 0 }}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!titleDraft.trim()) return;
                          await renameDeliverable(activeModalDeliv, titleDraft);
                          setEditingTitle(false);
                          showToast('Task name updated & synced to EvoBoard');
                        }}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: 'none', background: '#0066CC', color: '#FFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {activeModalDeliv.title}
                      </div>
                      {isManager && (
                        <button
                          type="button"
                          onClick={() => {
                            setTitleDraft(activeModalDeliv.title || '');
                            setEditingTitle(true);
                          }}
                          title="Rename task"
                          style={{ background: '#EFF6FF', border: 'none', color: '#0066CC', borderRadius: '7px', padding: '4px 6px', display: 'inline-flex', alignItems: 'center', cursor: 'pointer', flexShrink: 0 }}
                        >
                          <Edit3 size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModalDeliv(null)}
                  style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '16px 16px calc(44px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Stage Timeline with Clickable Drive Links */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(activeModalDeliv.stages || []).map((st) => {
                  const isCurrent = st.key === activeModalDeliv.currentStage;
                  return (
                    <div
                      key={st.key}
                      style={{
                        padding: '12px',
                        borderRadius: '14px',
                        background: isCurrent ? '#F8FAFC' : '#FFFFFF',
                        border: isCurrent ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                          {st.status === 'done' ? '✅ ' : st.status === 'skipped' ? '⏭️ ' : st.status === 'pending_verify' ? '🛡️ ' : isCurrent ? '🔵 ' : '⚪ '}
                          {st.label}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {isManager ? (
                            <input
                              type="date"
                              value={st.dueDate || ''}
                              onChange={(e) => updateDeliverableStageFields(activeModalDeliv, st.key, { dueDate: e.target.value })}
                              style={{ padding: '3px 6px', borderRadius: '7px', border: '1px solid #E2E8F0', fontSize: '11px', fontWeight: 600, color: '#475569' }}
                            />
                          ) : (
                            <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>Due {st.dueDate}</span>
                          )}
                          {isManager && (st.status === 'done' || st.status === 'skipped' || activeModalDeliv.status === 'published' || activeModalDeliv.status === 'skipped') && (
                            <button
                              type="button"
                              onClick={async () => {
                                await rewindDeliverableToStage({
                                  deliverable: activeModalDeliv,
                                  targetStageKey: st.key,
                                  reason: notesInput || `Returned to "${st.label}" for revision`,
                                  byUid: currentUser?.uid,
                                  byName: userData?.name || 'Admin',
                                  sendNotification,
                                });
                                showToast(`Returned to "${st.label}" — team notified`);
                              }}
                              style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid #FDE68A', background: '#FFFBEB', color: '#B45309', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                            >
                              <RotateCcw size={11} /> Return
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Owner Reassign (Admin/Manager) */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: st.workLink ? '8px' : 0 }}>
                        <span style={{ fontSize: '12px', color: '#64748B' }}>Owner:</span>
                        {isManager ? (
                          <select
                            value={st.ownerId || ''}
                            onChange={(e) => reassignDeliverableStage(activeModalDeliv, st.key, e.target.value, sendNotification)}
                            style={{ padding: '4px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, background: '#FFFFFF' }}
                          >
                            <option value="">Unassigned</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>{u.name || u.email}</option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                            {st.ownerId ? userNameMap[st.ownerId] || 'Assigned' : 'Unassigned'}
                          </span>
                        )}
                      </div>

                      {/* Direct Clickable Drive / Work Link (NO copy-paste required) */}
                      {st.workLink && (
                        <button
                          type="button"
                          onClick={() => openWorkLink(st.workLink)}
                          style={{
                            width: '100%',
                            padding: '9px 12px',
                            borderRadius: '10px',
                            border: '1px solid #BFDBFE',
                            background: '#EFF6FF',
                            color: '#0066CC',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                            marginTop: '6px',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <Link2 size={14} /> Open Submitted Drive / Work Link
                          </span>
                          <ExternalLink size={14} style={{ flexShrink: 0 }} />
                        </button>
                      )}

                      {st.reviewFeedback && st.status === 'active' && (
                        <div style={{ marginTop: '6px', padding: '7px 10px', borderRadius: '8px', background: '#FEF2F2', color: '#B91C1C', fontSize: '12px', fontWeight: 600 }}>
                          Changes requested: {st.reviewFeedback}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Active Stage Submission + Drive Link Upload */}
              {activeModalDeliv.status !== 'published' && activeModalDeliv.status !== 'skipped' && (() => {
                const activeSt = (activeModalDeliv.stages || []).find((s) => s.key === activeModalDeliv.currentStage);
                if (!activeSt) return null;
                const isVerifyPending = activeSt.status === 'pending_verify';

                return (
                  <div style={{ padding: '14px', borderRadius: '14px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>
                        {isVerifyPending ? `Verify: ${activeSt.label}` : `Submit: ${activeSt.label}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => openWorkLink('https://drive.google.com')}
                        style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: '8px', padding: '5px 9px', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <ExternalLink size={12} /> Open Google Drive
                      </button>
                    </div>

                    <input
                      type="url"
                      placeholder="Paste Google Drive / File / Post link here..."
                      value={workLinkInput}
                      onChange={(e) => setWorkLinkInput(e.target.value)}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                    />
                    <AutoGrowTextarea
                      minHeight={44}
                      maxHeight={140}
                      placeholder="Notes (optional)..."
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      style={{ fontSize: '13.5px' }}
                    />

                    {isVerifyPending && isManager ? (
                      <>
                        <AutoGrowTextarea
                          minHeight={44}
                          maxHeight={130}
                          placeholder="Revision note (only if requesting changes)..."
                          value={feedbackInput}
                          onChange={(e) => setFeedbackInput(e.target.value)}
                          style={{ border: '1px solid #FCA5A5', fontSize: '13px' }}
                        />
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleStageAction(activeModalDeliv, activeSt.key, 'verify_approve')}
                            style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            ✓ Verify & Approve
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleStageAction(activeModalDeliv, activeSt.key, 'request_changes')}
                            style={{ padding: '12px 14px', borderRadius: '12px', border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Request Changes
                          </button>
                        </div>
                      </>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleStageAction(
                              activeModalDeliv,
                              activeSt.key,
                              activeSt.needsVerify && !isManager ? 'submit_for_verify' : 'done'
                            )
                          }
                          style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          {activeSt.needsVerify && !isManager ? 'Submit for Verification' : 'Complete Stage'}
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleStageAction(activeModalDeliv, activeSt.key, 'skip')}
                          style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Skip Step
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Admin Controls: Redo from Stage 1, Skip, or Delete Deliverable */}
              {isManager && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid #F1F5F9', paddingTop: '12px' }}>
                  {(activeModalDeliv.status === 'published' || activeModalDeliv.status === 'skipped' || (activeModalDeliv.stages || []).some((s) => s.status === 'done' || s.status === 'skipped')) && activeModalDeliv.stages?.[0] && (
                    <button
                      type="button"
                      onClick={async () => {
                        await rewindDeliverableToStage({
                          deliverable: activeModalDeliv,
                          targetStageKey: activeModalDeliv.stages[0].key,
                          reason: notesInput || 'Redo from Stage 1 requested by Admin',
                          byUid: currentUser?.uid,
                          byName: userData?.name || 'Admin',
                          sendNotification,
                        });
                        showToast('Returned to Stage 1 (Redo from start)');
                      }}
                      style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #FDE68A', background: '#FFFBEB', color: '#B45309', fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer' }}
                    >
                      <RotateCcw size={14} /> Redo From First Stage
                    </button>
                  )}

                  <div style={{ display: 'flex', gap: '8px' }}>
                    {activeModalDeliv.status !== 'published' && activeModalDeliv.status !== 'skipped' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await skipDeliverable(activeModalDeliv, notesInput || 'Skipped by Admin');
                          setActiveModalDeliv(null);
                          showToast('Deliverable skipped for this month');
                        }}
                        style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Skip This Month
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDeliverable(activeModalDeliv);
                        setActiveModalDeliv(null);
                        showToast('Deliverable deleted');
                      }}
                      style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ADD-ON / EXTRA SERVICE MODAL */}
      {addOnOpen && createPortal(
        <div
          onClick={() => setAddOnOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 10070, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateAddOn}
            style={{ width: '100%', maxWidth: '420px', maxHeight: '85dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '20px', padding: '20px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Add Extra / One-Time Deliverable</span>
              <button type="button" onClick={() => setAddOnOpen(false)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <select
              required
              value={addOnForm.clientId}
              onChange={(e) => setAddOnForm((p) => ({ ...p, clientId: e.target.value }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px' }}
            >
              <option value="">Select Client...</option>
              {clients.filter((c) => c.status !== 'Closed').map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              required
              type="text"
              placeholder="Deliverable title (e.g. Eid Offer Reel, Extra Poster)"
              value={addOnForm.title}
              onChange={(e) => setAddOnForm((p) => ({ ...p, title: e.target.value }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', boxSizing: 'border-box' }}
            />
            <select
              value={addOnForm.templateId}
              onChange={(e) => setAddOnForm((p) => ({ ...p, templateId: e.target.value }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px' }}
            >
              {DEFAULT_PIPELINE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.stages.length} steps)</option>
              ))}
            </select>
            <input
              type="date"
              value={addOnForm.publishDate}
              onChange={(e) => setAddOnForm((p) => ({ ...p, publishDate: e.target.value }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', boxSizing: 'border-box' }}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, color: '#334155' }}>
              <input
                type="checkbox"
                checked={addOnForm.isAddOn}
                onChange={(e) => setAddOnForm((p) => ({ ...p, isAddOn: e.target.checked }))}
              />
              Mark as Extra / Add-On service (tracked separately)
            </label>
            <button
              type="submit"
              disabled={submitting}
              style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}
            >
              {submitting ? 'Creating...' : 'Create Deliverable'}
            </button>
          </form>
        </div>,
        document.body
      )}

      {/* DELAY REPORT & AUTO RE-PLAN SHEET */}
      {delayTarget && (
        <DelayReportSheet
          deliverable={delayTarget.deliverable}
          stageKey={delayTarget.stageKey}
          offConfig={offConfig}
          teamLoad={teamLoad}
          isManager={isManager}
          currentUser={currentUser}
          userData={userData}
          sendNotification={sendNotification}
          onClose={() => setDelayTarget(null)}
          onDone={showToast}
        />
      )}

      {/* ADMIN OFF-DAY MANAGER MODAL */}
      {offDayOpen && isAdmin && createPortal(
        <div
          onClick={() => setOffDayOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 10070, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '440px', maxHeight: '85dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '20px', padding: '20px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Agency Off-Days & Half-Days</span>
              <button type="button" onClick={() => setOffDayOpen(false)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer' }}><X size={18} /></button>
            </div>

            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748B', marginBottom: '8px' }}>Weekly Off-Days (optional — tap to toggle)</div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {WEEKDAYS.map((w) => {
                  const active = (offConfig.weeklyOffDays || []).includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() => toggleWeeklyOffDay(w.day)}
                      style={{ padding: '7px 11px', borderRadius: '10px', border: 'none', background: active ? '#0066CC' : '#F1F5F9', color: active ? '#FFFFFF' : '#334155', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {w.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748B' }}>Add Custom Off-Day / Half-Day / Working Override</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="date"
                  value={newOffDate}
                  onChange={(e) => setNewOffDate(e.target.value)}
                  style={{ flex: 1, padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                />
                <select
                  value={newOffType}
                  onChange={(e) => setNewOffType(e.target.value)}
                  style={{ flex: 1, padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                >
                  <option value="full">Full Day Off</option>
                  <option value="partial">Few Hours Off</option>
                  <option value="working">Open (Working Day)</option>
                </select>
              </div>
              {newOffType === 'partial' && (
                <input
                  type="number"
                  min="1"
                  max="8"
                  placeholder="Hours off (e.g. 3)"
                  value={newOffHours}
                  onChange={(e) => setNewOffHours(e.target.value)}
                  style={{ width: '100%', padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              )}
              <input
                type="text"
                placeholder="Note (e.g. Govt holiday, Half-day)"
                value={newOffNote}
                onChange={(e) => setNewOffNote(e.target.value)}
                style={{ width: '100%', padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
              />
              <button
                type="button"
                onClick={addCustomOffDate}
                style={{ width: '100%', padding: '10px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
              >
                Save Date Rule
              </button>
            </div>

            {(offConfig.customOffDates || []).length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {offConfig.customOffDates.map((c) => (
                  <div key={c.date} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: '10px', background: '#F8FAFC', fontSize: '12.5px' }}>
                    <div>
                      <strong>{c.date}</strong> · {c.type === 'partial' ? `${c.hoursOff}h off` : c.type === 'working' ? 'Open' : 'Full Off'}
                      {c.note ? ` (${c.note})` : ''}
                    </div>
                    <button type="button" onClick={() => removeCustomOffDate(c.date)} style={{ background: 'none', border: 'none', color: '#DC2626', fontWeight: 700, cursor: 'pointer' }}>Remove</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
