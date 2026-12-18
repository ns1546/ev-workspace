import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  Flag,
  Layers,
  Plus,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { db } from '../firebase';
import { formatCycleLabel, getNextCycle, toDateStr } from './engine';
import { openWorkLink } from './templates';
import { createAddOnDeliverable, saveClientRoadmap } from './deliveryActions';

export default function ClientRoadmapPanel({
  clients = [],
  cycle,
  offConfig,
  isManager = false,
  currentUser,
  userData,
  onToast,
}) {
  const activeClients = clients.filter((c) => c.status !== 'Closed');
  const [selectedClientId, setSelectedClientId] = useState(activeClients[0]?.id || '');
  const [roadmap, setRoadmap] = useState(null);
  const [saving, setSaving] = useState(false);

  // Quick add inputs
  const [pillarInput, setPillarInput] = useState('');
  const [kpiName, setKpiName] = useState('');
  const [kpiTarget, setKpiTarget] = useState('');
  const [planItemTitle, setPlanItemTitle] = useState('');
  const [planItemLink, setPlanItemLink] = useState('');

  useEffect(() => {
    if (!selectedClientId && activeClients.length > 0) {
      setSelectedClientId(activeClients[0].id);
    }
  }, [activeClients, selectedClientId]);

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

  const selectedClient = activeClients.find((c) => c.id === selectedClientId);
  const todayStr = toDateStr(new Date());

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

  const generateStarterRoadmap = async () => {
    if (!selectedClient) return;
    const next1 = getNextCycle(cycle);
    const next2 = getNextCycle(next1);
    const starter = {
      objective: `Grow ${selectedClient.name}'s brand awareness, engagement, and qualified leads consistently every month.`,
      audience: selectedClient.details || 'Target local & social media audience',
      pillars: ['Educational Tips', 'Behind the Scenes', 'Customer Proof', 'Offers & Conversions'],
      kpis: [
        { id: 'kpi_1', name: 'Monthly Reach', target: '50,000', current: '0' },
        { id: 'kpi_2', name: 'Qualified Leads', target: '40', current: '0' },
      ],
      months: [
        {
          cycle,
          focus: 'Brand Foundation & Consistent Publishing',
          items: [
            { id: `rm_${Date.now()}_1`, title: 'Finalize brand visual grid & highlight covers', done: false, workLink: '' },
            { id: `rm_${Date.now()}_2`, title: 'Launch hero reel series & lead-gen offer', done: false, workLink: '' },
          ],
        },
        { cycle: next1, focus: 'Scale Winning Reels & Retargeting Ads', items: [] },
        { cycle: next2, focus: 'Conversion Optimization & Quarterly Review', items: [] },
      ],
      nextReviewAt: toDateStr(new Date(Date.now() + 21 * 86400000)),
    };
    await persist(starter, `Drafted 3-month roadmap for ${selectedClient.name}`);
  };

  const currentMonthPlan = (roadmap?.months || []).find((m) => m.cycle === cycle) || {
    cycle,
    focus: '',
    items: [],
  };

  const updateCurrentMonth = (updater, msg) => {
    const existing = roadmap?.months || [];
    const has = existing.some((m) => m.cycle === cycle);
    const nextMonths = has
      ? existing.map((m) => (m.cycle === cycle ? updater(m) : m))
      : [...existing, updater({ cycle, focus: '', items: [] })];
    persist({ ...roadmap, months: nextMonths }, msg);
  };

  const handleConvertToDeliverable = async (item) => {
    if (!selectedClient || !item?.title) return;
    const created = await createAddOnDeliverable({
      client: selectedClient,
      title: item.title,
      serviceName: item.title,
      cycle,
      publishDate: toDateStr(new Date(Date.now() + 3 * 86400000)),
      isAddOn: false,
      offConfig,
      createdBy: currentUser?.uid,
    });
    updateCurrentMonth(
      (m) => ({
        ...m,
        items: (m.items || []).map((it) =>
          it.id === item.id ? { ...it, linkedDeliverableId: created.id } : it
        ),
      }),
      `Added "${item.title}" to ${formatCycleLabel(cycle)} Delivery Hub!`
    );
  };

  if (activeClients.length === 0) {
    return (
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px', textAlign: 'center', color: '#64748B' }}>
        No active clients yet. Add a client in Clients & Services first.
      </div>
    );
  }

  const reviewDue = roadmap?.nextReviewAt && roadmap.nextReviewAt <= todayStr;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Client Picker + Starter Draft */}
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          value={selectedClientId}
          onChange={(e) => setSelectedClientId(e.target.value)}
          style={{ flex: 1, minWidth: '170px', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', fontWeight: 700, background: '#FFFFFF' }}
        >
          {activeClients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        {isManager && (
          <button
            type="button"
            disabled={saving}
            onClick={generateStarterRoadmap}
            style={{ padding: '10px 12px', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #0066CC, #7C3AED)', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
          >
            <Sparkles size={14} /> Draft Roadmap
          </button>
        )}
      </div>

      {roadmap && (
        <>
          {reviewDue && (
            <div style={{ padding: '10px 14px', borderRadius: '12px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#B45309', fontSize: '12.5px', fontWeight: 700 }}>
              ⚠️ Roadmap review due ({roadmap.nextReviewAt}) for {selectedClient?.name}
            </div>
          )}

          {/* Objective, Audience, Review Date */}
          <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Target size={15} color="#0066CC" /> Strategy & Objective
            </div>
            <textarea
              rows={2}
              disabled={!isManager}
              placeholder="What are we achieving for this client? (e.g. 2x Instagram inquiries in 90 days)"
              value={roadmap.objective || ''}
              onChange={(e) => setRoadmap((p) => ({ ...p, objective: e.target.value }))}
              onBlur={() => isManager && persist(roadmap)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13.5px', boxSizing: 'border-box', resize: 'vertical' }}
            />
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="text"
                disabled={!isManager}
                placeholder="Target Audience..."
                value={roadmap.audience || ''}
                onChange={(e) => setRoadmap((p) => ({ ...p, audience: e.target.value }))}
                onBlur={() => isManager && persist(roadmap)}
                style={{ flex: 2, minWidth: '160px', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px' }}
              />
              <input
                type="date"
                disabled={!isManager}
                title="Next Roadmap Review Date"
                value={roadmap.nextReviewAt || ''}
                onChange={(e) => persist({ ...roadmap, nextReviewAt: e.target.value })}
                style={{ flex: 1, minWidth: '130px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px' }}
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
                      <button
                        type="button"
                        onClick={() => persist({ ...roadmap, pillars: roadmap.pillars.filter((_, idx) => idx !== i) })}
                        style={{ background: 'none', border: 'none', color: '#64748B', padding: 0, cursor: 'pointer', fontWeight: 800 }}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {isManager && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    placeholder="Add content pillar..."
                    value={pillarInput}
                    onChange={(e) => setPillarInput(e.target.value)}
                    style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
                  />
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
          </div>

          {/* KPIs */}
          <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Flag size={15} color="#16A34A" /> Monthly KPIs
            </div>
            {(roadmap.kpis || []).map((k) => (
              <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: '#F8FAFC' }}>
                <div style={{ flex: 1, fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>{k.name}</div>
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
                  placeholder="Now"
                  style={{ width: '64px', padding: '5px 7px', borderRadius: '7px', border: '1px solid #CBD5E1', fontSize: '12px', textAlign: 'center', fontWeight: 700 }}
                />
                <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 700 }}>/ {k.target}</span>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => persist({ ...roadmap, kpis: roadmap.kpis.filter((x) => x.id !== k.id) })}
                    style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 2 }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            {isManager && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <input type="text" placeholder="KPI (e.g. Leads)" value={kpiName} onChange={(e) => setKpiName(e.target.value)} style={{ flex: 2, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }} />
                <input type="text" placeholder="Target" value={kpiTarget} onChange={(e) => setKpiTarget(e.target.value)} style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }} />
                <button
                  type="button"
                  onClick={() => {
                    if (!kpiName.trim()) return;
                    persist({
                      ...roadmap,
                      kpis: [...(roadmap.kpis || []), { id: `kpi_${Date.now()}`, name: kpiName.trim(), target: kpiTarget.trim() || '100', current: '0' }],
                    });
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

          {/* Monthly Execution Plan (Linked to Delivery Hub) */}
          <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>
              {formatCycleLabel(cycle)} Plan
            </div>
            <input
              type="text"
              disabled={!isManager}
              placeholder="Month focus theme (e.g. Winter Offer Campaign)"
              value={currentMonthPlan.focus || ''}
              onChange={(e) => {
                const val = e.target.value;
                setRoadmap((p) => {
                  const months = p?.months || [];
                  const has = months.some((m) => m.cycle === cycle);
                  return {
                    ...p,
                    months: has
                      ? months.map((m) => (m.cycle === cycle ? { ...m, focus: val } : m))
                      : [...months, { cycle, focus: val, items: [] }],
                  };
                });
              }}
              onBlur={() => isManager && persist(roadmap)}
              style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px', fontWeight: 600, boxSizing: 'border-box' }}
            />

            {(currentMonthPlan.items || []).map((item) => (
              <div key={item.id} style={{ padding: '10px 12px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() =>
                      isManager &&
                      updateCurrentMonth((m) => ({
                        ...m,
                        items: (m.items || []).map((it) => (it.id === item.id ? { ...it, done: !it.done } : it)),
                      }))
                    }
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: item.done ? '#16A34A' : '#94A3B8' }}
                  >
                    <CheckCircle2 size={18} />
                  </button>
                  <span style={{ flex: 1, fontSize: '13.5px', fontWeight: 700, color: item.done ? '#94A3B8' : '#0F172A', textDecoration: item.done ? 'line-through' : 'none' }}>
                    {item.title}
                  </span>
                  {item.workLink && (
                    <button
                      type="button"
                      onClick={() => openWorkLink(item.workLink)}
                      style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: '7px', padding: '4px 8px', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                    >
                      <ExternalLink size={11} /> Link
                    </button>
                  )}
                </div>
                {isManager && !item.linkedDeliverableId && (
                  <button
                    type="button"
                    onClick={() => handleConvertToDeliverable(item)}
                    style={{ alignSelf: 'flex-start', background: '#F3E8FF', color: '#7C3AED', border: 'none', borderRadius: '7px', padding: '5px 9px', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Layers size={12} /> Send to Delivery Hub
                  </button>
                )}
                {item.linkedDeliverableId && (
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#16A34A' }}>✓ Tracked in Delivery Hub</span>
                )}
              </div>
            ))}

            {isManager && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px' }}>
                <input
                  type="text"
                  placeholder="Add roadmap step / campaign item..."
                  value={planItemTitle}
                  onChange={(e) => setPlanItemTitle(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px', boxSizing: 'border-box' }}
                />
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="url"
                    placeholder="Reference / Drive link (optional)"
                    value={planItemLink}
                    onChange={(e) => setPlanItemLink(e.target.value)}
                    style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!planItemTitle.trim()) return;
                      updateCurrentMonth((m) => ({
                        ...m,
                        items: [
                          ...(m.items || []),
                          { id: `rm_${Date.now()}`, title: planItemTitle.trim(), done: false, workLink: planItemLink.trim() },
                        ],
                      }));
                      setPlanItemTitle('');
                      setPlanItemLink('');
                    }}
                    style={{ padding: '8px 14px', borderRadius: '9px', border: 'none', background: '#0066CC', color: '#FFF', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
