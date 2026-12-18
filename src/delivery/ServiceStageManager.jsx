import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Edit3,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { isUserAdmin } from '../utils/permissions';
import { normalizeServiceKey } from './templates';
import { saveStageWorkflowsConfig } from './deliveryActions';
import { useAgencyServiceWorkflows } from './useAgencyServiceWorkflows';

const GROUP_COLORS = ['#0066CC', '#7C3AED', '#059669', '#EA580C', '#0EA5E9', '#EC4899', '#4F46E5'];

function makeEmptyWorkflow() {
  return {
    id: `wf_${Date.now().toString(36)}`,
    name: '',
    color: GROUP_COLORS[0],
    services: [],
    stages: [
      { key: 'step_1', label: 'Brief & Plan', durationDays: 1, needsVerify: false, defaultOwnerId: '' },
      { key: 'step_2', label: 'Create / Execute', durationDays: 1, needsVerify: true, defaultOwnerId: '' },
      { key: 'step_3', label: 'Deliver / Publish', durationDays: 1, needsVerify: false, defaultOwnerId: '' },
    ],
  };
}

/**
 * ServiceStageManagerPanel — Reusable Admin panel for:
 *   1. Managing ALL services the agency provides (auto-discovered from packages & clients + custom add)
 *   2. Creating/editing Common Stage Workflows
 *   3. Multi-selecting MANY services at once to share common stages & default stage owners
 */
