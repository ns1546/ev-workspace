import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  ExternalLink,
  Flag,
  Layers,
  Link2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { computeRisk, formatCycleLabel, getNextCycle, toDateStr } from './engine';
import { normalizeWorkUrl, openWorkLink } from './templates';
import { createAddOnDeliverable, saveClientRoadmap } from './deliveryActions';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import MobileExpandableText from '../components/MobileExpandableText';

export default function ClientRoadmapPanel({
  clients = [],
  deliverables = [],
  cycle,
  offConfig,
  isManager = false,
  currentUser,
  userData,
  onToast,
  lockedClientId = null,
}) {
  const activeClients = useMemo(
    () => clients.filter((c) => c.status !== 'Closed'),
    [clients]
  );

  const [selectedClientId, setSelectedClientId] = useState(lockedClientId || activeClients[0]?.id || '');
  const [selectedMonthCycle, setSelectedMonthCycle] = useState(cycle);
  const [roadmap, setRoadmap] = useState(null);
  const [allClientDeliverables, setAllClientDeliverables] = useState([]);
  const [saving, setSaving] = useState(false);

  // Filters & UI toggles
  const [itemFilter, setItemFilter] = useState('all'); // all | pending | done
  const [showStrategy, setShowStrategy] = useState(false);
  const [expandedCommentsId, setExpandedCommentsId] = useState(null);
  const [commentDrafts, setCommentDrafts] = useState({});

  // Add / Edit Milestone Modal state
  const [milestoneModal, setMilestoneModal] = useState(null); // null | { mode: 'add' | 'edit', item }

  // Strategy quick inputs
  const [pillarInput, setPillarInput] = useState('');
  const [kpiName, setKpiName] = useState('');
  const [kpiTarget, setKpiTarget] = useState('');

  useEffect(() => {
    if (lockedClientId) {
      setSelectedClientId(lockedClientId);
    } else if (!selectedClientId && activeClients.length > 0) {
      setSelectedClientId(activeClients[0].id);
    }
  }, [activeClients, selectedClientId, lockedClientId]);

  useEffect(() => {
    setSelectedMonthCycle(cycle);
  }, [cycle]);

  useEffect(() => {
    if (!selectedClientId) return;
    const unsub = onSnapshot(doc(db, 'client_roadmaps', selectedClientId), (snap) => {
      if (snap.exists()) {
        setRoadmap(snap.data());
      } else {
        setRoadmap({
          objective: '',
          audience: '',
          pillars: [],
          kpis: [],
          months: [{ cycle, focus: '', items: [] }],
          nextReviewAt: '',
        });
      }
    });
    return () => unsub();
  }, [selectedClientId, cycle]);

  // Live subscription to ALL deliverables for the selected client across every month
  useEffect(() => {
    if (!selectedClientId) {
      setAllClientDeliverables([]);
      return;
    }
    const q = query(collection(db, 'deliverables'), where('clientId', '==', selectedClientId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setAllClientDeliverables(list);
      },
      () => {}
    );
    return () => unsub();
  }, [selectedClientId]);

  const selectedClient = activeClients.find((c) => c.id === selectedClientId);
  const todayStr = toDateStr(new Date());

  // Deliverables belonging to this client (all months merged, fallback to prop)
  const clientDeliverables = useMemo(() => {
    const source = allClientDeliverables.length > 0 ? allClientDeliverables : deliverables;
    return source.filter((d) => d.clientId === selectedClientId && d.status !== 'skipped');
  }, [allClientDeliverables, deliverables, selectedClientId]);

  const monthDeliverables = useMemo(
    () => clientDeliverables.filter((d) => d.cycle === selectedMonthCycle),
    [clientDeliverables, selectedMonthCycle]
  );

  const deliverableMap = useMemo(() => {
    const map = new Map();
    clientDeliverables.forEach((d) => map.set(d.id, d));
    return map;
  }, [clientDeliverables]);

  const persist = async (nextData, msg) => {
    if (!selectedClientId) return;
    setRoadmap(nextData);
    setSaving(true);
    try {
      await saveClientRoadmap(selectedClientId, nextData, userData?.name || 'Admin');
      if (msg) onToast?.(msg);
    } finally {
      setSaving(false);
    }
  };

  // Ensure sorted list of roadmap months (always includes current cycle)
  const monthsList = useMemo(() => {
    const raw = Array.isArray(roadmap?.months) ? roadmap.months : [];
    const hasCurrent = raw.some((m) => m.cycle === selectedMonthCycle);
    const merged = hasCurrent ? raw : [...raw, { cycle: selectedMonthCycle, focus: '', items: [] }];
    return [...merged].sort((a, b) => String(a.cycle).localeCompare(String(b.cycle)));
  }, [roadmap?.months, selectedMonthCycle]);

  const activeMonth = useMemo(
    () => monthsList.find((m) => m.cycle === selectedMonthCycle) || { cycle: selectedMonthCycle, focus: '', items: [] },
    [monthsList, selectedMonthCycle]
  );

  // Resolve live status of a roadmap item (synced with linked deliverable if connected!)
  const resolveItemStatus = useCallback((item) => {
    const linked = item.linkedDeliverableId ? deliverableMap.get(item.linkedDeliverableId) : null;
    if (linked) {
      if (linked.status === 'published') {
        return { isDone: true, state: 'done', label: 'Published (Synced)', linked, risk: 'done' };
      }
      const risk = computeRisk(linked, new Date());
      const st = (linked.stages || []).find((s) => s.key === linked.currentStage);
      return {
        isDone: Boolean(item.done),
        state: risk === 'late' ? 'late' : 'in_progress',
        label: st ? `${st.label} · Due ${st.dueDate}` : `Due ${linked.publishDate}`,
        linked,
        risk,
      };
    }
    if (item.done) return { isDone: true, state: 'done', label: 'Done', linked: null, risk: 'done' };
    if (item.status === 'in_progress') return { isDone: false, state: 'in_progress', label: 'In Progress', linked: null, risk: 'on_track' };
    return { isDone: false, state: 'pending', label: 'Not Done', linked: null, risk: 'on_track' };
  }, [deliverableMap]);

  // Overall roadmap progress across active month + live deliverables for active month
  const roadmapStats = useMemo(() => {
    const items = activeMonth.items || [];
    const total = items.length;
    const done = items.filter((it) => resolveItemStatus(it).isDone).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const delivTotal = monthDeliverables.length;
    const delivDone = monthDeliverables.filter((d) => d.status === 'published').length;
    const delivLate = monthDeliverables.filter((d) => computeRisk(d, new Date()) === 'late').length;
    return { total, done, pct, delivTotal, delivDone, delivLate };
  }, [activeMonth, monthDeliverables, resolveItemStatus]);

  const updateMonthByCycle = (targetCycle, updater, msg) => {
    const existing = Array.isArray(roadmap?.months) ? roadmap.months : [];
    const has = existing.some((m) => m.cycle === targetCycle);
    const nextMonths = has
      ? existing.map((m) => (m.cycle === targetCycle ? updater(m) : m))
      : [...existing, updater({ cycle: targetCycle, focus: '', items: [] })];
    persist({ ...roadmap, months: nextMonths }, msg);
  };

  const handleAddNextMonth = () => {
    const lastCycle = monthsList[monthsList.length - 1]?.cycle || cycle;
    const next = getNextCycle(lastCycle);
    updateMonthByCycle(next, (m) => m, `Added ${formatCycleLabel(next)} to roadmap`);
    setSelectedMonthCycle(next);
  };

  const handleDeleteMonth = (targetCycle) => {
    if (monthsList.length <= 1) return;
    const nextMonths = (roadmap?.months || []).filter((m) => m.cycle !== targetCycle);
    persist({ ...roadmap, months: nextMonths }, `Removed ${formatCycleLabel(targetCycle)}`);
    const fallback = nextMonths[0]?.cycle || cycle;
    setSelectedMonthCycle(fallback);
  };

  const generateStarterRoadmap = async () => {
    if (!selectedClient) return;
    const next1 = getNextCycle(cycle);
    const next2 = getNextCycle(next1);
    const starter = {
      objective: `Grow ${selectedClient.name}'s brand awareness, social engagement, and monthly qualified leads with zero missed deliverables.`,
      audience: selectedClient.details || 'Target local & social media customers',
      pillars: ['Educational Value', 'Behind the Scenes', 'Social Proof', 'Conversion Offers'],
      kpis: [
        { id: 'kpi_1', name: 'Monthly Reach', target: '50,000', current: '0' },
        { id: 'kpi_2', name: 'Qualified Leads', target: '40', current: '0' },
      ],
      months: [
        {
          cycle,
          focus: 'Phase 1 · Brand Foundation & Consistent Content',
          items: [
            { id: `rm_${Date.now()}_1`, title: 'Brand visual grid, bio & highlight covers refresh', pillar: 'Brand', dueDate: toDateStr(new Date(Date.now() + 3 * 86400000)), done: false, status: 'in_progress', workLink: '', comments: [] },
            { id: `rm_${Date.now()}_2`, title: 'Hero Reels shoot + awareness campaign launch', pillar: 'Conversion Offers', dueDate: toDateStr(new Date(Date.now() + 8 * 86400000)), done: false, status: 'pending', workLink: '', comments: [] },
            { id: `rm_${Date.now()}_3`, title: 'Monthly analytics & client review call', pillar: 'Reporting', dueDate: toDateStr(new Date(Date.now() + 20 * 86400000)), done: false, status: 'pending', workLink: '', comments: [] },
          ],
        },
        { cycle: next1, focus: 'Phase 2 · Scale Winning Reels & Retargeting Ads', items: [] },
        { cycle: next2, focus: 'Phase 3 · Conversion Optimization & Quarterly Audit', items: [] },
      ],
      nextReviewAt: toDateStr(new Date(Date.now() + 21 * 86400000)),
    };
    await persist(starter, `Created 3-month visual roadmap for ${selectedClient.name}`);
    setSelectedMonthCycle(cycle);
  };

  const openAddMilestone = () => {
    setMilestoneModal({
      mode: 'add',
      item: {
        id: `rm_${Date.now()}`,
        title: '',
        pillar: (roadmap?.pillars || [])[0] || '',
        dueDate: toDateStr(new Date(Date.now() + 4 * 86400000)),
        done: false,
        status: 'pending',
        workLink: '',
        linkedDeliverableId: '',
        comments: [],
      },
    });
  };

  const openEditMilestone = (item) => {
    setMilestoneModal({ mode: 'edit', item: { ...item } });
  };

  const handleSaveMilestone = (e) => {
    e.preventDefault();
    const item = milestoneModal?.item;
    if (!item || !item.title.trim()) return;
    const cleaned = {
      ...item,
      title: item.title.trim(),
      workLink: normalizeWorkUrl(item.workLink || ''),
      comments: Array.isArray(item.comments) ? item.comments : [],
    };
    if (milestoneModal.mode === 'add') {
      updateMonthByCycle(
        selectedMonthCycle,
        (m) => ({ ...m, items: [...(m.items || []), cleaned] }),
        'Milestone added to roadmap'
      );
    } else {
      updateMonthByCycle(
        selectedMonthCycle,
        (m) => ({
          ...m,
          items: (m.items || []).map((it) => (it.id === cleaned.id ? cleaned : it)),
        }),
        'Milestone updated'
      );
    }
    setMilestoneModal(null);
  };

  const handleDeleteMilestone = (itemId) => {
    updateMonthByCycle(
      selectedMonthCycle,
      (m) => ({ ...m, items: (m.items || []).filter((it) => it.id !== itemId) }),
      'Milestone deleted'
    );
  };

  const handleToggleDone = (item) => {
    const nextDone = !item.done;
    updateMonthByCycle(selectedMonthCycle, (m) => ({
      ...m,
      items: (m.items || []).map((it) =>
        it.id === item.id ? { ...it, done: nextDone, status: nextDone ? 'done' : 'pending' } : it
      ),
    }));
  };

  const handleSendToDeliveryHub = async (item) => {
    if (!selectedClient || !item?.title) return;
    const created = await createAddOnDeliverable({
      client: selectedClient,
      title: item.title,
      serviceName: item.pillar || item.title,
      cycle: selectedMonthCycle,
      publishDate: item.dueDate || toDateStr(new Date(Date.now() + 3 * 86400000)),
      isAddOn: false,
      offConfig,
      createdBy: currentUser?.uid,
    });
    updateMonthByCycle(
      selectedMonthCycle,
      (m) => ({
        ...m,
        items: (m.items || []).map((it) =>
          it.id === item.id ? { ...it, linkedDeliverableId: created.id, status: 'in_progress' } : it
        ),
      }),
      `Connected "${item.title}" to Delivery Hub!`
    );
  };

  const handleAddComment = (itemId) => {
    const text = (commentDrafts[itemId] || '').trim();
    if (!text) return;
    const comment = {
      id: `cmt_${Date.now()}`,
      text,
      authorUid: currentUser?.uid || null,
      authorName: userData?.name || 'Team',
      createdAt: Date.now(),
    };
    updateMonthByCycle(selectedMonthCycle, (m) => ({
      ...m,
      items: (m.items || []).map((it) =>
        it.id === itemId ? { ...it, comments: [...(it.comments || []), comment] } : it
      ),
    }));
    setCommentDrafts((p) => ({ ...p, [itemId]: '' }));
  };

  const handleDeleteComment = (itemId, commentId) => {
    updateMonthByCycle(selectedMonthCycle, (m) => ({
      ...m,
      items: (m.items || []).map((it) =>
        it.id === itemId
          ? { ...it, comments: (it.comments || []).filter((c) => c.id !== commentId) }
          : it
      ),
    }));
  };

  if (activeClients.length === 0) {
    return (
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px', textAlign: 'center', color: '#64748B' }}>
        No active clients yet. Add a client in Clients &amp; Services first.
      </div>
    );
  }

  const visibleItems = (activeMonth.items || []).filter((it) => {
    const st = resolveItemStatus(it);
    if (itemFilter === 'done') return st.isDone;
    if (itemFilter === 'pending') return !st.isDone;
    return true;
  });

  const reviewDue = roadmap?.nextReviewAt && roadmap.nextReviewAt <= todayStr;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Executive Client Selector + Visual Progress Hero */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 65%, #0066CC 100%)',
          borderRadius: '20px',
          padding: '16px',
          color: '#FFFFFF',
          boxShadow: '0 8px 24px rgba(15,23,42,0.16)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={selectedClientId}
            onChange={(e) => setSelectedClientId(e.target.value)}
            style={{
              flex: 1,
              minWidth: '160px',
              padding: '9px 12px',
              borderRadius: '11px',
              border: '1px solid rgba(255,255,255,0.22)',
              background: 'rgba(255,255,255,0.14)',
              color: '#FFFFFF',
              fontSize: '14.5px',
              fontWeight: 800,
              outline: 'none',
            }}
          >
            {activeClients.map((c) => (
              <option key={c.id} value={c.id} style={{ color: '#0F172A' }}>
                {c.name}
              </option>
            ))}
          </select>

          {isManager && (
            <button
              type="button"
              disabled={saving}
              onClick={generateStarterRoadmap}
              style={{
                padding: '9px 12px',
                borderRadius: '11px',
                border: 'none',
                background: 'rgba(255,255,255,0.2)',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Sparkles size={13} /> Smart Draft
            </button>
          )}
        </div>

        {/* At-a-Glance Scoreboard */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
          <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '20px', fontWeight: 900 }}>{roadmapStats.pct}%</div>
            <div style={{ fontSize: '10.5px', opacity: 0.85, fontWeight: 600 }}>Roadmap Done</div>
          </div>
          <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '20px', fontWeight: 900 }}>
              {roadmapStats.done}/{roadmapStats.total}
            </div>
            <div style={{ fontSize: '10.5px', opacity: 0.85, fontWeight: 600 }}>Milestones</div>
          </div>
          <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '20px', fontWeight: 900, color: roadmapStats.delivLate > 0 ? '#FDE047' : '#86EFAC' }}>
              {roadmapStats.delivDone}/{roadmapStats.delivTotal}
            </div>
            <div style={{ fontSize: '10.5px', opacity: 0.85, fontWeight: 600 }}>
              {roadmapStats.delivLate > 0 ? `${roadmapStats.delivLate} Late` : 'Delivered'}
            </div>
          </div>
        </div>

        {/* Visual Progress Rail */}
        <div>
          <div style={{ height: '7px', borderRadius: '999px', background: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${roadmapStats.pct}%`,
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, #38BDF8, #4ADE80)',
                transition: 'width 0.35s ease',
              }}
            />
          </div>
          {roadmap?.objective && (
            <div style={{ fontSize: '12px', opacity: 0.9, marginTop: '8px', lineHeight: 1.4 }}>
              <strong>Goal:</strong> {roadmap.objective}
            </div>
          )}
        </div>

        {/* Strategy & KPIs Expand Toggle */}
        <button
          type="button"
          onClick={() => setShowStrategy((p) => !p)}
          style={{
            alignSelf: 'flex-start',
            background: 'rgba(255,255,255,0.14)',
            border: 'none',
            color: '#FFFFFF',
            borderRadius: '8px',
            padding: '5px 10px',
            fontSize: '11.5px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {showStrategy ? 'Hide Strategy & KPIs ▲' : 'Edit Strategy, Pillars & KPIs ▼'}
        </button>
      </div>

      {reviewDue && (
        <div style={{ padding: '10px 14px', borderRadius: '12px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#B45309', fontSize: '12.5px', fontWeight: 700 }}>
          ⚠️ Roadmap review due ({roadmap.nextReviewAt}) for {selectedClient?.name}
        </div>
      )}

      {/* Collapsible Strategy, Pillars & KPIs Editor */}
      {showStrategy && roadmap && (
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Target size={15} color="#0066CC" /> Strategy, Audience &amp; Review Date
          </div>
          <AutoGrowTextarea
            minHeight={54}
            maxHeight={160}
            disabled={!isManager}
            placeholder="Client growth objective..."
            value={roadmap.objective || ''}
            onChange={(e) => setRoadmap((p) => ({ ...p, objective: e.target.value }))}
            onBlur={() => isManager && persist(roadmap)}
          />
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              disabled={!isManager}
              placeholder="Target audience..."
              value={roadmap.audience || ''}
              onChange={(e) => setRoadmap((p) => ({ ...p, audience: e.target.value }))}
              onBlur={() => isManager && persist(roadmap)}
              style={{ flex: 2, minWidth: '150px', padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
            />
            <input
              type="date"
              disabled={!isManager}
              title="Next Review Date"
              value={roadmap.nextReviewAt || ''}
              onChange={(e) => persist({ ...roadmap, nextReviewAt: e.target.value })}
              style={{ flex: 1, minWidth: '125px', padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
            />
          </div>

          {/* Content Pillars */}
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B', marginBottom: '6px' }}>Content Pillars</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: isManager ? '8px' : 0 }}>
              {(roadmap.pillars || []).map((p, i) => (
                <span key={`${p}_${i}`} style={{ fontSize: '12px', fontWeight: 700, color: '#0066CC', background: '#EFF6FF', padding: '4px 10px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  {p}
                  {isManager && (
                    <button type="button" onClick={() => persist({ ...roadmap, pillars: roadmap.pillars.filter((_, idx) => idx !== i) })} style={{ background: 'none', border: 'none', color: '#64748B', padding: 0, cursor: 'pointer', fontWeight: 800 }}>×</button>
                  )}
                </span>
              ))}
            </div>
            {isManager && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <input type="text" placeholder="Add content pillar..." value={pillarInput} onChange={(e) => setPillarInput(e.target.value)} style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }} />
                <button
                  type="button"
                  onClick={() => {
                    if (!pillarInput.trim()) return;
                    persist({ ...roadmap, pillars: [...(roadmap.pillars || []), pillarInput.trim()] });
                    setPillarInput('');
                  }}
                  style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#0066CC', color: '#FFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Add
                </button>
              </div>
            )}
          </div>

          {/* KPIs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Flag size={13} color="#16A34A" /> KPIs
            </div>
            {(roadmap.kpis || []).map((k) => (
              <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '9px', background: '#F8FAFC' }}>
                <div style={{ flex: 1, fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>{k.name}</div>
                <input
                  type="text"
                  disabled={!isManager}
                  value={k.current || ''}
                  onChange={(e) =>
                    setRoadmap((p) => ({
                      ...p,
                      kpis: p.kpis.map((x) => (x.id === k.id ? { ...x, current: e.target.value } : x)),
                    }))
                  }
                  onBlur={() => isManager && persist(roadmap)}
                  style={{ width: '60px', padding: '4px 6px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px', textAlign: 'center', fontWeight: 700 }}
                />
                <span style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 700 }}>/ {k.target}</span>
                {isManager && (
                  <button type="button" onClick={() => persist({ ...roadmap, kpis: roadmap.kpis.filter((x) => x.id !== k.id) })} style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 2 }}>
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            {isManager && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <input type="text" placeholder="KPI name" value={kpiName} onChange={(e) => setKpiName(e.target.value)} style={{ flex: 2, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }} />
                <input type="text" placeholder="Target" value={kpiTarget} onChange={(e) => setKpiTarget(e.target.value)} style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }} />
                <button
                  type="button"
                  onClick={() => {
                    if (!kpiName.trim()) return;
                    persist({ ...roadmap, kpis: [...(roadmap.kpis || []), { id: `kpi_${Date.now()}`, name: kpiName.trim(), target: kpiTarget.trim() || '100', current: '0' }] });
                    setKpiName('');
                    setKpiTarget('');
                  }}
                  style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#16A34A', color: '#FFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  + KPI
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Horizontal Connected Multi-Month Journey Track */}
      <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', padding: '2px 0' }}>
        {monthsList.map((m) => {
          const isSel = m.cycle === selectedMonthCycle;
          const mItems = m.items || [];
          const mDone = mItems.filter((it) => resolveItemStatus(it).isDone).length;
          const mPct = mItems.length > 0 ? Math.round((mDone / mItems.length) * 100) : 0;
          return (
            <button
              key={m.cycle}
              type="button"
              onClick={() => setSelectedMonthCycle(m.cycle)}
              style={{
                flexShrink: 0,
                padding: '9px 13px',
                borderRadius: '14px',
                border: isSel ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                background: isSel ? '#EFF6FF' : '#FFFFFF',
                textAlign: 'left',
                cursor: 'pointer',
                minWidth: '124px',
              }}
            >
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: isSel ? '#0066CC' : '#0F172A' }}>
                {formatCycleLabel(m.cycle)}
              </div>
              <div style={{ fontSize: '11px', fontWeight: 700, color: mPct === 100 && mItems.length > 0 ? '#16A34A' : '#64748B', marginTop: '2px' }}>
                {mDone}/{mItems.length} done ({mPct}%)
              </div>
            </button>
          );
        })}
        {isManager && (
          <button
            type="button"
            onClick={handleAddNextMonth}
            style={{
              flexShrink: 0,
              padding: '9px 13px',
              borderRadius: '14px',
              border: '1.5px dashed #94A3B8',
              background: '#F8FAFC',
              color: '#0066CC',
              fontSize: '12px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
            }}
          >
            <Plus size={14} /> Add Month
          </button>
        )}
      </div>

      {/* Month Focus Theme + Filter + Add Milestone */}
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <input
            type="text"
            disabled={!isManager}
            placeholder={`Focus theme for ${formatCycleLabel(selectedMonthCycle)}...`}
            value={activeMonth.focus || ''}
            onChange={(e) => {
              const val = e.target.value;
              setRoadmap((p) => {
                const ms = p?.months || [];
                const has = ms.some((m) => m.cycle === selectedMonthCycle);
                return {
                  ...p,
                  months: has
                    ? ms.map((m) => (m.cycle === selectedMonthCycle ? { ...m, focus: val } : m))
                    : [...ms, { cycle: selectedMonthCycle, focus: val, items: [] }],
                };
              });
            }}
            onBlur={() => isManager && persist(roadmap)}
            style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}
          />
          {isManager && monthsList.length > 1 && (
            <button
              type="button"
              onClick={() => handleDeleteMonth(selectedMonthCycle)}
              title="Remove this month from roadmap"
              style={{ background: '#FEF2F2', border: 'none', color: '#DC2626', borderRadius: '9px', padding: '8px', cursor: 'pointer' }}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            {[
              { key: 'all', label: `All (${(activeMonth.items || []).length})` },
              { key: 'pending', label: 'Not Done' },
              { key: 'done', label: 'Done' },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setItemFilter(f.key)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '999px',
                  border: itemFilter === f.key ? '1px solid #0066CC' : '1px solid #E2E8F0',
                  background: itemFilter === f.key ? '#0066CC' : '#FFFFFF',
                  color: itemFilter === f.key ? '#FFFFFF' : '#475569',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {isManager && (
            <button
              type="button"
              onClick={openAddMilestone}
              style={{ padding: '7px 12px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
            >
              <Plus size={14} /> Add Step
            </button>
          )}
        </div>
      </div>

      {/* Connected Visual Milestone Timeline */}
      {visibleItems.length === 0 ? (
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px 20px', textAlign: 'center', color: '#64748B', fontSize: '13.5px' }}>
          No roadmap milestones in this view yet. Tap <strong>+ Add Step</strong> or <strong>Smart Draft</strong> above.
        </div>
      ) : (
        <div style={{ position: 'relative', paddingLeft: '22px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Vertical Gradient Connection Rail */}
          <div
            style={{
              position: 'absolute',
              left: '9px',
              top: '18px',
              bottom: '18px',
              width: '2.5px',
              borderRadius: '999px',
              background: 'linear-gradient(180deg, #0066CC 0%, #7C3AED 50%, #16A34A 100%)',
              opacity: 0.35,
            }}
          />

          {visibleItems.map((item, idx) => {
            const st = resolveItemStatus(item);
            const comments = Array.isArray(item.comments) ? item.comments : [];
            const commentsOpen = expandedCommentsId === item.id;

            const nodeColor =
              st.isDone
                ? '#16A34A'
                : st.state === 'late'
                ? '#DC2626'
                : st.state === 'in_progress'
                ? '#0066CC'
                : '#94A3B8';

            return (
              <div key={item.id} style={{ position: 'relative' }}>
                {/* Timeline Status Node */}
                <button
                  type="button"
                  onClick={() => handleToggleDone(item)}
                  title={st.isDone ? 'Mark Not Done' : 'Mark Done'}
                  style={{
                    position: 'absolute',
                    left: '-22px',
                    top: '16px',
                    width: '20px',
                    height: '20px',
                    borderRadius: '50%',
                    border: `2px solid ${nodeColor}`,
                    background: st.isDone ? '#16A34A' : '#FFFFFF',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    cursor: 'pointer',
                    boxShadow: `0 0 0 4px ${st.isDone ? 'rgba(22,163,74,0.16)' : st.state === 'late' ? 'rgba(220,38,38,0.16)' : 'rgba(0,102,204,0.12)'}`,
                  }}
                >
                  {st.isDone ? <CheckCircle2 size={13} /> : <Circle size={8} fill={nodeColor} color={nodeColor} />}
                </button>

                {/* Milestone Card */}
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '13px 14px',
                    boxShadow: '0 1px 5px rgba(15,23,42,0.06)',
                    border: st.state === 'late' ? '1.5px solid rgba(220,38,38,0.3)' : st.isDone ? '1px solid rgba(22,163,74,0.22)' : '1px solid rgba(15,23,42,0.05)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                        <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B' }}>STEP {idx + 1}</span>
                        {item.pillar && (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#7C3AED', background: '#F3E8FF', padding: '2px 7px', borderRadius: '6px' }}>
                            {item.pillar}
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background: st.isDone ? '#DCFCE7' : st.state === 'late' ? '#FEF2F2' : st.state === 'in_progress' ? '#EFF6FF' : '#F1F5F9',
                            color: st.isDone ? '#15803D' : st.state === 'late' ? '#DC2626' : st.state === 'in_progress' ? '#0066CC' : '#475569',
                          }}
                        >
                          {st.label}
                        </span>
                      </div>

                      <MobileExpandableText
                        text={item.title}
                        title={`${selectedClient?.name || 'Client'} · Step ${idx + 1}`}
                        subtitle={item.dueDate ? `Target ${item.dueDate}` : ''}
                        maxLines={2}
                        threshold={75}
                        fontSize={14.5}
                        fontWeight={700}
                        color={st.isDone ? '#64748B' : '#0F172A'}
                        textDecoration={st.isDone ? 'line-through' : 'none'}
                      />
                    </div>

                    {isManager && (
                      <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => openEditMilestone(item)}
                          aria-label="Edit milestone"
                          style={{ background: '#F1F5F9', border: 'none', color: '#334155', borderRadius: '8px', padding: '6px', cursor: 'pointer' }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMilestone(item.id)}
                          aria-label="Delete milestone"
                          style={{ background: '#FEF2F2', border: 'none', color: '#DC2626', borderRadius: '8px', padding: '6px', cursor: 'pointer' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Metadata & Action Strip */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                    {item.dueDate && (
                      <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', background: '#F8FAFC', padding: '3px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={11} /> {item.dueDate}
                      </span>
                    )}

                    {item.workLink && (
                      <button
                        type="button"
                        onClick={() => openWorkLink(item.workLink)}
                        style={{ fontSize: '11px', fontWeight: 700, color: '#0066CC', background: '#EFF6FF', border: 'none', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <ExternalLink size={11} /> Open Link
                      </button>
                    )}

                    {st.linked ? (
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#7C3AED', background: '#F5F3FF', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Link2 size={11} /> Synced: {st.linked.title}
                      </span>
                    ) : (
                      isManager && (
                        <button
                          type="button"
                          onClick={() => handleSendToDeliveryHub(item)}
                          style={{ fontSize: '11px', fontWeight: 700, color: '#7C3AED', background: '#F3E8FF', border: 'none', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                        >
                          <Layers size={11} /> Connect to Delivery
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedCommentsId(commentsOpen ? null : item.id)}
                      style={{
                        marginLeft: 'auto',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: comments.length > 0 ? '#0066CC' : '#64748B',
                        background: comments.length > 0 ? '#EFF6FF' : '#F1F5F9',
                        border: 'none',
                        padding: '4px 9px',
                        borderRadius: '7px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer',
                      }}
                    >
                      <MessageSquare size={12} /> {comments.length}
                    </button>
                  </div>

                  {/* Expandable Comments Thread */}
                  {commentsOpen && (
                    <div style={{ marginTop: '4px', paddingTop: '10px', borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {comments.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#94A3B8' }}>No comments yet. Add client feedback, notes, or updates below.</div>
                      ) : (
                        comments.map((c) => (
                          <div key={c.id} style={{ padding: '8px 10px', borderRadius: '10px', background: '#F8FAFC', fontSize: '12.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '11px', fontWeight: 800, color: '#0066CC', marginBottom: '2px' }}>
                                {c.authorName} · {new Date(c.createdAt).toLocaleDateString()}
                              </div>
                              <MobileExpandableText
                                text={c.text}
                                title={`Comment by ${c.authorName}`}
                                subtitle={new Date(c.createdAt).toLocaleDateString()}
                                maxLines={3}
                                threshold={95}
                                fontSize={12.5}
                                color="#0F172A"
                              />
                            </div>
                            {(isManager || c.authorUid === currentUser?.uid) && (
                              <button type="button" onClick={() => handleDeleteComment(item.id, c.id)} style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 2 }}>
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        ))
                      )}
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end' }}>
                        <AutoGrowTextarea
                          minHeight={38}
                          maxHeight={130}
                          placeholder="Write a comment or client update..."
                          value={commentDrafts[item.id] || ''}
                          onChange={(e) => setCommentDrafts((p) => ({ ...p, [item.id]: e.target.value }))}
                          style={{ flex: 1, padding: '8px 10px', fontSize: '12.5px', borderRadius: '9px' }}
                        />
                        <button
                          type="button"
                          onClick={() => handleAddComment(item.id)}
                          style={{ height: '38px', padding: '0 12px', borderRadius: '9px', border: 'none', background: '#0066CC', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                          aria-label="Send comment"
                        >
                          <Send size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD / EDIT MILESTONE MODAL */}
      {milestoneModal && createPortal(
        <div
          onClick={() => setMilestoneModal(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', backdropFilter: 'blur(3px)', zIndex: 10070, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveMilestone}
            style={{ width: '100%', maxWidth: '430px', maxHeight: '85dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '20px', padding: '20px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                {milestoneModal.mode === 'add' ? 'Add Roadmap Milestone' : 'Edit Roadmap Milestone'}
              </span>
              <button type="button" onClick={() => setMilestoneModal(null)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <AutoGrowTextarea
              required
              minHeight={48}
              maxHeight={150}
              placeholder="Milestone title or detailed brief (e.g. Launch Winter Offer Reels)"
              value={milestoneModal.item.title || ''}
              onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, title: e.target.value } }))}
            />

            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                placeholder="Pillar / Tag"
                value={milestoneModal.item.pillar || ''}
                onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, pillar: e.target.value } }))}
                style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
              />
              <input
                type="date"
                value={milestoneModal.item.dueDate || ''}
                onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, dueDate: e.target.value } }))}
                style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
              />
            </div>

            <select
              value={milestoneModal.item.linkedDeliverableId || ''}
              onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, linkedDeliverableId: e.target.value } }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', background: '#FFFFFF' }}
            >
              <option value="">Connect to existing Deliverable (optional)...</option>
              {clientDeliverables.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.status === 'published' ? 'Published' : `Due ${d.publishDate}`})
                </option>
              ))}
            </select>

            <input
              type="url"
              placeholder="Google Drive / Brief / Reference link (optional)"
              value={milestoneModal.item.workLink || ''}
              onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, workLink: e.target.value } }))}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
            />

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, color: '#334155' }}>
              <input
                type="checkbox"
                checked={Boolean(milestoneModal.item.done)}
                onChange={(e) => setMilestoneModal((p) => ({ ...p, item: { ...p.item, done: e.target.checked, status: e.target.checked ? 'done' : 'pending' } }))}
              />
              Mark as Done
            </label>

            <button
              type="submit"
              style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}
            >
              {milestoneModal.mode === 'add' ? 'Add Milestone' : 'Save Changes'}
            </button>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
}
