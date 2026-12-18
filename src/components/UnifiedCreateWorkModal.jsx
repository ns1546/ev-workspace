import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDoc, collection, onSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Layers,
  Plus,
  Search,
  Settings,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { isUserAdmin } from '../utils/permissions';
import { getTemplateById, normalizeServiceKey } from '../delivery/templates';
import { formatCycle, toDateStr } from '../delivery/engine';
import { createAddOnDeliverable } from '../delivery/deliveryActions';
import { useAgencyServiceWorkflows } from '../delivery/useAgencyServiceWorkflows';
import AutoGrowTextarea from './AutoGrowTextarea';

function addDaysStr(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

/**
 * UnifiedCreateWorkModal — ONE single, ultra-simple "+ Give Work" sheet used across the entire app.
 *   1. Single Task (1 Person)
 *   2. Step-by-Step Team — driven dynamically by ALL services your agency provides
 *      (client's own package services + all agency services & Admin-created common stage flows).
 */
export default function UnifiedCreateWorkModal() {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const { logActivity } = useActivity();
  const isAdmin = isUserAdmin(userData);
  const role = (userData?.role || '').toLowerCase();
  const canAssignOthers = isAdmin || role === 'manager' || role === 'lead' || role === 'partner';

  const [isOpen, setIsOpen] = useState(false);
  const [workMode, setWorkMode] = useState('single'); // 'single' | 'steps'
  const [users, setUsers] = useState([]);

  const {
    workflows,
    agencyServices,
    clients,
    clientServicesMap,
    getStagesForService,
  } = useAgencyServiceWorkflows(true);

  // Shared fields
  const [clientId, setClientId] = useState('');
  const [title, setTitle] = useState('');
  const [autoFilledTitle, setAutoFilledTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [duePreset, setDuePreset] = useState('flexible'); // 'today' | 'tomorrow' | '3days' | 'flexible' | 'custom'
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [isExtraWork, setIsExtraWork] = useState(true);

  // Single task assignee
  const [assigneeId, setAssigneeId] = useState('');

  // Step-by-step service & stage fields
  const [selectedServiceName, setSelectedServiceName] = useState('');
  const [activeWorkflowName, setActiveWorkflowName] = useState('');
  const [templateId, setTemplateId] = useState('graphic');
  const [serviceSearch, setServiceSearch] = useState('');
  const [showAllServices, setShowAllServices] = useState(false);
  const [steps, setSteps] = useState(() =>
    (getTemplateById('graphic')?.stages || []).map((s) => ({
      ...s,
      ownerId: s.defaultOwnerId || '',
    }))
  );
  const [newStepName, setNewStepName] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [touchStartY, setTouchStartY] = useState(null);

  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      setUsers(list);
    });
    return () => unsubUsers();
  }, [currentUser?.uid]);

  const selectServiceForSteps = (svcName, forClientId = clientId) => {
    setSelectedServiceName(svcName);
    const resolved = getStagesForService(svcName, forClientId);
    setTemplateId(resolved.templateId);
    setActiveWorkflowName(resolved.workflowName);
    setSteps(resolved.stages);

    // Pre-fill title if empty or previously auto-filled from another service chip
    setTitle((prev) => {
      if (!prev.trim() || prev.trim() === autoFilledTitle) {
        setAutoFilledTitle(svcName);
        return svcName;
      }
      return prev;
    });
  };

  useEffect(() => {
    const onOpen = (e) => {
      const detail = e?.detail || {};
      const nextClientId = detail.clientId || '';
      setWorkMode(detail.mode === 'steps' ? 'steps' : 'single');
      setClientId(nextClientId);
      setTitle(detail.title || '');
      setAutoFilledTitle('');
      setNotes('');
      setServiceSearch('');
      setShowAllServices(false);
      setPriority('Medium');
      setIsExtraWork(true);
      if (detail.mode === 'steps') {
        setDuePreset('flexible');
        setDueDate('');
        const clientSvcs = nextClientId ? clientServicesMap[nextClientId] || [] : [];
        const initialSvc =
          detail.serviceName ||
          clientSvcs[0]?.name ||
          agencyServices[0]?.name ||
          'Graphics';
        selectServiceForSteps(initialSvc, nextClientId);
      } else {
        setDuePreset('today');
        setDueDate(toDateStr(new Date()));
      }
      setAssigneeId(detail.assigneeId || (!canAssignOthers ? currentUser?.uid || '' : ''));
      setIsOpen(true);
    };
    window.addEventListener('open-give-work', onOpen);
    return () => window.removeEventListener('open-give-work', onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAssignOthers, currentUser?.uid, agencyServices.length]);

  const selectDuePreset = (preset) => {
    setDuePreset(preset);
    if (preset === 'today') setDueDate(toDateStr(new Date()));
    else if (preset === 'tomorrow') setDueDate(addDaysStr(1));
    else if (preset === '3days') setDueDate(addDaysStr(3));
    else if (preset === 'flexible') setDueDate('');
  };

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  // Ordered service options: selected client's package services FIRST, then all other agency services
  const orderedServiceOptions = useMemo(() => {
    const clientSvcs = clientId ? clientServicesMap[clientId] || [] : [];
    const clientKeys = new Set();
    const clientItems = [];

    clientSvcs.forEach((s) => {
      const clean = String(s.name || '').trim();
      const key = normalizeServiceKey(clean);
      if (clean && !clientKeys.has(key)) {
        clientKeys.add(key);
        const resolved = getStagesForService(clean, clientId);
        clientItems.push({
          key,
          name: clean,
          isClientService: true,
          workflowName: resolved.workflowName,
          stepCount: resolved.stages.length,
        });
      }
    });

    const otherItems = agencyServices
      .filter((s) => !clientKeys.has(s.key))
      .map((s) => ({
        key: s.key,
        name: s.name,
        isClientService: false,
        workflowName: s.workflowName,
        stepCount: (s.stages || []).length,
      }));

    const combined = [...clientItems, ...otherItems];
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        String(item.workflowName || '').toLowerCase().includes(q)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, clientServicesMap, agencyServices, serviceSearch, workflows]);

  const showQuickToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const handleAddCustomStep = () => {
    const label = newStepName.trim();
    if (!label) return;
    const key = `step_${Date.now().toString(36)}`;
    setSteps((prev) => [...prev, { key, label, durationDays: 1, ownerId: '' }]);
    setNewStepName('');
  };

  const handleRemoveStep = (idx) => {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || saving) return;

    setSaving(true);
    try {
      if (workMode === 'single') {
        const finalAssignee = canAssignOthers ? assigneeId || null : currentUser?.uid || null;
        const assigneeObj = users.find((u) => u.id === finalAssignee);
        const now = Date.now();
        await addDoc(collection(db, 'tasks'), {
          type: 'standalone',
          clientId: clientId || null,
          taskName: cleanTitle,
          description: notes.trim(),
          assigneeId: finalAssignee,
          priority: priority || 'Medium',
          dueDate: duePreset === 'flexible' ? '' : dueDate || '',
          status: finalAssignee ? 'Pending' : 'To Do',
          assignedBy: currentUser?.uid || null,
          assignedByName: userData?.name || 'Admin',
          assignedAt: finalAssignee ? now : null,
          createdAt: now,
        });

        if (finalAssignee && finalAssignee !== currentUser?.uid) {
          sendNotification?.({
            title: 'New Work Assigned',
            body: `${userData?.name || 'Admin'} gave you: "${cleanTitle}"${selectedClient ? ` (${selectedClient.name})` : ''}`,
            module: 'myday',
            targetUid: finalAssignee,
            type: 'info',
          });
        }

        logActivity?.({
          action: 'CREATE_TASK',
          module: 'evoboard',
          detail: `Gave work "${cleanTitle}" to ${assigneeObj?.name || 'Unassigned'}`,
        });

        setIsOpen(false);
        showQuickToast(
          assigneeObj
            ? `Sent "${cleanTitle}" to ${assigneeObj.name.split(' ')[0]}'s My Day!`
            : `Created "${cleanTitle}" in Unassigned Tasks`
        );
      } else {
        const pubDate = duePreset === 'flexible' ? '' : (dueDate || '');
        const stageOwners = {};
        const customStages = steps.map((s, idx) => {
          const key = s.key || `stage_${idx + 1}`;
          if (s.ownerId) stageOwners[key] = s.ownerId;
          return {
            key,
            label: s.label || `Step ${idx + 1}`,
            durationDays: Number(s.durationDays || s.days) > 0 ? Number(s.durationDays || s.days) : 1,
            role: s.role || 'Team',
            needsVerify: Boolean(s.needsVerify),
          };
        });

        const created = await createAddOnDeliverable({
          client: selectedClient || { id: 'internal', name: 'Internal / Office' },
          title: cleanTitle,
          serviceName: selectedServiceName || cleanTitle,
          templateId,
          customStages,
          cycle: pubDate ? pubDate.slice(0, 7) : formatCycle(new Date()),
          publishDate: pubDate,
          description: notes.trim(),
          isAddOn: isExtraWork,
          stageOwners,
          createdBy: currentUser?.uid || null,
        });

        const firstStage = created.stages?.[0];
        if (firstStage?.ownerId && firstStage.ownerId !== currentUser?.uid) {
          sendNotification?.({
            title: `Step 1 Ready: ${firstStage.label}`,
            body: `${selectedClient?.name || 'Internal'} · "${cleanTitle}" is ready in your My Day.`,
            module: 'myday',
            targetUid: firstStage.ownerId,
            type: 'info',
          });
        }

        logActivity?.({
          action: 'CREATE_DELIVERABLE',
          module: 'evoboard',
          detail: `Created ${customStages.length}-step work "${cleanTitle}" (${selectedServiceName || 'Custom'})`,
        });

        setIsOpen(false);
        const firstOwner = users.find((u) => u.id === firstStage?.ownerId);
        showQuickToast(
          firstOwner
            ? `Started "${cleanTitle}" — Step 1 sent to ${firstOwner.name.split(' ')[0]}'s My Day!`
            : `Created ${customStages.length}-step work "${cleanTitle}"!`
        );
      }
    } catch (err) {
      console.error('Give work failed:', err);
      showQuickToast('Could not save work. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const visibleServices = showAllServices || serviceSearch.trim()
    ? orderedServiceOptions
    : orderedServiceOptions.slice(0, 8);

  return (
    <>
      {toast &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              bottom: 'calc(84px + env(safe-area-inset-bottom))',
              left: '50%',
              transform: 'translateX(-50%)',
              background: '#0F172A',
              color: '#FFFFFF',
              padding: '10px 16px',
              borderRadius: '999px',
              fontSize: '13px',
              fontWeight: 700,
              boxShadow: '0 8px 24px rgba(15,23,42,0.28)',
              zIndex: 10110,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              maxWidth: '90vw',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <CheckCircle2 size={15} color="#34D399" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{toast}</span>
          </div>,
          document.body
        )}

      {isOpen &&
        createPortal(
          <div
            onClick={() => !saving && setIsOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15,23,42,0.52)',
              backdropFilter: 'blur(4px)',
              zIndex: 10095,
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => setTouchStartY(e.touches[0].clientY)}
              onTouchEnd={(e) => {
                if (touchStartY !== null) {
                  const dy = e.changedTouches[0].clientY - touchStartY;
                  if (dy > 85 && !saving) setIsOpen(false);
                }
                setTouchStartY(null);
              }}
              style={{
                width: '100%',
                maxWidth: '520px',
                maxHeight: '90dvh',
                background: '#F2F2F7',
                borderRadius: '24px 24px 0 0',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 -12px 42px rgba(15,23,42,0.25)',
                animation: 'mobile-page-in 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {/* Drag Handle + Header */}
              <div style={{ background: '#FFFFFF', padding: '8px 16px 12px', borderBottom: '0.5px solid #E2E8F0', flexShrink: 0 }}>
                <div style={{ width: 38, height: 4, borderRadius: 99, background: '#CBD5E1', margin: '0 auto 10px' }} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>Give Work</div>
                    <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B' }}>
                      Goes straight to your teammate&apos;s My Day &amp; Tasks board
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* 2-Mode Switcher: Single Task vs Step-by-Step */}
                <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#F1F5F9', padding: '4px', borderRadius: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setWorkMode('single')}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: 'none',
                      background: workMode === 'single' ? '#FFFFFF' : 'transparent',
                      color: workMode === 'single' ? '#0066CC' : '#64748B',
                      boxShadow: workMode === 'single' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <Zap size={14} /> Single Task (1 Person)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkMode('steps');
                      if (duePreset === 'today') {
                        setDuePreset('flexible');
                        setDueDate('');
                      }
                      if (!selectedServiceName && orderedServiceOptions.length > 0) {
                        selectServiceForSteps(orderedServiceOptions[0].name, clientId);
                      }
                    }}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: 'none',
                      background: workMode === 'steps' ? '#FFFFFF' : 'transparent',
                      color: workMode === 'steps' ? '#7C3AED' : '#64748B',
                      boxShadow: workMode === 'steps' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <Layers size={14} /> Step-by-Step Service
                  </button>
                </div>
              </div>

              {/* Scrollable Form Body */}
              <form
                onSubmit={handleSubmit}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  WebkitOverflowScrolling: 'touch',
                  padding: '14px 16px calc(32px + env(safe-area-inset-bottom))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                {/* 1. Client Picker */}
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    1. Which Client?
                  </div>
                  <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                    <button
                      type="button"
                      onClick={() => setClientId('')}
                      style={{
                        flexShrink: 0,
                        padding: '7px 12px',
                        borderRadius: '999px',
                        border: !clientId ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.1)',
                        background: !clientId ? '#EFF6FF' : '#FFFFFF',
                        color: !clientId ? '#0066CC' : '#334155',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Internal / Office
                    </button>
                    {clients.map((c) => {
                      const active = clientId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setClientId(c.id);
                            if (workMode === 'steps') {
                              const cSvcs = clientServicesMap[c.id] || [];
                              if (cSvcs.length > 0) {
                                selectServiceForSteps(cSvcs[0].name, c.id);
                              }
                            }
                          }}
                          style={{
                            flexShrink: 0,
                            padding: '7px 12px',
                            borderRadius: '999px',
                            border: active ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.1)',
                            background: active ? '#0066CC' : '#FFFFFF',
                            color: active ? '#FFFFFF' : '#334155',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2A (Step-by-Step): Pick Service You Provide -> Auto-Loads Its Common Stages! */}
                {workMode === 'steps' && (
                  <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        2. Pick Service ({orderedServiceOptions.length} Available)
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            window.dispatchEvent(new CustomEvent('open-service-stage-manager'))
                          }
                          style={{
                            padding: '4px 9px',
                            borderRadius: '8px',
                            border: '1px solid #DDD6FE',
                            background: '#F5F3FF',
                            color: '#6D28D9',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                          }}
                        >
                          <Settings size={12} /> Manage Services &amp; Stages
                        </button>
                      )}
                    </div>

                    {/* Quick search across all agency services */}
                    {orderedServiceOptions.length > 6 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
                        <Search size={13} color="#94A3B8" />
                        <input
                          type="text"
                          value={serviceSearch}
                          onChange={(e) => setServiceSearch(e.target.value)}
                          placeholder="Search any service (Graphics, Banner, Reels, SEO, Boost)..."
                          style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '12.5px', width: '100%' }}
                        />
                        {serviceSearch && (
                          <button
                            type="button"
                            onClick={() => setServiceSearch('')}
                            style={{ border: 'none', background: 'transparent', color: '#64748B', padding: 0, cursor: 'pointer', display: 'flex' }}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    )}

                    {/* All agency / client services chips */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {visibleServices.map((svc) => {
                        const active =
                          normalizeServiceKey(selectedServiceName) === svc.key;
                        return (
                          <button
                            key={svc.key}
                            type="button"
                            onClick={() => selectServiceForSteps(svc.name, clientId)}
                            style={{
                              padding: '6px 11px',
                              borderRadius: '999px',
                              border: active
                                ? '1.5px solid #7C3AED'
                                : svc.isClientService
                                ? '1px solid #93C5FD'
                                : '1px solid #E2E8F0',
                              background: active
                                ? '#7C3AED'
                                : svc.isClientService
                                ? '#EFF6FF'
                                : '#F8FAFC',
                              color: active
                                ? '#FFFFFF'
                                : svc.isClientService
                                ? '#0066CC'
                                : '#1E293B',
                              fontSize: '12px',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              cursor: 'pointer',
                            }}
                          >
                            <span>{svc.name}</span>
                            <span
                              style={{
                                fontSize: '10px',
                                opacity: active ? 0.85 : 0.65,
                                fontWeight: 700,
                              }}
                            >
                              · {svc.stepCount}st
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {!serviceSearch.trim() && orderedServiceOptions.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setShowAllServices((v) => !v)}
                        style={{
                          alignSelf: 'flex-start',
                          padding: '4px 10px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#F1F5F9',
                          color: '#0066CC',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer',
                        }}
                      >
                        {showAllServices ? (
                          <>
                            <ChevronUp size={13} /> Show Fewer Services
                          </>
                        ) : (
                          <>
                            <ChevronDown size={13} /> Show All {orderedServiceOptions.length} Services
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Work Title / Details */}
                <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {workMode === 'steps' ? '3. Work Title / Topic *' : '2. What Work Needs to Be Done? *'}
                  </div>
                  <AutoGrowTextarea
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      workMode === 'single'
                        ? 'e.g. Design Friday offer poster for Facebook page...'
                        : 'e.g. Eid Promo Reel Video #1 or Pet Website Banner'
                    }
                    minRows={2}
                    maxHeight={130}
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #E2E8F0',
                      borderRadius: '10px',
                      padding: '10px 12px',
                      fontSize: '14.5px',
                      fontWeight: 600,
                      background: '#F8FAFC',
                    }}
                  />
                  <div style={{ marginTop: '8px' }}>
                    <AutoGrowTextarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional extra instructions, reference link, or client brief..."
                      minRows={1}
                      maxHeight={110}
                      style={{
                        width: '100%',
                        border: '1px solid #E2E8F0',
                        borderRadius: '10px',
                        padding: '8px 12px',
                        fontSize: '13px',
                        background: '#FFFFFF',
                      }}
                    />
                  </div>
                  {workMode === 'steps' && (
                    <div style={{ marginTop: '8px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#F1F5F9', padding: '4px', borderRadius: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setIsExtraWork(false)}
                        style={{ padding: '6px', borderRadius: '7px', border: 'none', background: !isExtraWork ? '#FFFFFF' : 'transparent', color: !isExtraWork ? '#0066CC' : '#64748B', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        📦 Package Work
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsExtraWork(true)}
                        style={{ padding: '6px', borderRadius: '7px', border: 'none', background: isExtraWork ? '#FFFFFF' : 'transparent', color: isExtraWork ? '#EA580C' : '#64748B', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        ⚡ Extra / Add-On
                      </button>
                    </div>
                  )}
                </div>

                {/* Single Task: Pick Teammate */}
                {workMode === 'single' && canAssignOthers && (
                  <div>
                    <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      3. Who Will Do It?
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setAssigneeId('')}
                        style={{
                          padding: '7px 11px',
                          borderRadius: '10px',
                          border: !assigneeId ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.1)',
                          background: !assigneeId ? '#EFF6FF' : '#FFFFFF',
                          color: !assigneeId ? '#0066CC' : '#475569',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Assign Later
                      </button>
                      {users.map((u) => {
                        const active = assigneeId === u.id;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => setAssigneeId(u.id)}
                            style={{
                              padding: '7px 11px',
                              borderRadius: '10px',
                              border: active ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.1)',
                              background: active ? '#0066CC' : '#FFFFFF',
                              color: active ? '#FFFFFF' : '#0F172A',
                              fontSize: '12.5px',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              cursor: 'pointer',
                            }}
                          >
                            <User size={12} />
                            {(u.name || u.email || 'Member').split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Step-by-Step: Auto-Loaded Common Stages + Per-Step Owner */}
                {workMode === 'steps' && (
                  <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px', gap: '6px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        4. Steps &amp; Who Does Each Step
                      </span>
                      {activeWorkflowName && (
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#6D28D9', background: '#F5F3FF', padding: '2px 8px', borderRadius: '999px' }}>
                          {activeWorkflowName}
                        </span>
                      )}
                    </div>

                    {/* Step rows */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {steps.map((st, idx) => (
                        <div
                          key={st.key || idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            padding: '7px 9px',
                            borderRadius: '10px',
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                          }}
                        >
                          <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#EDE9FE', color: '#6D28D9', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={st.label}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSteps((prev) => prev.map((item, i) => (i === idx ? { ...item, label: val } : item)));
                            }}
                            style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', fontSize: '13px', fontWeight: 700, color: '#0F172A', outline: 'none' }}
                          />
                          <select
                            value={st.ownerId || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSteps((prev) => prev.map((item, i) => (i === idx ? { ...item, ownerId: val } : item)));
                            }}
                            style={{
                              maxWidth: '122px',
                              padding: '5px 7px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: st.ownerId ? '#0066CC' : '#64748B',
                            }}
                          >
                            <option value="">Anyone</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {(u.name || u.email || 'Member').split(' ')[0]}
                              </option>
                            ))}
                          </select>
                          {steps.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveStep(idx)}
                              title="Remove step"
                              style={{ border: 'none', background: 'transparent', color: '#94A3B8', padding: '3px', cursor: 'pointer', display: 'flex' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Add extra step */}
                    <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                      <input
                        type="text"
                        value={newStepName}
                        onChange={(e) => setNewStepName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomStep();
                          }
                        }}
                        placeholder="+ Add extra step for this task..."
                        style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: '1px solid #E2E8F0', fontSize: '12.5px', background: '#F8FAFC', outline: 'none' }}
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomStep}
                        style={{ padding: '7px 12px', borderRadius: '9px', border: 'none', background: '#EDE9FE', color: '#6D28D9', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}

                {/* Deadline & Priority */}
                <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '7px' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      {workMode === 'steps' ? '5. Final Delivery Date' : '4. When Is It Needed?'}
                    </span>
                    {workMode === 'single' && (
                      <button
                        type="button"
                        onClick={() => setPriority((p) => (p === 'High' ? 'Medium' : 'High'))}
                        style={{
                          padding: '4px 9px',
                          borderRadius: '999px',
                          border: priority === 'High' ? '1.5px solid #DC2626' : '1px solid #E2E8F0',
                          background: priority === 'High' ? '#FEF2F2' : '#F8FAFC',
                          color: priority === 'High' ? '#DC2626' : '#64748B',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer',
                        }}
                      >
                        <Flame size={12} /> {priority === 'High' ? 'Urgent / High' : 'Mark Urgent'}
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {[
                      { id: 'flexible', label: 'Flexible' },
                      { id: 'today', label: 'Today' },
                      { id: 'tomorrow', label: 'Tomorrow' },
                      { id: '3days', label: 'In 3 Days' },
                    ].map((d) => {
                      const active = duePreset === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => selectDuePreset(d.id)}
                          style={{
                            padding: '7px 11px',
                            borderRadius: '9px',
                            border: active ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                            background: active ? '#EFF6FF' : '#F8FAFC',
                            color: active ? '#0066CC' : '#334155',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => {
                        setDuePreset('custom');
                        setDueDate(e.target.value);
                      }}
                      style={{
                        padding: '6px 9px',
                        borderRadius: '9px',
                        border: duePreset === 'custom' ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                        background: '#F8FAFC',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#0F172A',
                      }}
                    />
                  </div>
                </div>

                {/* Primary Submit CTA */}
                <button
                  type="submit"
                  disabled={!title.trim() || saving}
                  style={{
                    width: '100%',
                    padding: '14px',
                    borderRadius: '14px',
                    border: 'none',
                    background: !title.trim()
                      ? '#94A3B8'
                      : workMode === 'steps'
                      ? 'linear-gradient(135deg, #7C3AED, #6D28D9)'
                      : 'linear-gradient(135deg, #0066CC, #0052A3)',
                    color: '#FFFFFF',
                    fontSize: '15px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                    cursor: !title.trim() || saving ? 'not-allowed' : 'pointer',
                    boxShadow: '0 6px 18px rgba(0,102,204,0.24)',
                  }}
                >
                  <Plus size={18} />
                  {saving
                    ? 'Saving...'
                    : workMode === 'steps'
                    ? `Start ${steps.length}-Step Service Work`
                    : 'Give Work Now'}
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