export function ServiceStageManagerPanel({ compact = false }) {
  const { userData } = useAuth();
  const isAdmin = isUserAdmin(userData);
  const { workflows, serviceCatalog, agencyServices } = useAgencyServiceWorkflows(true);

  const [users, setUsers] = useState([]);
  const [editingWf, setEditingWf] = useState(null); // workflow draft being created/edited
  const [isNewWf, setIsNewWf] = useState(false);
  const [newServiceInput, setNewServiceInput] = useState('');
  const [modalNewService, setModalNewService] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [newStepInput, setNewStepInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setUsers(list);
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const userMap = useMemo(() => {
    const m = {};
    users.forEach((u) => {
      m[u.id] = (u.name || u.email || 'Member').split(' ')[0];
    });
    return m;
  }, [users]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const handleQuickAddCatalogService = async (e) => {
    e?.preventDefault();
    const clean = newServiceInput.trim();
    if (!clean || !isAdmin) return;
    const exists = serviceCatalog.some((s) => normalizeServiceKey(s) === normalizeServiceKey(clean));
    const nextCatalog = exists ? serviceCatalog : [...serviceCatalog, clean];
    await saveStageWorkflowsConfig(
      { stageWorkflows: workflows, serviceCatalog: nextCatalog },
      userData?.name || 'Admin'
    );
    setNewServiceInput('');
    showToast(`Added service "${clean}"`);
  };

  const openCreateGroup = () => {
    setIsNewWf(true);
    setServiceFilter('');
    setModalNewService('');
    setNewStepInput('');
    setEditingWf(makeEmptyWorkflow());
  };

  const openEditGroup = (wf) => {
    setIsNewWf(false);
    setServiceFilter('');
    setModalNewService('');
    setNewStepInput('');
    setEditingWf({
      id: wf.id,
      name: wf.name || '',
      color: wf.color || GROUP_COLORS[0],
      services: Array.isArray(wf.services) ? [...wf.services] : [],
      stages: (wf.stages || []).map((st, idx) => ({
        key: st.key || `step_${idx + 1}`,
        label: st.label || `Step ${idx + 1}`,
        durationDays: Number(st.durationDays) || 1,
        needsVerify: Boolean(st.needsVerify),
        defaultOwnerId: st.defaultOwnerId || st.ownerId || '',
      })),
    });
  };

  const handleDeleteGroup = async (wfId) => {
    if (!isAdmin || workflows.length <= 1) return;
    const next = workflows.filter((w) => w.id !== wfId);
    await saveStageWorkflowsConfig(
      { stageWorkflows: next, serviceCatalog },
      userData?.name || 'Admin'
    );
    showToast('Removed stage group');
  };

  const toggleServiceInDraft = (svcName) => {
    if (!editingWf) return;
    const key = normalizeServiceKey(svcName);
    const has = (editingWf.services || []).some((s) => normalizeServiceKey(s) === key);
    const nextServices = has
      ? editingWf.services.filter((s) => normalizeServiceKey(s) !== key)
      : [...(editingWf.services || []), svcName];
    setEditingWf({ ...editingWf, services: nextServices });
  };

  const handleAddInlineServiceToDraft = () => {
    const clean = modalNewService.trim();
    if (!clean || !editingWf) return;
    const key = normalizeServiceKey(clean);
    const alreadyInDraft = (editingWf.services || []).some((s) => normalizeServiceKey(s) === key);
    const nextDraftServices = alreadyInDraft ? editingWf.services : [...(editingWf.services || []), clean];
    setEditingWf({ ...editingWf, services: nextDraftServices });
    setModalNewService('');
  };

  const handleMoveStage = (idx, dir) => {
    if (!editingWf) return;
    const target = idx + dir;
    if (target < 0 || target >= editingWf.stages.length) return;
    const copy = [...editingWf.stages];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setEditingWf({ ...editingWf, stages: copy });
  };

  const handleAddStageToDraft = () => {
    const label = newStepInput.trim();
    if (!label || !editingWf) return;
    setEditingWf({
      ...editingWf,
      stages: [
        ...editingWf.stages,
        {
          key: `step_${Date.now().toString(36)}`,
          label,
          durationDays: 1,
          needsVerify: false,
          defaultOwnerId: '',
        },
      ],
    });
    setNewStepInput('');
  };

  const handleSaveDraft = async (e) => {
    e?.preventDefault();
    if (!editingWf || saving || !isAdmin) return;
    const cleanStages = (editingWf.stages || [])
      .filter((s) => String(s.label || '').trim() !== '')
      .map((s, idx) => ({
        key: s.key || `step_${idx + 1}`,
        label: String(s.label).trim(),
        durationDays: Math.max(1, Number(s.durationDays) || 1),
        needsVerify: Boolean(s.needsVerify),
        defaultOwnerId: s.defaultOwnerId || '',
      }));
    if (cleanStages.length === 0) return;

    const autoName =
      editingWf.name.trim() ||
      (editingWf.services?.length > 0
        ? `${editingWf.services[0]}${editingWf.services.length > 1 ? ` + ${editingWf.services.length - 1} more` : ''} Stages`
        : 'Custom Common Stages');

    const selectedKeys = new Set((editingWf.services || []).map(normalizeServiceKey));

    // Remove newly claimed services from other stage groups so each service maps cleanly to 1 stage chain
    const cleanedOthers = workflows
      .filter((w) => w.id !== editingWf.id)
      .map((w) => ({
        ...w,
        services: (w.services || []).filter((svc) => !selectedKeys.has(normalizeServiceKey(svc))),
      }));

    const savedGroup = {
      id: editingWf.id,
      name: autoName,
      color: editingWf.color || GROUP_COLORS[0],
      services: editingWf.services || [],
      stages: cleanStages,
    };

    const nextWorkflows = isNewWf
      ? [savedGroup, ...cleanedOthers]
      : workflows.map((w) => {
          if (w.id === editingWf.id) return savedGroup;
          return {
            ...w,
            services: (w.services || []).filter((svc) => !selectedKeys.has(normalizeServiceKey(svc))),
          };
        });

    // Also persist any newly typed services into serviceCatalog
    const catalogKeys = new Set(serviceCatalog.map(normalizeServiceKey));
    const nextCatalog = [...serviceCatalog];
    (editingWf.services || []).forEach((s) => {
      const k = normalizeServiceKey(s);
      if (k && !catalogKeys.has(k)) {
        catalogKeys.add(k);
        nextCatalog.push(s);
      }
    });

    setSaving(true);
    try {
      await saveStageWorkflowsConfig(
        { stageWorkflows: nextWorkflows, serviceCatalog: nextCatalog },
        userData?.name || 'Admin'
      );
      setEditingWf(null);
      showToast(`Saved "${autoName}" (${savedGroup.services.length} services linked)`);
    } finally {
      setSaving(false);
    }
  };

  // All selectable services inside the modal (catalog + live discovered + any newly typed in draft)
  const modalServiceOptions = useMemo(() => {
    const map = new Map();
    agencyServices.forEach((s) => {
      map.set(s.key, { name: s.name, key: s.key, ownerWfId: s.workflowId, ownerWfName: s.workflowName, explicitlyMapped: s.explicitlyMapped });
    });
    (editingWf?.services || []).forEach((raw) => {
      const k = normalizeServiceKey(raw);
      if (k && !map.has(k)) {
        map.set(k, { name: raw, key: k, ownerWfId: editingWf.id, ownerWfName: editingWf.name, explicitlyMapped: true });
      }
    });
    const q = serviceFilter.trim().toLowerCase();
    return Array.from(map.values())
      .filter((item) => !q || item.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [agencyServices, editingWf, serviceFilter]);

  return (
    <div style={{ padding: compact ? '0' : '6px 14px 100px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {toast && (
        <div style={{ padding: '9px 12px', borderRadius: '11px', background: '#0F172A', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '7px' }}>
          <CheckCircle2 size={15} color="#34D399" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Action Header */}
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '13px 14px', border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>
              Services &amp; Common Stages ({agencyServices.length} Services)
            </div>
            <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>
              Select many services to share one common step-by-step workflow
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateGroup}
              style={{
                flexShrink: 0,
                padding: '8px 12px',
                borderRadius: '10px',
                border: 'none',
                background: '#0066CC',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> New Stage Flow
            </button>
          )}
        </div>

        {/* Quick Add Service Name to Agency Catalog */}
        {isAdmin && (
          <form onSubmit={handleQuickAddCatalogService} style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              value={newServiceInput}
              onChange={(e) => setNewServiceInput(e.target.value)}
              placeholder="+ Add a service you provide (e.g. 3D Reel, Menu Card, SEO)..."
              style={{
                flex: 1,
                padding: '8px 11px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                fontSize: '13px',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={!newServiceInput.trim()}
              style={{
                padding: '8px 13px',
                borderRadius: '10px',
                border: 'none',
                background: newServiceInput.trim() ? '#0F172A' : '#CBD5E1',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: newServiceInput.trim() ? 'pointer' : 'not-allowed',
              }}
            >
              Add Service
            </button>
          </form>
        )}
      </div>

      {/* Common Stage Workflow Cards */}
      {workflows.map((wf) => {
        const linkedServices = agencyServices.filter((s) => s.workflowId === wf.id);
        const color = wf.color || '#0066CC';
        return (
          <div
            key={wf.id}
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              padding: '13px 14px',
              border: '1px solid rgba(15,23,42,0.07)',
              boxShadow: '0 1px 4px rgba(15,23,42,0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <span style={{ width: 28, height: 28, borderRadius: '9px', background: `${color}18`, color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Layers size={15} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F172A' }}>{wf.name}</div>
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>
                    {linkedServices.length} service{linkedServices.length === 1 ? '' : 's'} · {(wf.stages || []).length} steps
                  </div>
                </div>
              </div>

              {isAdmin && (
                <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => openEditGroup(wf)}
                    style={{ padding: '6px 10px', borderRadius: '9px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Edit3 size={12} /> Edit &amp; Pick Services
                  </button>
                  {workflows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(wf.id)}
                      style={{ padding: '6px 8px', borderRadius: '9px', border: 'none', background: '#FEF2F2', color: '#DC2626', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                      title="Delete stage group"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Services using this common stage chain */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {linkedServices.length === 0 ? (
                <span style={{ fontSize: '12px', color: '#94A3B8', fontStyle: 'italic' }}>
                  No services selected yet — tap &ldquo;Edit &amp; Pick Services&rdquo; to link services
                </span>
              ) : (
                linkedServices.map((svc) => (
                  <span
                    key={svc.key}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background: `${color}14`,
                      color,
                      fontSize: '11.5px',
                      fontWeight: 800,
                    }}
                  >
                    {svc.name}
                  </span>
                ))
              )}
            </div>

            {/* Ordered steps preview */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px', paddingTop: '4px', borderTop: '1px solid #F1F5F9' }}>
              {(wf.stages || []).map((st, idx) => {
                const ownerName = st.defaultOwnerId ? userMap[st.defaultOwnerId] : '';
                return (
                  <React.Fragment key={st.key || idx}>
                    <span
                      style={{
                        padding: '4px 8px',
                        borderRadius: '8px',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#1E293B',
                      }}
                    >
                      {idx + 1}. {st.label}
                      {ownerName ? ` (${ownerName})` : ''}
                    </span>
                    {idx < wf.stages.length - 1 && (
                      <span style={{ color: '#94A3B8', fontSize: '12px', fontWeight: 800 }}>→</span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Create / Edit Common Stage Workflow Bottom Sheet */}
      {editingWf &&
        createPortal(
          <div
            onClick={() => !saving && setEditingWf(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15,23,42,0.55)',
              backdropFilter: 'blur(4px)',
              zIndex: 10105,
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: '540px',
                maxHeight: '90dvh',
                background: '#F2F2F7',
                borderRadius: '24px 24px 0 0',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 -12px 42px rgba(15,23,42,0.28)',
              }}
            >
              <div style={{ background: '#FFFFFF', padding: '12px 16px', borderBottom: '0.5px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>
                    {isNewWf ? 'Create Common Stage Flow' : 'Edit Common Stage Flow'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>
                    Pick 1 or many services that follow these exact steps
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingWf(null)}
                  style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form
                onSubmit={handleSaveDraft}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  WebkitOverflowScrolling: 'touch',
                  padding: '14px 16px calc(36px + env(safe-area-inset-bottom))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                {/* 1. Workflow Name & Color */}
                <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase' }}>
                    1. Common Stage Flow Name
                  </div>
                  <input
                    type="text"
                    value={editingWf.name}
                    onChange={(e) => setEditingWf({ ...editingWf, name: e.target.value })}
                    placeholder="e.g. Graphic & Banner Flow, Video Shoot Flow, Web & SEO..."
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', fontWeight: 700, boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', gap: '7px', marginTop: '9px', alignItems: 'center' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B' }}>Color:</span>
                    {GROUP_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEditingWf({ ...editingWf, color: c })}
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          border: editingWf.color === c ? '2.5px solid #0F172A' : '2px solid #FFFFFF',
                          background: c,
                          cursor: 'pointer',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* 2. Multi-Select Many Services for Common Stages */}
                <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                      2. Select Services Using These Common Stages ({editingWf.services?.length || 0} selected)
                    </span>
                  </div>

                  {/* Search + Add New Service Inline */}
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
                      <Search size={13} color="#94A3B8" />
                      <input
                        type="text"
                        value={serviceFilter}
                        onChange={(e) => setServiceFilter(e.target.value)}
                        placeholder="Filter services..."
                        style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '12.5px', width: '100%' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      value={modalNewService}
                      onChange={(e) => setModalNewService(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddInlineServiceToDraft();
                        }
                      }}
                      placeholder="+ Create & select new service (e.g. Menu Design)"
                      style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none' }}
                    />
                    <button
                      type="button"
                      onClick={handleAddInlineServiceToDraft}
                      style={{ padding: '7px 11px', borderRadius: '9px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      + Add
                    </button>
                  </div>

                  {/* Multi-select service chips */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '190px', overflowY: 'auto', padding: '2px 0' }}>
                    {modalServiceOptions.map((svc) => {
                      const selected = (editingWf.services || []).some(
                        (s) => normalizeServiceKey(s) === svc.key
                      );
                      const inOtherGroup =
                        !selected && svc.explicitlyMapped && svc.ownerWfId && svc.ownerWfId !== editingWf.id;
                      return (
                        <button
                          key={svc.key}
                          type="button"
                          onClick={() => toggleServiceInDraft(svc.name)}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '999px',
                            border: selected
                              ? `1.5px solid ${editingWf.color || '#0066CC'}`
                              : '1px solid #CBD5E1',
                            background: selected ? editingWf.color || '#0066CC' : '#F8FAFC',
                            color: selected ? '#FFFFFF' : '#1E293B',
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                          }}
                        >
                          {selected && <Check size={12} />}
                          <span>{svc.name}</span>
                          {inOtherGroup && (
                            <span style={{ fontSize: '10px', opacity: 0.65, fontWeight: 600 }}>
                              ({svc.ownerWfName.split(' ')[0]})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Ordered Common Stages + Default Teammate */}
                <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                    3. Common Steps (In Order) &amp; Default Owner
                  </div>

                  {editingWf.stages.map((st, idx) => (
                    <div
                      key={st.key || idx}
                      style={{
                        padding: '8px 9px',
                        borderRadius: '11px',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ width: 21, height: 21, borderRadius: '50%', background: `${editingWf.color || '#0066CC'}18`, color: editingWf.color || '#0066CC', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={st.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingWf({
                              ...editingWf,
                              stages: editingWf.stages.map((x, i) => (i === idx ? { ...x, label: val } : x)),
                            });
                          }}
                          placeholder="Step name (e.g. Shoot, Design, Review)"
                          style={{ flex: 1, minWidth: 0, border: '1px solid #E2E8F0', borderRadius: '8px', padding: '6px 8px', background: '#FFFFFF', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveStage(idx, -1)}
                          style={{ border: 'none', background: '#FFFFFF', color: idx === 0 ? '#CBD5E1' : '#475569', borderRadius: '6px', padding: '4px', cursor: idx === 0 ? 'default' : 'pointer' }}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === editingWf.stages.length - 1}
                          onClick={() => handleMoveStage(idx, 1)}
                          style={{ border: 'none', background: '#FFFFFF', color: idx === editingWf.stages.length - 1 ? '#CBD5E1' : '#475569', borderRadius: '6px', padding: '4px', cursor: idx === editingWf.stages.length - 1 ? 'default' : 'pointer' }}
                        >
                          <ArrowDown size={13} />
                        </button>
                        {editingWf.stages.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingWf({
                                ...editingWf,
                                stages: editingWf.stages.filter((_, i) => i !== idx),
                              })
                            }
                            style={{ border: 'none', background: '#FEF2F2', color: '#DC2626', borderRadius: '6px', padding: '4px', cursor: 'pointer' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingLeft: '27px' }}>
                        <select
                          value={st.defaultOwnerId || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingWf({
                              ...editingWf,
                              stages: editingWf.stages.map((x, i) => (i === idx ? { ...x, defaultOwnerId: val } : x)),
                            });
                          }}
                          style={{ flex: 1, padding: '5px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '12px', fontWeight: 700, color: st.defaultOwnerId ? '#0066CC' : '#64748B' }}
                        >
                          <option value="">Default Owner: Anyone</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name || u.email}
                            </option>
                          ))}
                        </select>

                        <select
                          value={st.durationDays || 1}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setEditingWf({
                              ...editingWf,
                              stages: editingWf.stages.map((x, i) => (i === idx ? { ...x, durationDays: val } : x)),
                            });
                          }}
                          style={{ width: '64px', padding: '5px 6px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '12px', fontWeight: 700 }}
                        >
                          {[1, 2, 3, 4, 5, 7].map((d) => (
                            <option key={d} value={d}>
                              {d}d
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() =>
                            setEditingWf({
                              ...editingWf,
                              stages: editingWf.stages.map((x, i) =>
                                i === idx ? { ...x, needsVerify: !x.needsVerify } : x
                              ),
                            })
                          }
                          style={{
                            padding: '5px 8px',
                            borderRadius: '8px',
                            border: st.needsVerify ? '1px solid #7C3AED' : '1px solid #E2E8F0',
                            background: st.needsVerify ? '#F5F3FF' : '#FFFFFF',
                            color: st.needsVerify ? '#6D28D9' : '#64748B',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            cursor: 'pointer',
                          }}
                        >
                          <ShieldCheck size={12} /> Verify
                        </button>
                      </div>
                    </div>
                  ))}

                  <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                    <input
                      type="text"
                      value={newStepInput}
                      onChange={(e) => setNewStepInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddStageToDraft();
                        }
                      }}
                      placeholder="+ Type new step name (e.g. Voiceover, Client Approval)..."
                      style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none' }}
                    />
                    <button
                      type="button"
                      onClick={handleAddStageToDraft}
                      style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#EDE9FE', color: '#6D28D9', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      + Add Step
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || editingWf.stages.length === 0}
                  style={{
                    width: '100%',
                    padding: '14px',
                    borderRadius: '14px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #0066CC, #0052A3)',
                    color: '#FFFFFF',
                    fontSize: '14.5px',
                    fontWeight: 800,
                    cursor: saving ? 'not-allowed' : 'pointer',
                    boxShadow: '0 6px 18px rgba(0,102,204,0.25)',
                  }}
                >
                  {saving
                    ? 'Saving Common Stages...'
                    : `Save Common Stages (${editingWf.services?.length || 0} Services Linked)`}
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/**
 * Global listener modal so Admin can tap "Manage Services & Stages" right inside Give Work
 * (or anywhere in the app via `window.dispatchEvent(new CustomEvent('open-service-stage-manager'))`).
 */
export default function ServiceStageManagerModal() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('open-service-stage-manager', onOpen);
    return () => window.removeEventListener('open-service-stage-manager', onOpen);
  }, []);

  if (!open) return null;

  return createPortal(
    <div
      onClick={() => setOpen(false)}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.54)',
        backdropFilter: 'blur(4px)',
        zIndex: 10100,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '540px',
          maxHeight: '90dvh',
          background: '#F2F2F7',
          borderRadius: '24px 24px 0 0',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 -12px 42px rgba(15,23,42,0.26)',
        }}
      >
        <div style={{ background: '#FFFFFF', padding: '12px 16px', borderBottom: '0.5px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>
              Agency Services &amp; Common Stages
            </div>
            <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>
              Create services &amp; link multiple services to common steps
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '12px 14px calc(32px + env(safe-area-inset-bottom))' }}>
          <ServiceStageManagerPanel compact />
        </div>
      </div>
    </div>,
    document.body
  );
}
