import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { deleteDoc, doc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  FastForward,
  Filter,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { formatCycleLabel, getNextCycle, getPrevCycle, toDateStr } from './engine';
import { normalizeWorkUrl, openWorkLink } from './templates';
import {
  bulkAssignServiceDeliverables,
  deleteDeliverable,
  performStageAction,
  reassignDeliverableStage,
  rewindDeliverableToStage,
  updateDeliverableDetails,
  updateStageDueDate,
} from './deliveryActions';
import DelayReportSheet from './DelayReportSheet';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import MobileExpandableText from '../components/MobileExpandableText';
import MobileBottomSheet from '../components/MobileBottomSheet';
import SwipeableRow from '../components/ui/SwipeableRow';
import { AnimatedCounter, StaggerCard } from '../components/ui/PageTransition';
import { showSmartToast } from '../utils/themeManager';
import { useLongPressManager } from '../hooks/useLongPress';

function getDuePill(dueDate, isDone, todayStr, isUnassigned = false) {
  if (isDone) return { label: 'Done', color: '#059669', bg: '#ECFDF5' };
  if (isUnassigned) return { label: 'Not Assigned', color: '#B45309', bg: '#FFFBEB' };
  if (!dueDate) return { label: 'Flexible', color: '#64748B', bg: '#F1F5F9' };
  const diff = Math.round(
    (new Date(`${dueDate}T12:00:00`).getTime() - new Date(`${todayStr}T12:00:00`).getTime()) / 86400000
  );
  if (diff < 0) return { label: `${Math.abs(diff)}d late`, color: '#DC2626', bg: '#FEF2F2' };
  if (diff === 0) return { label: 'Due today', color: '#EA580C', bg: '#FFF7ED' };
  if (diff === 1) return { label: 'Tomorrow', color: '#D97706', bg: '#FFFBEB' };
  return { label: `In ${diff}d`, color: '#475569', bg: '#F1F5F9' };
}

function getBadgeMeta(badgeType) {
  if (badgeType === 'extra') {
    return { label: '⚡ Extra', color: '#EA580C', bg: '#FFF7ED', border: '#FED7AA' };
  }
  if (badgeType === 'package') {
    return { label: '📦 Package', color: '#0066CC', bg: '#EFF6FF', border: '#BFDBFE' };
  }
  return { label: 'Task', color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' };
}

/**
 * UnifiedWorkStream — TRUE 100% fused work stream combining 1-Step Tasks and Step-by-Step Service Deliverables
 * into ONE list, ONE filter bar, ONE card design, and ONE detail/submit sheet.
 */
export default function UnifiedWorkStream({
  tasks = [],
  deliverables = [],
  users = [],
  clients = [],
  currentUser,
  userData,
  isAdmin = false,
  canSeeAllTasks = false,
  cycle,
  setCycle,
  onSyncMonth,
  syncing = false,
  offConfig,
  sendNotification,
  logActivity,
  confirm,
  onToast,
  showSearch = false,
  showFilters = false,
  onCloseFilters,
  initialUserFilter = '',
}) {
  const [statusTab, setStatusTab] = useState('todo'); // todo | late | unassigned | done
  const [typeFilter, setTypeFilter] = useState('all'); // all | package | extra | task
  const [viewLayout, setViewLayout] = useState('grouped'); // grouped (Client + Service Batch) | flat (Paginated List)
  const [expandedBatchKeys, setExpandedBatchKeys] = useState({});
  const [expandedClientIds, setExpandedClientIds] = useState({});
  const [pageSize, setPageSize] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterUser, setFilterUser] = useState(initialUserFilter || '');

  useEffect(() => {
    if (initialUserFilter) setFilterUser(initialUserFilter);
  }, [initialUserFilter]);

  // Unified Detail Sheet state
  const [activeItem, setActiveItem] = useState(null); // { kind: 'task'|'deliverable', id }
  const [workLinkInput, setWorkLinkInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [redoInput, setRedoInput] = useState('');
  const [editingDetails, setEditingDetails] = useState(false);
  const [editDraft, setEditDraft] = useState({
    title: '',
    description: '',
    clientId: '',
    assigneeId: '',
    dueDate: '',
    priority: 'Medium',
    isAddOn: false,
  });
  const [newStageLabel, setNewStageLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [delayTarget, setDelayTarget] = useState(null);
  const [longPressItem, setLongPressItem] = useState(null);
  const longPress = useLongPressManager();

  const todayStr = toDateStr(new Date());

  const userMap = useMemo(() => {
    const m = {};
    users.forEach((u) => {
      m[u.id] = u;
    });
    return m;
  }, [users]);

  const clientMap = useMemo(() => {
    const m = {};
    clients.forEach((c) => {
      m[c.id] = c;
    });
    return m;
  }, [clients]);

  // Normalize BOTH tasks & deliverables into ONE unified work array
  const allWorkItems = useMemo(() => {
    const list = [];

    // 1. Regular 1-Step Tasks (exclude delivery_stage mirrors — zero duplicates!)
    tasks.forEach((t) => {
      if (t.type === 'delivery_stage') return;
      if (!canSeeAllTasks && t.assigneeId !== currentUser?.uid) return;
      const isDone = t.status === 'Done' || t.status === 'Completed' || t.status === 'Late Submit';
      const dueDate = t.dueDate || '';
      const isLate = !isDone && Boolean((dueDate && todayStr > dueDate) || t.status === 'Missed');
      const title =
        t.customName ||
        (t.type === 'service_task'
          ? `${t.serviceName} #${t.sequence || 1}`
          : t.type === 'workflow_task'
          ? t.taskName
          : t.taskName) ||
        'Untitled Task';
      const clientName = t.clientId ? clientMap[t.clientId]?.name || t.clientName || 'Client' : 'Internal';

      list.push({
        kind: 'task',
        id: t.id,
        title,
        clientId: t.clientId || '',
        clientName,
        badgeType: 'task',
        dueDate,
        assigneeId: t.assigneeId || '',
        priority: t.priority || 'Medium',
        isDone,
        isLate,
        isUnassigned: !isDone && !t.assigneeId,
        isPendingVerify: false,
        workLink: t.workLink || t.assigneeLink || '',
        notes: t.submissionNotes || t.assigneeNotes || '',
        reopenReason: !isDone ? t.reopenReason || '' : '',
        stages: null,
        activeStage: null,
        activeStageIdx: -1,
        sortKey: dueDate || '9999-12-31',
        createdAt: t.createdAt || 0,
        raw: t,
      });
    });

    // 2. Step-by-Step Service Deliverables (Package & Extra)
    deliverables.forEach((d) => {
      if (d.status === 'skipped') return;
      const stages = Array.isArray(d.stages) ? d.stages : [];
      const activeStageIdx = stages.findIndex((s) => s.key === d.currentStage);
      const activeStage = activeStageIdx >= 0 ? stages[activeStageIdx] : null;

      if (!canSeeAllTasks) {
        const ownsAny = stages.some((s) => s.ownerId === currentUser?.uid);
        if (!ownsAny) return;
      }

      const isDone = d.status === 'published';
      const dueDate = (!isDone && activeStage?.dueDate) || d.publishDate || '';
      const assigneeId = !isDone ? activeStage?.ownerId || '' : '';
      const isUnassigned = !isDone && !assigneeId;
      // Only assigned items with a real past deadline count as Late (never unassigned sequential slots!)
      const isLate = !isDone && !isUnassigned && Boolean(dueDate && todayStr > dueDate);
      const latestLink =
        d.publishedLink ||
        activeStage?.workLink ||
        [...stages].reverse().find((s) => s.workLink)?.workLink ||
        '';
      const lastReopen = Array.isArray(d.reopenLog) && d.reopenLog.length > 0
        ? d.reopenLog[d.reopenLog.length - 1]?.reason || ''
        : '';

      list.push({
        kind: 'deliverable',
        id: d.id,
        title: d.title || d.serviceName || 'Deliverable',
        clientId: d.clientId || '',
        clientName: d.clientName || clientMap[d.clientId]?.name || 'Internal',
        badgeType: d.isAddOn ? 'extra' : 'package',
        dueDate,
        assigneeId,
        priority: isLate ? 'High' : 'Medium',
        isDone,
        isLate,
        isUnassigned,
        isPendingVerify: !isDone && activeStage?.status === 'pending_verify',
        workLink: latestLink,
        notes: activeStage?.notes || '',
        reopenReason: !isDone ? lastReopen : '',
        stages,
        activeStage,
        activeStageIdx,
        sortKey: dueDate || '9999-12-31',
        createdAt: d.createdAt || 0,
        raw: d,
      });
    });

    return list;
  }, [tasks, deliverables, canSeeAllTasks, currentUser?.uid, clientMap, todayStr]);

  // Apply Search, Client, User, and Type filters before status counts
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allWorkItems.filter((item) => {
      if (typeFilter !== 'all' && item.badgeType !== typeFilter) return false;
      if (filterClient && item.clientId !== filterClient) return false;
      if (filterUser) {
        if (item.kind === 'deliverable') {
          const involvesUser =
            item.assigneeId === filterUser ||
            (item.stages || []).some((s) => s.ownerId === filterUser);
          if (!involvesUser) return false;
        } else if (item.assigneeId !== filterUser) {
          return false;
        }
      }
      if (q) {
        const hay = `${item.title} ${item.clientName} ${item.activeStage?.label || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allWorkItems, typeFilter, filterClient, filterUser, searchQuery]);

  const counts = useMemo(() => {
    let todo = 0;
    let late = 0;
    let unassigned = 0;
    let done = 0;
    baseFiltered.forEach((item) => {
      if (item.isDone) {
        done++;
      } else if (item.isUnassigned) {
        unassigned++;
      } else {
        todo++;
        if (item.isLate) late++;
      }
    });
    return { todo, late, unassigned, done };
  }, [baseFiltered]);

  const visibleItems = useMemo(() => {
    const filtered = baseFiltered.filter((item) => {
      if (statusTab === 'todo') return !item.isDone && !item.isUnassigned;
      if (statusTab === 'late') return !item.isDone && !item.isUnassigned && item.isLate;
      if (statusTab === 'unassigned') return !item.isDone && item.isUnassigned;
      if (statusTab === 'done') return item.isDone;
      return true;
    });

    return filtered.sort((a, b) => {
      if (statusTab === 'done') {
        return (b.raw?.completedAt || b.raw?.publishedAt || b.createdAt || 0) -
          (a.raw?.completedAt || a.raw?.publishedAt || a.createdAt || 0);
      }
      if (statusTab === 'unassigned') {
        // Sequential order by Client -> Service -> #1, #2, #3...
        const cCmp = String(a.clientName || '').localeCompare(String(b.clientName || ''));
        if (cCmp !== 0) return cCmp;
        const sCmp = String(a.raw?.serviceName || a.title || '').localeCompare(String(b.raw?.serviceName || b.title || ''));
        if (sCmp !== 0) return sCmp;
        return (a.raw?.seq || 0) - (b.raw?.seq || 0);
      }
      // Urgent / Verify / Late first, then soonest due date
      if (a.isPendingVerify !== b.isPendingVerify) return a.isPendingVerify ? -1 : 1;
      if (a.isLate !== b.isLate) return a.isLate ? -1 : 1;
      if (a.sortKey !== b.sortKey) return a.sortKey.localeCompare(b.sortKey);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [baseFiltered, statusTab]);

  // Reset pagination when filters/tab change
  useEffect(() => {
    setPageSize(20);
  }, [statusTab, typeFilter, filterClient, filterUser, searchQuery]);

  // Collapse multi-quantity deliverables (e.g. 7x Graphics) into clean Service Batch cards
  const displayEntries = useMemo(() => {
    if (viewLayout === 'flat') {
      return visibleItems.map((item) => ({ type: 'item', key: `${item.kind}_${item.id}`, item }));
    }

    const entries = [];
    const batchBuckets = {};

    visibleItems.forEach((item) => {
      const svcKey = item.raw?.serviceId || String(item.raw?.serviceName || '').trim().toLowerCase();
      if (item.kind === 'deliverable' && svcKey) {
        const bKey = `${item.clientId || 'internal'}__${svcKey}__${item.badgeType}`;
        if (!batchBuckets[bKey]) {
          batchBuckets[bKey] = {
            type: 'batch',
            key: `batch_${bKey}`,
            clientId: item.clientId || 'internal',
            clientName: item.clientName || 'Internal',
            serviceName: item.raw?.serviceName || item.title.replace(/\s*(?:#\d+|\(\d+\/\d+\))$/, ''),
            badgeType: item.badgeType,
            items: [],
          };
          entries.push(batchBuckets[bKey]);
        }
        batchBuckets[bKey].items.push(item);
      } else {
        entries.push({ type: 'item', key: `${item.kind}_${item.id}`, item });
      }
    });

    // Single-item batches unwrap into normal clean cards
    return entries.map((ent) =>
      ent.type === 'batch' && ent.items.length === 1
        ? { type: 'item', key: `${ent.items[0].kind}_${ent.items[0].id}`, item: ent.items[0] }
        : ent
    );
  }, [visibleItems, viewLayout]);

  // Group entries by Client for scalable 1000+ task navigation
  const clientGroups = useMemo(() => {
    const groups = [];
    const byClient = {};
    displayEntries.forEach((ent) => {
      const cId = ent.type === 'batch' ? ent.clientId : (ent.item.clientId || 'internal');
      const cName = ent.type === 'batch' ? ent.clientName : (ent.item.clientName || 'Internal');
      if (!byClient[cId]) {
        byClient[cId] = { clientId: cId, clientName: cName, entries: [], totalUnits: 0 };
        groups.push(byClient[cId]);
      }
      byClient[cId].entries.push(ent);
      byClient[cId].totalUnits += ent.type === 'batch' ? ent.items.length : 1;
    });
    return groups;
  }, [displayEntries]);

  const paginatedFlatItems = useMemo(
    () => visibleItems.slice(0, pageSize),
    [visibleItems, pageSize]
  );

  // Count unassigned items per (clientId + serviceName) so Admin can 1-tap "Assign All"
  const unassignedGroupCounts = useMemo(() => {
    const map = {};
    deliverables.forEach((d) => {
      if (d.status === 'published' || d.status === 'skipped') return;
      const st = (d.stages || []).find((s) => s.key === d.currentStage);
      if (st && !st.ownerId) {
        const k = `${d.clientId || ''}__${String(d.serviceName || '').trim().toLowerCase()}`;
        map[k] = (map[k] || 0) + 1;
      }
    });
    return map;
  }, [deliverables]);

  const handleQuickAssignCard = async (item, newOwnerId) => {
    if (!newOwnerId) return;
    if (item.kind === 'task') {
      await updateDoc(doc(db, 'tasks', item.id), {
        assigneeId: newOwnerId,
        status: 'Pending',
        assignedAt: Date.now(),
      });
      sendNotification?.({
        title: 'New Work Assigned',
        body: `You were assigned: "${item.title}" (${item.clientName})`,
        module: 'myday',
        targetUid: newOwnerId,
        type: 'info',
      });
    } else if (item.activeStage) {
      await reassignDeliverableStage(item.raw, item.activeStage.key, newOwnerId, sendNotification);
    }
    const first = (userMap[newOwnerId]?.name || 'teammate').split(' ')[0];
    onToast?.(`Assigned to ${first} → moved to Active!`);
  };

  const handleBulkAssignGroup = async (item, newOwnerId) => {
    if (!newOwnerId || item.kind !== 'deliverable') return;
    const count = await bulkAssignServiceDeliverables({
      deliverables,
      clientId: item.clientId,
      serviceName: item.raw?.serviceName,
      newOwnerId,
      sendNotification,
    });
    const first = (userMap[newOwnerId]?.name || 'teammate').split(' ')[0];
    onToast?.(`Assigned all ${count} × ${item.raw?.serviceName} to ${first}!`);
  };

  // Live synced reference for the currently open detail sheet
  const liveActiveItem = useMemo(() => {
    if (!activeItem) return null;
    return allWorkItems.find((x) => x.kind === activeItem.kind && x.id === activeItem.id) || null;
  }, [activeItem, allWorkItems]);

  const openItemDetail = (item, startEditing = false) => {
    setActiveItem({ kind: item.kind, id: item.id });
    setWorkLinkInput(item.workLink || '');
    setNotesInput(item.notes || '');
    setRedoInput('');
    setNewStageLabel('');
    setEditDraft({
      title: item.title || '',
      description: item.raw?.description || item.raw?.details || '',
      clientId: item.clientId || '',
      assigneeId: item.assigneeId || '',
      dueDate: item.dueDate || '',
      priority: item.priority || 'Medium',
      isAddOn: item.badgeType === 'extra',
    });
    setEditingDetails(Boolean(startEditing));
  };

  const handleQuickDoneCard = async (e, item) => {
    e.stopPropagation();
    if (submitting || item.isDone) return;
    setSubmitting(true);
    try {
      const now = Date.now();
      if (item.kind === 'task') {
        const t = item.raw;
        const prevStatus = t.status || 'Pending';
        const submittedLate = Boolean(t.dueDate && todayStr > t.dueDate);
        await updateDoc(doc(db, 'tasks', t.id), {
          status: 'Done',
          submittedLate,
          completedAt: now,
          submittedAt: now,
          reopenReason: '',
        });
        sendNotification?.({
          title: 'Work Completed',
          body: `${userData?.name || 'Teammate'} finished: ${item.title}`,
          module: 'evoboard',
          targetUid: 'admin',
          type: 'success',
        });
        logActivity?.({ action: 'SUBMIT_TASK', module: 'evoboard', detail: `Completed: ${item.title}` });
        showSmartToast(`Done: ${item.title}`, {
          type: 'success',
          undoLabel: 'Undo',
          onUndo: async () => {
            await updateDoc(doc(db, 'tasks', t.id), { status: prevStatus, completedAt: null });
          },
        });
      } else if (item.activeStage) {
        const action = item.isPendingVerify
          ? 'verify_approve'
          : item.activeStage.needsVerify && !canSeeAllTasks
          ? 'submit_for_verify'
          : 'done';
        await performStageAction({
          deliverable: item.raw,
          stageKey: item.activeStage.key,
          action,
          byUid: currentUser?.uid,
          byName: userData?.name || 'Team',
          sendNotification,
        });
        onToast?.(
          action === 'verify_approve'
            ? 'Approved → Next step!'
            : action === 'submit_for_verify'
            ? 'Sent for Admin approval!'
            : `"${item.activeStage.label}" Done → Next step!`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDetailsEdit = async () => {
    if (!liveActiveItem || !editDraft.title.trim() || submitting) return;
    setSubmitting(true);
    try {
      const cleanTitle = editDraft.title.trim();
      const chosenClient = editDraft.clientId ? clientMap[editDraft.clientId] : null;
      if (liveActiveItem.kind === 'task') {
        await updateDoc(doc(db, 'tasks', liveActiveItem.id), {
          taskName: cleanTitle,
          customName: cleanTitle,
          description: editDraft.description.trim(),
          details: editDraft.description.trim(),
          clientId: editDraft.clientId || null,
          clientName: chosenClient?.name || null,
          assigneeId: editDraft.assigneeId || null,
          status: liveActiveItem.isDone
            ? liveActiveItem.raw.status
            : editDraft.assigneeId
            ? 'Pending'
            : 'To Do',
          dueDate: editDraft.dueDate || '',
          priority: editDraft.priority || 'Medium',
          updatedAt: Date.now(),
        });
      } else {
        await updateDeliverableDetails(liveActiveItem.raw, {
          title: cleanTitle,
          description: editDraft.description.trim(),
          clientId: editDraft.clientId || null,
          clientName: chosenClient?.name || 'Internal / Office',
          isAddOn: Boolean(editDraft.isAddOn),
          publishDate: editDraft.dueDate || '',
        });
      }
      setEditingDetails(false);
      onToast?.('Work details saved!');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddStageToDeliverable = async () => {
    const label = newStageLabel.trim();
    if (!label || !liveActiveItem || liveActiveItem.kind !== 'deliverable') return;
    const nextStages = [
      ...(liveActiveItem.stages || []),
      {
        key: `stage_${Date.now().toString(36)}`,
        label,
        durationDays: 1,
        dueDate: '',
        ownerId: null,
        needsVerify: false,
        status: liveActiveItem.isDone ? 'active' : 'pending',
        workLink: '',
        notes: '',
      },
    ];
    await updateDeliverableDetails(liveActiveItem.raw, {
      stages: nextStages,
      ...(liveActiveItem.isDone ? { status: 'in_progress', currentStage: nextStages[nextStages.length - 1].key } : {}),
    });
    setNewStageLabel('');
    onToast?.(`Added step "${label}"`);
  };

  const handleRemoveStageFromDeliverable = async (stageKey) => {
    if (!liveActiveItem || liveActiveItem.kind !== 'deliverable') return;
    const currentStages = liveActiveItem.stages || [];
    if (currentStages.length <= 1) return;
    const nextStages = currentStages.filter((s) => s.key !== stageKey);
    let nextCurrent = liveActiveItem.raw.currentStage;
    if (nextCurrent === stageKey) {
      const nextOpen = nextStages.find((s) => s.status !== 'done' && s.status !== 'skipped');
      nextCurrent = nextOpen ? nextOpen.key : nextStages[nextStages.length - 1].key;
      if (nextOpen && nextOpen.status === 'pending') {
        nextOpen.status = 'active';
      }
    }
    await updateDeliverableDetails(liveActiveItem.raw, {
      stages: nextStages,
      currentStage: nextCurrent,
    });
    onToast?.('Step removed');
  };

  const handlePrimarySubmit = async () => {
    if (!liveActiveItem || submitting) return;
    setSubmitting(true);
    try {
      const cleanLink = normalizeWorkUrl(workLinkInput);
      const now = Date.now();
      if (liveActiveItem.kind === 'task') {
        const t = liveActiveItem.raw;
        const submittedLate = Boolean(t.dueDate && todayStr > t.dueDate);
        await updateDoc(doc(db, 'tasks', t.id), {
          status: 'Done',
          submittedLate,
          workLink: cleanLink,
          assigneeLink: cleanLink,
          submissionNotes: notesInput.trim(),
          assigneeNotes: notesInput.trim(),
          completedAt: now,
          submittedAt: now,
          reopenReason: '',
        });
        sendNotification?.({
          title: 'Work Completed',
          body: `${userData?.name || 'Teammate'} finished: ${liveActiveItem.title}`,
          module: 'evoboard',
          targetUid: 'admin',
          type: 'success',
        });
        logActivity?.({ action: 'SUBMIT_TASK', module: 'evoboard', detail: `Completed: ${liveActiveItem.title}` });
        onToast?.('Work submitted & marked Done!');
        setActiveItem(null);
      } else {
        const d = liveActiveItem.raw;
        const st = liveActiveItem.activeStage;
        if (!st) return;
        const action =
          liveActiveItem.isPendingVerify
            ? 'verify_approve'
            : st.needsVerify && !canSeeAllTasks
            ? 'submit_for_verify'
            : 'done';
        await performStageAction({
          deliverable: d,
          stageKey: st.key,
          action,
          workLink: cleanLink,
          notes: notesInput.trim(),
          byUid: currentUser?.uid,
          byName: userData?.name || 'Team',
          sendNotification,
        });
        setWorkLinkInput('');
        setNotesInput('');
        onToast?.(
          action === 'verify_approve'
            ? 'Approved & moved to next step!'
            : action === 'submit_for_verify'
            ? 'Submitted for Admin approval!'
            : 'Step done — handed off to next step!'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkipStage = async () => {
    if (!liveActiveItem || liveActiveItem.kind !== 'deliverable' || !liveActiveItem.activeStage || submitting) return;
    setSubmitting(true);
    try {
      await performStageAction({
        deliverable: liveActiveItem.raw,
        stageKey: liveActiveItem.activeStage.key,
        action: 'skip',
        reason: notesInput.trim() || 'Skipped',
        byUid: currentUser?.uid,
        byName: userData?.name || 'Admin',
        sendNotification,
      });
      onToast?.('Step skipped — moved forward');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnForRedo = async (targetStageKey = null) => {
    if (!liveActiveItem || submitting) return;
    const reason = redoInput.trim() || 'Please revise and re-submit';
    setSubmitting(true);
    try {
      if (liveActiveItem.kind === 'task') {
        await updateDoc(doc(db, 'tasks', liveActiveItem.id), {
          status: 'Pending',
          reopenReason: reason,
          reopenedAt: Date.now(),
          reopenedBy: userData?.name || 'Admin',
        });
        if (liveActiveItem.assigneeId) {
          sendNotification?.({
            title: 'Work Returned for Redo',
            body: `"${liveActiveItem.title}": ${reason}`,
            module: 'myday',
            targetUid: liveActiveItem.assigneeId,
            type: 'warning',
          });
        }
        onToast?.('Sent back to teammate\'s My Day');
        setActiveItem(null);
      } else {
        const useKey = targetStageKey || liveActiveItem.stages?.[0]?.key;
        if (!useKey) return;
        await rewindDeliverableToStage({
          deliverable: liveActiveItem.raw,
          targetStageKey: useKey,
          reason,
          byUid: currentUser?.uid,
          byName: userData?.name || 'Admin',
          sendNotification,
        });
        setRedoInput('');
        onToast?.('Returned to selected step!');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!liveActiveItem) return;
    if (!(await confirm(`Delete "${liveActiveItem.title}"?`))) return;
    if (liveActiveItem.kind === 'task') {
      await deleteDoc(doc(db, 'tasks', liveActiveItem.id));
    } else {
      await deleteDeliverable(liveActiveItem.raw);
    }
    setActiveItem(null);
    onToast?.('Deleted');
  };

  const handleSendReminder = (item) => {
    if (!item?.assigneeId) {
      onToast?.('Assign a teammate first');
      return;
    }
    sendNotification?.({
      title: 'Work Reminder',
      body: `Please update "${item.title}" (${item.clientName}).`,
      module: 'myday',
      targetUid: item.assigneeId,
      type: 'reminder',
    });
    const first = (userMap[item.assigneeId]?.name || 'teammate').split(' ')[0];
    onToast?.(`Reminder sent to ${first}`);
  };

  const activeFilterCount = [filterClient, filterUser, typeFilter !== 'all' ? typeFilter : ''].filter(Boolean).length;

  const renderSingleWorkCard = (item, idx) => {
    const badge = getBadgeMeta(item.badgeType);
    const due = getDuePill(item.dueDate, item.isDone, todayStr, item.isUnassigned);
    const assignee = item.assigneeId ? userMap[item.assigneeId] : null;
    const totalSteps = item.stages?.length || 0;
    const doneSteps = (item.stages || []).filter((s) => s.status === 'done' || s.status === 'skipped').length;
    const groupKey = `${item.clientId || ''}__${String(item.raw?.serviceName || '').trim().toLowerCase()}`;
    const groupUnassignedCount = item.kind === 'deliverable' ? (unassignedGroupCounts[groupKey] || 0) : 0;

    return (
      <StaggerCard key={`${item.kind}_${item.id}`} index={idx}>
        <SwipeableRow
          disabled={item.isDone || item.isUnassigned}
          rightLabel={item.isPendingVerify ? 'Approve' : 'Done'}
          rightColor={item.isPendingVerify ? '#7C3AED' : '#059669'}
          onSwipeRight={
            !item.isDone && !item.isUnassigned
              ? () => handleQuickDoneCard({ stopPropagation: () => {} }, item)
              : null
          }
          leftLabel="Edit"
          leftColor="#0066CC"
          leftIcon={<Edit3 size={16} />}
          onSwipeLeft={canSeeAllTasks ? () => openItemDetail(item, true) : () => openItemDetail(item, false)}
        >
          <div
            {...longPress.bind(() => setLongPressItem(item))}
            onClick={longPress.guardClick(() => openItemDetail(item))}
            style={{
              background: 'var(--evo-surface, #FFFFFF)',
              borderRadius: '16px',
              padding: '13px 14px',
              boxShadow: 'var(--evo-shadow-sm, 0 1px 4px rgba(15,23,42,0.06))',
              border: item.isPendingVerify
                ? '1px solid #C4B5FD'
                : item.reopenReason
                ? '1px solid #FCD34D'
                : '1px solid var(--evo-border, rgba(15,23,42,0.06))',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              cursor: 'pointer',
              userSelect: 'none',
              WebkitUserSelect: 'none',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#0066CC', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.clientName}
                </span>
                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, flexShrink: 0 }}>
                  {badge.label}
                </span>
              </div>
              <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '8px', background: due.bg, color: due.color, flexShrink: 0 }}>
                {due.label}
              </span>
            </div>

            <div style={{ fontSize: '15px', fontWeight: 800, color: item.isDone ? '#64748B' : '#0F172A', textDecoration: item.isDone ? 'line-through' : 'none', lineHeight: 1.3 }}>
              {item.title}
            </div>

            {totalSteps > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {item.stages.map((st) => {
                    const isStDone = st.status === 'done' || st.status === 'skipped';
                    const isStCur = !item.isDone && st.key === item.activeStage?.key;
                    return (
                      <div
                        key={st.key}
                        style={{
                          flex: 1,
                          height: '5px',
                          borderRadius: '999px',
                          background: isStDone ? '#10B981' : isStCur ? (item.isPendingVerify ? '#7C3AED' : '#0066CC') : '#E2E8F0',
                        }}
                      />
                    );
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px' }}>
                  <span style={{ fontWeight: 700, color: item.isDone ? '#059669' : item.isPendingVerify ? '#7C3AED' : '#334155' }}>
                    {item.isDone
                      ? `✓ All ${totalSteps} steps completed`
                      : item.isPendingVerify
                      ? `⏳ Waiting Approval · ${item.activeStage?.label}`
                      : `Step ${Math.min(doneSteps + 1, totalSteps)}/${totalSteps} · ${item.activeStage?.label || ''}`}
                  </span>
                </div>
              </div>
            )}

            {item.reopenReason && (
              <div style={{ padding: '5px 9px', borderRadius: '8px', background: '#FFFBEB', color: '#B45309', fontSize: '11.5px', fontWeight: 700 }}>
                ↺ Redo: {item.reopenReason}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingTop: '6px', borderTop: '1px solid #F1F5F9', flexWrap: 'wrap' }}>
              {item.isUnassigned && canSeeAllTasks ? (
                <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, flexWrap: 'wrap' }}>
                  <select
                    defaultValue=""
                    onChange={(e) => handleQuickAssignCard(item, e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: '130px',
                      padding: '7px 10px',
                      borderRadius: '9px',
                      border: '1.5px solid #0066CC',
                      background: '#EFF6FF',
                      color: '#0066CC',
                      fontSize: '12.5px',
                      fontWeight: 800,
                    }}
                  >
                    <option value="">Assign 1 person...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {(u.name || u.email).split(' ')[0]}
                      </option>
                    ))}
                  </select>

                  {groupUnassignedCount > 1 && (
                    <select
                      defaultValue=""
                      onChange={(e) => handleBulkAssignGroup(item, e.target.value)}
                      style={{
                        padding: '7px 9px',
                        borderRadius: '9px',
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#334155',
                        fontSize: '12px',
                        fontWeight: 700,
                      }}
                    >
                      <option value="">All {groupUnassignedCount} {item.raw?.serviceName} →</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          Assign all {groupUnassignedCount} to {(u.name || u.email).split(' ')[0]}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                <>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: assignee ? '#0F172A' : '#D97706',
                    background: assignee ? '#F1F5F9' : '#FFFBEB',
                    padding: '4px 9px',
                    borderRadius: '999px',
                  }}>
                    <User size={12} />
                    {assignee ? (assignee.name || assignee.email).split(' ')[0] : 'Unassigned'}
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {item.workLink && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openWorkLink(item.workLink); }}
                        style={{ padding: '6px 9px', borderRadius: '9px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <ExternalLink size={12} /> Link
                      </button>
                    )}
                    {!item.isDone ? (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={(e) => handleQuickDoneCard(e, item)}
                          style={{
                            padding: '6px 11px',
                            borderRadius: '9px',
                            border: 'none',
                            background: item.isPendingVerify ? '#7C3AED' : '#059669',
                            color: '#FFFFFF',
                            fontSize: '12px',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                          }}
                        >
                          <Check size={13} />
                          {item.isPendingVerify ? 'Approve' : 'Done'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openItemDetail(item); }}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '9px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#334155',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Open
                        </button>
                      </>
                    ) : (
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#94A3B8', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                        Open <ChevronRight size={14} />
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </SwipeableRow>
      </StaggerCard>
    );
  };

  const renderBatchCard = (batch, idx) => {
    const isExpanded = Boolean(expandedBatchKeys[batch.key]);
    const badge = getBadgeMeta(batch.badgeType);
    const total = batch.items.length;
    const doneCount = batch.items.filter((x) => x.isDone).length;
    const unassignedCount = batch.items.filter((x) => x.isUnassigned).length;
    const nextItem = batch.items.find((x) => !x.isDone) || batch.items[0];
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

    return (
      <StaggerCard key={batch.key} index={idx}>
        <div
          style={{
            background: 'var(--evo-surface, #FFFFFF)',
            borderRadius: '16px',
            padding: '13px 14px',
            boxShadow: 'var(--evo-shadow-sm, 0 1px 4px rgba(15,23,42,0.06))',
            border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
          }}
        >
          <div
            onClick={() => setExpandedBatchKeys((p) => ({ ...p, [batch.key]: !p[batch.key] }))}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#0066CC' }}>{batch.clientName}</span>
                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
                  {badge.label}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>{batch.serviceName}</span>
                <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#EFF6FF', color: '#0066CC' }}>
                  {total} units
                </span>
              </div>
            </div>
            <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', background: unassignedCount === total ? '#FFFBEB' : '#ECFDF5', color: unassignedCount === total ? '#B45309' : '#059669', flexShrink: 0 }}>
              {unassignedCount === total ? `${total} Unassigned` : `${doneCount}/${total} Done`}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', gap: 3 }}>
              {batch.items.slice(0, 20).map((unit) => (
                <div
                  key={unit.id}
                  style={{
                    flex: 1,
                    height: 5,
                    borderRadius: 999,
                    background: unit.isDone ? '#10B981' : unit.isUnassigned ? '#FDE68A' : '#0066CC',
                  }}
                />
              ))}
            </div>
            <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', display: 'flex', justifyContent: 'space-between' }}>
              <span>{nextItem?.activeStage?.label ? `Next step: ${nextItem.activeStage.label}` : `${pct}% complete`}</span>
              <span>{doneCount} of {total} done</span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 6, borderTop: '1px solid #F1F5F9', flexWrap: 'wrap' }}>
            {unassignedCount > 0 && canSeeAllTasks ? (
              <select
                defaultValue=""
                onChange={(e) => handleBulkAssignGroup(nextItem, e.target.value)}
                style={{
                  flex: 1,
                  minWidth: '140px',
                  padding: '7px 10px',
                  borderRadius: '9px',
                  border: '1.5px solid #0066CC',
                  background: '#EFF6FF',
                  color: '#0066CC',
                  fontSize: '12.5px',
                  fontWeight: 800,
                }}
              >
                <option value="">Assign all {unassignedCount} units...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    Assign all {unassignedCount} to {(u.name || u.email).split(' ')[0]}
                  </option>
                ))}
              </select>
            ) : (
              nextItem && !nextItem.isDone && (
                <button
                  type="button"
                  onClick={() => openItemDetail(nextItem)}
                  style={{ padding: '6px 11px', borderRadius: '9px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                >
                  Open Next Unit
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setExpandedBatchKeys((p) => ({ ...p, [batch.key]: !p[batch.key] }))}
              style={{
                padding: '6px 11px',
                borderRadius: '9px',
                border: '1px solid #CBD5E1',
                background: isExpanded ? '#0F172A' : '#FFFFFF',
                color: isExpanded ? '#FFFFFF' : '#334155',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {isExpanded ? 'Hide units ▴' : `View ${total} units ▾`}
            </button>
          </div>

          {isExpanded && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2, paddingTop: 8, borderTop: '1px dashed #E2E8F0' }}>
              {batch.items.map((unit, uIdx) => {
                const uAssignee = unit.assigneeId ? userMap[unit.assigneeId] : null;
                const uDue = getDuePill(unit.dueDate, unit.isDone, todayStr, unit.isUnassigned);
                return (
                  <div
                    key={unit.id}
                    onClick={() => openItemDetail(unit)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: '11px',
                      background: '#F8FAFC',
                      border: '1px solid rgba(15,23,42,0.05)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: unit.isDone ? '#94A3B8' : '#0F172A', textDecoration: unit.isDone ? 'line-through' : 'none' }}>
                        Unit {uIdx + 1} of {total} · {unit.activeStage?.label || 'Done'}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                        {uAssignee ? (uAssignee.name || uAssignee.email).split(' ')[0] : 'Unassigned'} · {uDue.label}
                      </div>
                    </div>
                    {!unit.isDone && !unit.isUnassigned && (
                      <button
                        type="button"
                        onClick={(e) => handleQuickDoneCard(e, unit)}
                        style={{ padding: '5px 10px', borderRadius: '8px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        ✓ Done
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </StaggerCard>
    );
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Compact Search Bar (only when toggled) */}
      {(showSearch || searchQuery) && (
        <div style={{ padding: '2px 12px 6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#FFFFFF', borderRadius: '11px', padding: '0 10px', height: '38px', border: '1px solid rgba(15,23,42,0.08)' }}>
            <Search size={15} color="#94A3B8" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search work, client, or step..."
              style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '13.5px', color: '#0F172A' }}
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} style={{ border: 'none', background: '#E2E8F0', color: '#475569', width: 20, height: 20, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Executive 4-Stat Interactive KPI Strip (Replaces messy pill rows!) */}
      <div style={{ padding: '2px 12px 6px', flexShrink: 0 }}>
        <div
          style={{
            background: 'var(--evo-surface, #FFFFFF)',
            borderRadius: '16px',
            padding: '5px',
            border: '1px solid var(--evo-border, rgba(15,23,42,0.06))',
            boxShadow: 'var(--evo-shadow-sm, 0 2px 8px rgba(15,23,42,0.04))',
            display: 'grid',
            gridTemplateColumns: canSeeAllTasks ? 'repeat(4, 1fr)' : 'repeat(3, 1fr)',
            gap: '4px',
          }}
        >
          {[
            { key: 'todo', label: 'Active', count: counts.todo, color: '#0066CC', bg: 'var(--evo-accent-soft, #EFF6FF)' },
            ...(canSeeAllTasks ? [{ key: 'unassigned', label: 'Unassigned', count: counts.unassigned, color: '#D97706', bg: 'var(--evo-warning-soft, #FFFBEB)' }] : []),
            { key: 'late', label: 'Late', count: counts.late, color: '#DC2626', bg: 'var(--evo-danger-soft, #FEF2F2)' },
            { key: 'done', label: 'Done', count: counts.done, color: '#059669', bg: 'var(--evo-success-soft, #ECFDF5)' },
          ].map((t) => {
            const active = statusTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setStatusTab(t.key)}
                style={{
                  padding: '8px 4px',
                  borderRadius: '12px',
                  border: active ? `1.5px solid ${t.color}40` : '1.5px solid transparent',
                  background: active ? t.bg : 'transparent',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '1px',
                  cursor: 'pointer',
                  transition: 'all 0.18s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                <span style={{ fontSize: '17px', fontWeight: 900, color: active ? t.color : 'var(--evo-text, #0F172A)', lineHeight: 1.15 }}>
                  <AnimatedCounter value={t.count} />
                </span>
                <span style={{ fontSize: '10.5px', fontWeight: 700, color: active ? t.color : 'var(--evo-text-subtle, #64748B)', letterSpacing: '0.01em' }}>
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Minimal 1-Line Type Tabs + View Mode + Month Switcher */}
      <div style={{ padding: '0 14px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', scrollbarWidth: 'none', flex: 1, minWidth: 0 }}>
          {[
            { key: 'all', label: 'All' },
            { key: 'package', label: 'Package' },
            { key: 'extra', label: 'Extra' },
            { key: 'task', label: 'Quick' },
          ].map((f) => {
            const active = typeFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setTypeFilter(f.key)}
                style={{
                  flexShrink: 0,
                  padding: '4px 9px',
                  borderRadius: '999px',
                  border: 'none',
                  background: active ? '#0F172A' : 'transparent',
                  color: active ? '#FFFFFF' : '#64748B',
                  fontSize: '12px',
                  fontWeight: active ? 800 : 700,
                  cursor: 'pointer',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {/* Grouped vs Flat Paginated Toggle */}
        <button
          type="button"
          onClick={() => setViewLayout((v) => (v === 'grouped' ? 'flat' : 'grouped'))}
          style={{
            flexShrink: 0,
            padding: '4px 9px',
            borderRadius: '999px',
            border: '1px solid rgba(15,23,42,0.08)',
            background: viewLayout === 'grouped' ? '#EFF6FF' : '#FFFFFF',
            color: viewLayout === 'grouped' ? '#0066CC' : '#475569',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          {viewLayout === 'grouped' ? 'Grouped' : 'List'}
        </button>

        {/* Sleek Month Cycle Control */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#FFFFFF', padding: '2px 4px', borderRadius: '999px', border: '1px solid rgba(15,23,42,0.07)', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setCycle(getPrevCycle(cycle))}
            aria-label="Prev month"
            style={{ width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'transparent', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <ChevronLeft size={13} />
          </button>
          <span style={{ fontSize: '11px', fontWeight: 800, color: '#0F172A', minWidth: '48px', textAlign: 'center' }}>
            {formatCycleLabel(cycle).replace(/(\w{3})\w*\s+20(\d{2})/, '$1 $2')}
          </span>
          <button
            type="button"
            onClick={() => setCycle(getNextCycle(cycle))}
            aria-label="Next month"
            style={{ width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'transparent', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>

      {/* Active Filter Clear Chip */}
      {(filterClient || filterUser) && (
        <div style={{ padding: '0 14px 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: '#475569' }}>
          <span style={{ fontWeight: 700 }}>
            Filtered{filterClient ? ` · ${clientMap[filterClient]?.name || 'Client'}` : ''}
            {filterUser ? ` · ${(userMap[filterUser]?.name || 'Member').split(' ')[0]}` : ''}
          </span>
          <button
            type="button"
            onClick={() => { setFilterClient(''); setFilterUser(''); }}
            style={{ border: 'none', background: '#EFF6FF', color: '#0066CC', borderRadius: '999px', padding: '3px 9px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
          >
            Clear
          </button>
        </div>
      )}

      {/* ONE Unified Scrollable Work List */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '2px 12px calc(108px + env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {visibleItems.length === 0 ? (
          <div style={{ background: '#FFFFFF', borderRadius: '18px', padding: '36px 20px', textAlign: 'center', marginTop: '12px', border: '1px solid rgba(15,23,42,0.05)' }}>
            <CheckCircle2 size={36} color="#10B981" style={{ marginBottom: '8px' }} />
            <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>
              {statusTab === 'late'
                ? 'Zero late work!'
                : statusTab === 'unassigned'
                ? 'Everyone is assigned!'
                : statusTab === 'done'
                ? 'No completed work yet'
                : 'All caught up!'}
            </div>
            <div style={{ fontSize: '12.5px', color: '#64748B', marginTop: '4px' }}>
              Tap <strong>Actions</strong> above to give new work or switch tabs.
            </div>
          </div>
        ) : viewLayout === 'grouped' && clientGroups.length > 1 && !filterClient && !searchQuery.trim() ? (
          clientGroups.map((grp, gIdx) => {
            const isClientOpen = expandedClientIds[grp.clientId] ?? (gIdx === 0);
            return (
              <div key={grp.clientId} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setExpandedClientIds((p) => ({ ...p, [grp.clientId]: !isClientOpen }))}
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    borderRadius: '14px',
                    border: '1px solid rgba(15,23,42,0.07)',
                    background: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#0066CC', flexShrink: 0 }} />
                    <span style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {grp.clientName}
                    </span>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#EFF6FF', color: '#0066CC' }}>
                      {grp.totalUnits}
                    </span>
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748B' }}>
                    {isClientOpen ? 'Hide ▴' : 'Open ▾'}
                  </span>
                </button>
                {isClientOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9, paddingLeft: 4 }}>
                    {grp.entries.map((ent, idx) =>
                      ent.type === 'batch' ? renderBatchCard(ent, idx) : renderSingleWorkCard(ent.item, idx)
                    )}
                  </div>
                )}
              </div>
            );
          })
        ) : viewLayout === 'grouped' ? (
          displayEntries.map((ent, idx) =>
            ent.type === 'batch' ? renderBatchCard(ent, idx) : renderSingleWorkCard(ent.item, idx)
          )
        ) : (
          <>
            {paginatedFlatItems.map((item, idx) => renderSingleWorkCard(item, idx))}
            {visibleItems.length > paginatedFlatItems.length && (
              <button
                type="button"
                onClick={() => setPageSize((s) => s + 20)}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '14px',
                  border: '1px solid rgba(0,102,204,0.2)',
                  background: '#EFF6FF',
                  color: '#0066CC',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Showing {paginatedFlatItems.length} of {visibleItems.length} · Load 20 more
              </button>
            )}
          </>
        )}
      </div>

      {/* Filter Bottom Sheet (Drag down or tap outside to close) */}
      <MobileBottomSheet
        open={Boolean(showFilters)}
        onClose={onCloseFilters}
        maxWidth="500px"
        header={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" onClick={() => { setFilterClient(''); setFilterUser(''); setTypeFilter('all'); }} style={{ border: 'none', background: 'none', color: '#DC2626', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer' }}>
              Reset
            </button>
            <span style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>Filter All Work</span>
            <button type="button" onClick={onCloseFilters} style={{ border: 'none', background: 'none', color: '#0066CC', fontSize: '14px', fontWeight: 800, cursor: 'pointer' }}>
              Apply
            </button>
          </div>
        }
      >
        <div style={{ padding: '14px 16px calc(32px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Client</label>
            <select value={filterClient} onChange={(e) => setFilterClient(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', fontWeight: 600, background: '#F8FAFC' }}>
              <option value="">All Clients</option>
              {clients.filter((c) => c.status !== 'Closed').map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          {canSeeAllTasks && (
            <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Team Member</label>
              <select value={filterUser} onChange={(e) => setFilterUser(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '14px', fontWeight: 600, background: '#F8FAFC' }}>
                <option value="">All Team Members</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name || u.email}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </MobileBottomSheet>

      {/* ONE UNIFIED WORK DETAIL & SUBMIT SHEET (Native Finger-Drag to Close, No × Button!) */}
      <MobileBottomSheet
        open={Boolean(liveActiveItem)}
        onClose={() => setActiveItem(null)}
        disabled={submitting}
        maxWidth="540px"
        maxHeight="90dvh"
        header={
          liveActiveItem && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#0066CC' }}>{liveActiveItem.clientName}</span>
                  {(() => {
                    const b = getBadgeMeta(liveActiveItem.badgeType);
                    return (
                      <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: b.bg, color: b.color }}>
                        {b.label}
                      </span>
                    );
                  })()}
                  {(() => {
                    const d = getDuePill(liveActiveItem.dueDate, liveActiveItem.isDone, todayStr, liveActiveItem.isUnassigned);
                    return (
                      <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: d.bg, color: d.color }}>
                        {d.label}
                      </span>
                    );
                  })()}
                </div>
                <div style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A', lineHeight: 1.25 }}>
                  {liveActiveItem.title}
                </div>
              </div>
              {canSeeAllTasks && (
                <button
                  type="button"
                  onClick={() => {
                    if (!editingDetails) {
                      setEditDraft({
                        title: liveActiveItem.title || '',
                        description: liveActiveItem.raw?.description || liveActiveItem.raw?.details || '',
                        clientId: liveActiveItem.clientId || '',
                        assigneeId: liveActiveItem.assigneeId || '',
                        dueDate: liveActiveItem.dueDate || '',
                        priority: liveActiveItem.priority || 'Medium',
                        isAddOn: liveActiveItem.badgeType === 'extra',
                      });
                    }
                    setEditingDetails((v) => !v);
                  }}
                  style={{
                    height: 32,
                    padding: '0 11px',
                    borderRadius: '999px',
                    border: editingDetails ? '1.5px solid #0066CC' : 'none',
                    background: editingDetails ? '#EFF6FF' : '#F1F5F9',
                    color: editingDetails ? '#0066CC' : '#334155',
                    fontSize: '12px',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Edit3 size={13} /> {editingDetails ? 'Done Edit' : 'Edit'}
                </button>
              )}
            </div>
          )
        }
      >
        {liveActiveItem && (
          <div style={{ padding: '14px 16px calc(32px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {/* FULL ADMIN EDIT PANEL (Title, Instructions, Client, Due Date, Priority/Type, Assignee) */}
                {editingDetails && canSeeAllTasks && (
                  <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '13px', border: '1.5px solid #93C5FD', display: 'flex', flexDirection: 'column', gap: '10px', boxShadow: '0 4px 14px rgba(0,102,204,0.08)' }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#0066CC', textTransform: 'uppercase' }}>
                      Edit Work Details
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Work Title</div>
                      <input
                        type="text"
                        value={editDraft.title}
                        onChange={(e) => setEditDraft((p) => ({ ...p, title: e.target.value }))}
                        style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14.5px', fontWeight: 700 }}
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Instructions / Notes</div>
                      <AutoGrowTextarea
                        minHeight={54}
                        maxHeight={140}
                        value={editDraft.description}
                        onChange={(e) => setEditDraft((p) => ({ ...p, description: e.target.value }))}
                        placeholder="Add instructions or client requirements..."
                        style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '13.5px' }}
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Client</div>
                      <select
                        value={editDraft.clientId}
                        onChange={(e) => setEditDraft((p) => ({ ...p, clientId: e.target.value }))}
                        style={{ width: '100%', boxSizing: 'border-box', padding: '10px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '13.5px', fontWeight: 700 }}
                      >
                        <option value="">Internal / Office</option>
                        {clients.filter((c) => c.status !== 'Closed').map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>

                    {/* Due Date with 1-tap Today / Tomorrow / Flexible + Date Picker */}
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '5px' }}>
                        {liveActiveItem.kind === 'deliverable' ? 'Target Delivery Date' : 'Due Date'}
                      </div>
                      <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                        {[
                          { label: 'Today', val: todayStr },
                          {
                            label: 'Tomorrow',
                            val: (() => {
                              const d = new Date();
                              d.setDate(d.getDate() + 1);
                              return toDateStr(d);
                            })(),
                          },
                          { label: 'Flexible', val: '' },
                        ].map((opt) => {
                          const active = (editDraft.dueDate || '') === opt.val;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => setEditDraft((p) => ({ ...p, dueDate: opt.val }))}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: active ? '1.5px solid #0066CC' : '1px solid #CBD5E1',
                                background: active ? '#EFF6FF' : '#F8FAFC',
                                color: active ? '#0066CC' : '#334155',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                        <input
                          type="date"
                          value={editDraft.dueDate || ''}
                          onChange={(e) => setEditDraft((p) => ({ ...p, dueDate: e.target.value }))}
                          style={{ flex: 1, minWidth: '128px', padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '12.5px', fontWeight: 700 }}
                        />
                      </div>
                    </div>

                    {liveActiveItem.kind === 'task' ? (
                      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Assigned To</div>
                          <select
                            value={editDraft.assigneeId}
                            onChange={(e) => setEditDraft((p) => ({ ...p, assigneeId: e.target.value }))}
                            style={{ width: '100%', boxSizing: 'border-box', padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '13px', fontWeight: 700 }}
                          >
                            <option value="">Unassigned</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>{u.name || u.email}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Priority</div>
                          <select
                            value={editDraft.priority}
                            onChange={(e) => setEditDraft((p) => ({ ...p, priority: e.target.value }))}
                            style={{ width: '100%', boxSizing: 'border-box', padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '13px', fontWeight: 700 }}
                          >
                            <option value="High">High / Urgent</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '5px' }}>Work Category</div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#F1F5F9', padding: '4px', borderRadius: '10px' }}>
                          <button
                            type="button"
                            onClick={() => setEditDraft((p) => ({ ...p, isAddOn: false }))}
                            style={{ padding: '7px', borderRadius: '8px', border: 'none', background: !editDraft.isAddOn ? '#FFFFFF' : 'transparent', color: !editDraft.isAddOn ? '#0066CC' : '#64748B', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                          >
                            📦 Package
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditDraft((p) => ({ ...p, isAddOn: true }))}
                            style={{ padding: '7px', borderRadius: '8px', border: 'none', background: editDraft.isAddOn ? '#FFFFFF' : 'transparent', color: editDraft.isAddOn ? '#EA580C' : '#64748B', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                          >
                            ⚡ Extra Service
                          </button>
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                      <button
                        type="button"
                        onClick={() => setEditingDetails(false)}
                        style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submitting || !editDraft.title.trim()}
                        onClick={handleSaveDetailsEdit}
                        style={{ flex: 1.5, padding: '10px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '13.5px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        {submitting ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>
                )}

                {/* UNIFIED SUBMIT WORK BOX (Right at the top when not editing!) */}
                {!editingDetails && !liveActiveItem.isDone && (
                  <div style={{ background: '#FFFFFF', borderRadius: '15px', padding: '12px', border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0F172A' }}>
                        {liveActiveItem.kind === 'deliverable'
                          ? `Complete Step: "${liveActiveItem.activeStage?.label || ''}"`
                          : 'Complete & Submit Work'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openWorkLink('https://drive.google.com')}
                        style={{ padding: '4px 9px', borderRadius: '8px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <ExternalLink size={11} /> Open Drive
                      </button>
                    </div>
                    <input
                      type="url"
                      value={workLinkInput}
                      onChange={(e) => setWorkLinkInput(e.target.value)}
                      placeholder="Paste Google Drive or deliverable link (optional)..."
                      style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14px' }}
                    />
                    <AutoGrowTextarea
                      minHeight={46}
                      maxHeight={120}
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      placeholder="Short note (optional)..."
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: '13.5px' }}
                    />

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handlePrimarySubmit}
                      style={{
                        width: '100%',
                        padding: '13px',
                        borderRadius: '12px',
                        border: 'none',
                        background: liveActiveItem.isPendingVerify ? '#7C3AED' : '#059669',
                        color: '#FFFFFF',
                        fontSize: '14.5px',
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      {liveActiveItem.isPendingVerify ? <ShieldCheck size={17} /> : <CheckCircle2 size={17} />}
                      {submitting
                        ? 'Saving...'
                        : liveActiveItem.isPendingVerify
                        ? 'Approve & Move to Next Step'
                        : liveActiveItem.kind === 'deliverable'
                        ? `Done "${liveActiveItem.activeStage?.label || 'Step'}" → Next`
                        : 'Mark Done & Submit'}
                    </button>

                    {liveActiveItem.kind === 'deliverable' && liveActiveItem.activeStage && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setDelayTarget({ deliverable: liveActiveItem.raw, stageKey: liveActiveItem.activeStage.key })}
                          style={{ flex: 1, padding: '8px', borderRadius: '10px', border: 'none', background: '#FFF7ED', color: '#EA580C', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                        >
                          <AlertCircle size={13} /> Report Delay
                        </button>
                        {canSeeAllTasks && (
                          <button
                            type="button"
                            onClick={handleSkipStage}
                            disabled={submitting}
                            style={{ flex: 1, padding: '8px', borderRadius: '10px', border: 'none', background: '#F1F5F9', color: '#475569', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                          >
                            <FastForward size={13} /> Skip Step
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Existing Submitted Drive Link (1-tap open) */}
                {liveActiveItem.workLink && (
                  <button
                    type="button"
                    onClick={() => openWorkLink(liveActiveItem.workLink)}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '13px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '13.5px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><Link2 size={15} /> Open Submitted Drive / Work Link</span>
                    <ExternalLink size={15} />
                  </button>
                )}

                {/* Work Instructions (for BOTH 1-step & step-by-step) */}
                {!editingDetails && (liveActiveItem.raw?.description || liveActiveItem.raw?.details) && (
                  <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(15,23,42,0.06)' }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '4px' }}>Instructions</div>
                    <MobileExpandableText text={liveActiveItem.raw.description || liveActiveItem.raw.details} title="Instructions" maxLines={3} threshold={120} fontSize={14} color="#0F172A" />
                  </div>
                )}

                {/* STEP-BY-STEP VISUAL TIMELINE (Assign, Per-Stage Date, Clear Date, Add/Remove Step!) */}
                {liveActiveItem.kind === 'deliverable' && (liveActiveItem.stages || []).length > 0 && (
                  <div style={{ background: '#FFFFFF', borderRadius: '15px', padding: '12px', border: '1px solid rgba(15,23,42,0.06)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                      Step-by-Step Progress
                    </div>
                    {liveActiveItem.stages.map((st, idx) => {
                      const isStDone = st.status === 'done' || st.status === 'skipped';
                      const isCur = !liveActiveItem.isDone && st.key === liveActiveItem.activeStage?.key;
                      return (
                        <div
                          key={st.key}
                          style={{
                            padding: '9px 10px',
                            borderRadius: '11px',
                            background: isCur ? '#EFF6FF' : isStDone ? '#F0FDF4' : '#F8FAFC',
                            border: isCur ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                              <span style={{
                                width: 22,
                                height: 22,
                                borderRadius: '50%',
                                background: isStDone ? '#10B981' : isCur ? '#0066CC' : '#E2E8F0',
                                color: isStDone || isCur ? '#FFFFFF' : '#475569',
                                fontSize: '11px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                {isStDone ? <Check size={12} /> : idx + 1}
                              </span>
                              <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>{st.label}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                              <span style={{ fontSize: '11px', fontWeight: 700, color: isCur ? '#0066CC' : '#64748B' }}>
                                {st.status === 'skipped' ? 'Skipped' : isStDone ? 'Done' : st.dueDate || 'Flexible'}
                              </span>
                              {canSeeAllTasks && editingDetails && liveActiveItem.stages.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStageFromDeliverable(st.key)}
                                  style={{ border: 'none', background: '#FEF2F2', color: '#DC2626', borderRadius: '6px', padding: '3px', cursor: 'pointer', display: 'flex' }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingLeft: '29px', flexWrap: 'wrap' }}>
                            {canSeeAllTasks ? (
                              <>
                                <select
                                  value={st.ownerId || ''}
                                  onChange={async (e) => {
                                    await reassignDeliverableStage(liveActiveItem.raw, st.key, e.target.value, sendNotification);
                                    onToast?.('Teammate updated');
                                  }}
                                  style={{ flex: 1, minWidth: '115px', padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '12px', fontWeight: 700, color: st.ownerId ? '#0066CC' : '#64748B' }}
                                >
                                  <option value="">Assign teammate...</option>
                                  {users.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name || u.email}</option>
                                  ))}
                                </select>
                                {!isStDone && (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                    <input
                                      type="date"
                                      value={st.dueDate || ''}
                                      onChange={async (e) => {
                                        await updateStageDueDate(liveActiveItem.raw, st.key, e.target.value);
                                        onToast?.(e.target.value ? `Step date set to ${e.target.value}` : 'Step date set to Flexible');
                                      }}
                                      style={{ width: '118px', padding: '5px 6px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '11.5px', fontWeight: 700, color: st.dueDate ? '#0F172A' : '#94A3B8' }}
                                    />
                                    {st.dueDate && (
                                      <button
                                        type="button"
                                        title="Clear date (make Flexible)"
                                        onClick={async () => {
                                          await updateStageDueDate(liveActiveItem.raw, st.key, '');
                                          onToast?.('Step date set to Flexible');
                                        }}
                                        style={{ width: 24, height: 24, borderRadius: '7px', border: 'none', background: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                      >
                                        <X size={12} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                {st.ownerId ? (userMap[st.ownerId]?.name || 'Assigned') : 'Unassigned'}
                                {st.dueDate ? ` · Due ${st.dueDate}` : ' · Flexible'}
                              </span>
                            )}

                            {st.workLink && (
                              <button
                                type="button"
                                onClick={() => openWorkLink(st.workLink)}
                                style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid #BFDBFE', background: '#FFFFFF', color: '#0066CC', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                              >
                                <ExternalLink size={11} /> Link
                              </button>
                            )}

                            {canSeeAllTasks && isStDone && (
                              <button
                                type="button"
                                onClick={() => handleReturnForRedo(st.key)}
                                style={{ padding: '4px 8px', borderRadius: '7px', border: 'none', background: '#FFFBEB', color: '#B45309', fontSize: '11.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}
                              >
                                <RotateCcw size={11} /> Redo Here
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Add Step inline (Admin) */}
                    {canSeeAllTasks && editingDetails && (
                      <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                        <input
                          type="text"
                          value={newStageLabel}
                          onChange={(e) => setNewStageLabel(e.target.value)}
                          placeholder="+ Add another step..."
                          style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '12.5px' }}
                        />
                        <button
                          type="button"
                          onClick={handleAddStageToDeliverable}
                          style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                        >
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 1-Step Task Quick Assignee & Date Bar (when not in full edit mode) */}
                {!editingDetails && liveActiveItem.kind === 'task' && canSeeAllTasks && (
                  <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.06)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '4px' }}>Teammate</div>
                      <select
                        value={liveActiveItem.assigneeId || ''}
                        onChange={async (e) => {
                          const val = e.target.value;
                          await updateDoc(doc(db, 'tasks', liveActiveItem.id), {
                            assigneeId: val || null,
                            status: liveActiveItem.isDone ? liveActiveItem.raw.status : (val ? 'Pending' : 'To Do'),
                          });
                          onToast?.('Teammate updated');
                        }}
                        style={{ width: '100%', boxSizing: 'border-box', padding: '8px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '13px', fontWeight: 700 }}
                      >
                        <option value="">Unassigned</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.name || u.email}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '4px' }}>Due Date</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input
                          type="date"
                          value={liveActiveItem.dueDate || ''}
                          onChange={async (e) => {
                            await updateDoc(doc(db, 'tasks', liveActiveItem.id), {
                              dueDate: e.target.value || '',
                              updatedAt: Date.now(),
                            });
                            onToast?.(e.target.value ? `Due date set to ${e.target.value}` : 'Due date set to Flexible');
                          }}
                          style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '7px 6px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '12.5px', fontWeight: 700 }}
                        />
                        {liveActiveItem.dueDate && (
                          <button
                            type="button"
                            title="Clear date"
                            onClick={async () => {
                              await updateDoc(doc(db, 'tasks', liveActiveItem.id), { dueDate: '', updatedAt: Date.now() });
                              onToast?.('Due date set to Flexible');
                            }}
                            style={{ width: 26, height: 32, borderRadius: '8px', border: 'none', background: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Admin Actions: Return for Redo, Remind, Delete */}
                {canSeeAllTasks && (
                  <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid rgba(15,23,42,0.06)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                      Return for Redo / Admin Actions
                    </div>
                    <input
                      type="text"
                      value={redoInput}
                      onChange={(e) => setRedoInput(e.target.value)}
                      placeholder="Reason for redo / client change (optional)..."
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '9px', border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: '13px' }}
                    />
                    <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => handleReturnForRedo(null)}
                        disabled={submitting}
                        style={{ flex: 1, padding: '9px 10px', borderRadius: '10px', border: 'none', background: '#FFFBEB', color: '#B45309', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', cursor: 'pointer' }}
                      >
                        <RotateCcw size={13} /> Return for Redo
                      </button>
                      {!liveActiveItem.isDone && liveActiveItem.assigneeId && (
                        <button
                          type="button"
                          onClick={() => handleSendReminder(liveActiveItem)}
                          style={{ padding: '9px 11px', borderRadius: '10px', border: 'none', background: '#F3E5F5', color: '#7B1FA2', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                        >
                          <Bell size={13} /> Remind
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={handleDeleteItem}
                          style={{ padding: '9px 11px', borderRadius: '10px', border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                )}
          </div>
        )}
      </MobileBottomSheet>

      {/* Long-Press Quick Action Menu (Native Finger-Drag to Close) */}
      <MobileBottomSheet
        open={Boolean(longPressItem)}
        onClose={() => setLongPressItem(null)}
        maxWidth="480px"
        header={
          longPressItem && (
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{longPressItem.clientName}</div>
              <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A', lineHeight: 1.25 }}>{longPressItem.title}</div>
            </div>
          )
        }
      >
        {longPressItem && (
          <div style={{ padding: '12px 14px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {!longPressItem.isDone && (
              <button
                type="button"
                onClick={(e) => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  handleQuickDoneCard(e, target);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#ECFDF5', color: '#059669', fontSize: '14.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <CheckCircle2 size={18} /> {longPressItem.isPendingVerify ? 'Approve & Move Next' : 'Mark Done'}
              </button>
            )}
            {canSeeAllTasks && (
              <button
                type="button"
                onClick={() => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  openItemDetail(target, true);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '14.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Edit3 size={18} /> Edit Title, Date &amp; Details
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = longPressItem;
                setLongPressItem(null);
                openItemDetail(target, false);
              }}
              style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0F172A', fontSize: '14.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
            >
              <Link2 size={18} /> Open &amp; Add Drive Link
            </button>
            {longPressItem.workLink && (
              <button
                type="button"
                onClick={() => {
                  const url = longPressItem.workLink;
                  setLongPressItem(null);
                  openWorkLink(url);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #BFDBFE', background: '#FFFFFF', color: '#0066CC', fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <ExternalLink size={18} /> Open Submitted Link
              </button>
            )}
            {canSeeAllTasks && !longPressItem.isDone && longPressItem.assigneeId && (
              <button
                type="button"
                onClick={() => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  handleSendReminder(target);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#F5F3FF', color: '#7C3AED', fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Bell size={18} /> Send Reminder
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  if (!(await confirm(`Delete "${target.title}"?`))) return;
                  if (target.kind === 'task') {
                    await deleteDoc(doc(db, 'tasks', target.id));
                  } else {
                    await deleteDeliverable(target.raw);
                  }
                  onToast?.('Deleted');
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Trash2 size={18} /> Delete Work
              </button>
            )}
          </div>
        )}
      </MobileBottomSheet>

      {/* Delay Auto-Reschedule Sheet */}
      {delayTarget && (
        <DelayReportSheet
          deliverable={delayTarget.deliverable}
          stageKey={delayTarget.stageKey}
          offConfig={offConfig}
          onClose={() => setDelayTarget(null)}
          onSaved={() => {
            setDelayTarget(null);
            onToast?.('Delay logged & dates updated');
          }}
        />
      )}
    </div>
  );
}
