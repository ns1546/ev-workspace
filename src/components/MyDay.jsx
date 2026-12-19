import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, onSnapshot, doc, updateDoc, addDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useActivity } from '../contexts/ActivityContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useSettings } from '../contexts/SettingsContext';
import { isUserAdmin } from '../utils/permissions';
import { AlertCircle, CheckCircle, Target, ArrowRight, ArrowLeft, Briefcase, Clock, CheckSquare, MessageCircle, History, ChevronRight, Search, AlarmClock, ExternalLink, Link2, Plus, SlidersHorizontal, ListTodo, Zap } from 'lucide-react';
import { normalizeWorkUrl, openWorkLink } from '../delivery/templates';
import Pagination from './Pagination';
import Linkify from './Linkify';
import MobileExpandableText from './MobileExpandableText';
import AutoGrowTextarea from './AutoGrowTextarea';
import MyDayStagesSection from '../delivery/MyDayStagesSection';
import MobileBottomSheet from './MobileBottomSheet';
import SwipeableRow from './ui/SwipeableRow';
import HangingActionMenu from './ui/HangingActionMenu';
import { showSmartToast } from '../utils/themeManager';
import { useLongPressManager } from '../hooks/useLongPress';
import { useIsMobile } from '../hooks/useIsMobile';
import '../index.css';
import { useConfirm } from '../contexts/ConfirmContext';

const MyDay = () => {
  const { confirm } = useConfirm();
  const { currentUser, userData } = useAuth();
  const { logActivity } = useActivity();
  const { sendNotification } = useNotifications();
  const { settings, updateSettings } = useSettings();
  const isAdmin = isUserAdmin(userData);
  const allowQuickSubmit = Boolean(settings?.general?.allowQuickSubmit);
  const isMobile = useIsMobile();
  const [tasks, setTasks] = useState([]);
  const [clients, setClients] = useState([]);
  const [users, setUsers] = useState([]);
  const formatLocalDateInput = (dateObj) => {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const formatLocalTimeInput = (dateObj) => {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDateInput(new Date()));
  const [selectedMonth, setSelectedMonth] = useState('all'); // 'all' | 'YYYY-MM'
  const [searchQuery, setSearchQuery] = useState('');
  const [historyMode, setHistoryMode] = useState(false);
  const [sortBy, setSortBy] = useState('priority'); // 'priority' | 'due_date' | 'client' | 'newest' | 'oldest'

  const toggleQuickSubmit = async () => {
    if (!isAdmin) return;
    const next = !allowQuickSubmit;
    try {
      await updateSettings({ 'general.allowQuickSubmit': next });
      showMyDayToast(next ? 'Quick Submit ON (1-tap Done enabled)' : 'Quick Submit OFF (Notes required to complete)');
    } catch {
      showMyDayToast('Could not update Quick Submit setting');
    }
  };
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [responseNotes, setResponseNotes] = useState('');
  const [responseWorkLink, setResponseWorkLink] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  // Mobile-specific state
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [mobileDetailTask, setMobileDetailTask] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [alarmModalTask, setAlarmModalTask] = useState(null);
  const [alarmDate, setAlarmDate] = useState(() => formatLocalDateInput(new Date()));
  const [alarmTime, setAlarmTime] = useState(() => formatLocalTimeInput(new Date(Date.now() + 60 * 60 * 1000)));
  const [alarmMode, setAlarmMode] = useState('both'); // 'alarm' | 'notification' | 'both'
  const [alarmSaving, setAlarmSaving] = useState(false);
  const [myDayToast, setMyDayToast] = useState('');
  const [auditTask, setAuditTask] = useState(null);
  const [showMyDaySearch, setShowMyDaySearch] = useState(false);
  const [stageWorkCount, setStageWorkCount] = useState(0);
  const [longPressTask, setLongPressTask] = useState(null);
  const longPress = useLongPressManager();

  const getMyDayAudit = (task) => {
    if (!task) return { assignedBy: 'Workspace Admin', assignedWhen: 'Not recorded', assignedTo: 'You' };
    const assigner = users.find(u => u.id === (task.assignedBy || task.createdBy));
    const assignee = users.find(u => u.id === task.assigneeId);
    const rawTs = task.assignedAt || task.createdAt;
    const ms = typeof rawTs === 'number' ? rawTs : (rawTs?.toDate ? rawTs.toDate().getTime() : new Date(rawTs).getTime());
    const assignedWhen = !rawTs || isNaN(ms)
      ? 'Not recorded'
      : new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return {
      assignedBy: task.assignedByName || task.createdByName || assigner?.name || 'Workspace Admin',
      assignedTo: assignee?.name || 'You',
      assignedWhen,
    };
  };

  const showMyDayToast = (msg) => {
    setMyDayToast(msg);
    clearTimeout(window.__myDayToastTimer);
    window.__myDayToastTimer = setTimeout(() => setMyDayToast(''), 2800);
  };

  const hasLiveDeadlines = useMemo(
    () =>
      tasks.some(
        (t) =>
          t.assigneeId === currentUser?.uid &&
          t.status !== 'Done' &&
          t.status !== 'Completed' &&
          Boolean(t.reminderDateTime || t.deadline || t.dueDate || t.dueAt || t.targetDate || t.personalAlarmAt)
      ),
    [tasks, currentUser?.uid]
  );

  useEffect(() => {
    if (!hasLiveDeadlines) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNowTick(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, [hasLiveDeadlines]);

  const getTaskDeadlineInfo = (task) => {
    const hasOfficialDeadline = Boolean(task?.reminderDateTime || task?.deadline || task?.dueDate || task?.dueAt || task?.targetDate);
    const raw =
      task?.reminderDateTime ||
      task?.deadline ||
      task?.dueAt ||
      task?.targetDate ||
      (task?.dueDate ? (task?.dueTime ? `${task.dueDate}T${task.dueTime}` : `${task.dueDate}T23:59:59`) : null) ||
      task?.personalAlarmAt ||
      null;
    if (!raw) {
      return { hasDeadline: false, isPersonalAlarm: false, label: 'No deadline set', countdown: 'Flexible', color: '#64748B', bg: 'rgba(100,116,139,0.1)', overdue: false };
    }
    const isPersonalAlarm = !hasOfficialDeadline && Boolean(task?.personalAlarmAt);
    const targetMs = typeof raw === 'number' ? raw : (raw?.toDate ? raw.toDate().getTime() : new Date(raw).getTime());
    if (isNaN(targetMs)) {
      return { hasDeadline: false, isPersonalAlarm: false, label: String(task.dueDate || 'No deadline'), countdown: 'Flexible', color: '#64748B', bg: 'rgba(100,116,139,0.1)', overdue: false };
    }
    const diff = targetMs - nowTick;
    const abs = Math.abs(diff);
    const d = Math.floor(abs / 86400000);
    const h = Math.floor((abs % 86400000) / 3600000);
    const m = Math.floor((abs % 3600000) / 60000);
    const s = Math.floor((abs % 60000) / 1000);
    const timeStr = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
    const dueLabel = new Date(targetMs).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const prefix = isPersonalAlarm ? 'Alarm' : 'Due';

    if (diff < 0) {
      return { hasDeadline: true, isPersonalAlarm, label: `${prefix} ${dueLabel}`, countdown: isPersonalAlarm ? `Alarm passed` : `Overdue ${timeStr}`, color: '#FF3B30', bg: 'rgba(255,59,48,0.12)', overdue: true };
    }
    if (diff < 3600 * 1000) {
      return { hasDeadline: true, isPersonalAlarm, label: `${prefix} ${dueLabel}`, countdown: `${timeStr} left`, color: '#FF3B30', bg: 'rgba(255,59,48,0.12)', overdue: false };
    }
    if (diff < 6 * 3600 * 1000) {
      return { hasDeadline: true, isPersonalAlarm, label: `${prefix} ${dueLabel}`, countdown: `${timeStr} left`, color: '#FF6820', bg: 'rgba(255,104,32,0.12)', overdue: false };
    }
    return { hasDeadline: true, isPersonalAlarm, label: `${prefix} ${dueLabel}`, countdown: `${timeStr} left`, color: isPersonalAlarm ? '#7C3AED' : '#0066CC', bg: isPersonalAlarm ? 'rgba(124,58,237,0.10)' : 'rgba(0,102,204,0.1)', overdue: false };
  };

  const openAlarmForTask = (task) => {
    const baseMs = task?.personalAlarmAt && Number(task.personalAlarmAt) > Date.now()
      ? Number(task.personalAlarmAt)
      : Date.now() + 60 * 60 * 1000;
    const d = new Date(baseMs);
    setAlarmDate(formatLocalDateInput(d));
    setAlarmTime(formatLocalTimeInput(d));
    setAlarmMode(task?.personalAlarmMode || 'both');
    setAlarmModalTask(task);
  };

  const handleSavePersonalAlarm = async () => {
    if (!alarmModalTask || !alarmDate || !alarmTime) return;
    const [yy, mm, dd] = alarmDate.split('-').map(Number);
    const [hh, min] = alarmTime.split(':').map(Number);
    const localDate = new Date(yy, (mm || 1) - 1, dd || 1, hh || 0, min || 0, 0, 0);
    const triggerMs = localDate.getTime();
    if (isNaN(triggerMs)) {
      showMyDayToast('Pick a valid date & time');
      return;
    }
    if (triggerMs <= Date.now() + 15_000) {
      showMyDayToast('Please pick a future date & time (at least 1 min ahead)');
      return;
    }
    setAlarmSaving(true);
    try {
      const title = getTaskDisplayTitle(alarmModalTask);
      const isAlarm = alarmMode === 'alarm' || alarmMode === 'both';
      const isNotif = alarmMode === 'notification' || alarmMode === 'both';

      await updateDoc(doc(db, 'tasks', alarmModalTask.id), {
        personalAlarmAt: triggerMs,
        personalAlarmBy: currentUser?.uid || null,
        personalAlarmMode: alarmMode,
      });
      if (mobileDetailTask?.id === alarmModalTask.id) {
        setMobileDetailTask({ ...mobileDetailTask, personalAlarmAt: triggerMs, personalAlarmMode: alarmMode });
      }
      await addDoc(collection(db, 'alarms'), {
        title: `${isAlarm ? 'Task Alarm' : 'Task Reminder'}: ${title}`,
        body: `Scheduled for "${title}"`,
        triggerAt: triggerMs,
        createdBy: currentUser?.uid || 'user',
        memberIds: currentUser?.uid ? [currentUser.uid] : [],
        taskId: alarmModalTask.id,
        type: isAlarm ? 'personal_task_alarm' : 'personal_task_notification',
        mode: alarmMode,
        active: true,
        createdAt: serverTimestamp(),
      });
      if (window.EvoriseNative?.scheduleExactAlert) {
        if (isAlarm) {
          window.EvoriseNative.scheduleExactAlert(JSON.stringify({
            id: `myday_alarm_${alarmModalTask.id}`,
            title: `Task Alarm: ${title}`,
            body: `Time to work on "${title}"`,
            triggerAtMillis: triggerMs,
            type: 'critical',
            module: 'myday',
            linkedTaskId: alarmModalTask.id,
            speakAloud: true,
            fullScreen: true,
            persistentEscalation: false,
          }));
        }
        if (isNotif) {
          // If Both: send a gentle notification 5 min before (when > 6 min away); if Notification-only: exact time
          const notifTrigger = alarmMode === 'both' && (triggerMs - Date.now() > 6 * 60_000)
            ? triggerMs - 5 * 60_000
            : triggerMs;
          window.EvoriseNative.scheduleExactAlert(JSON.stringify({
            id: `myday_notif_${alarmModalTask.id}`,
            title: alarmMode === 'both' ? `Upcoming in 5m: ${title}` : `Task Reminder: ${title}`,
            body: `Scheduled reminder for "${title}"`,
            triggerAtMillis: notifTrigger,
            type: 'reminder',
            module: 'myday',
            linkedTaskId: alarmModalTask.id,
            speakAloud: false,
            fullScreen: false,
            persistentEscalation: false,
          }));
        }
      }
      const nice = localDate.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const modeLabel = alarmMode === 'both' ? 'Alarm + Notification' : alarmMode === 'alarm' ? 'Alarm' : 'Notification';
      showMyDayToast(`${modeLabel} set for ${nice}`);
      setAlarmModalTask(null);
    } catch (err) {
      console.error('Failed to save personal alarm', err);
      showMyDayToast('Could not save alarm');
    } finally {
      setAlarmSaving(false);
    }
  };

  useEffect(() => {
    const unsubTasks = onSnapshot(collection(db, 'tasks'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setTasks(data);
    });
    const unsubClients = onSnapshot(collection(db, 'clients'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setClients(data);
    });
    const unsubUsers = onSnapshot(collection(db, 'users'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setUsers(data);
    });
    return () => { unsubTasks(); unsubClients(); unsubUsers(); };
  }, []);

  const getClientName = (task) => {
    const c = clients.find(cl => cl.id === task.clientId);
    return c ? c.name : 'Internal / No Client';
  };

  const getTaskDisplayTitle = (task) => {
    if (task.customName) return task.customName;
    if (task.type === 'service_task') return `${task.serviceName} #${task.sequence}`;
    if (task.type === 'workflow_task') return `Workflow: ${task.taskName}`;
    return task.taskName || 'Untitled Task';
  };

  // Exclude 'delivery_stage' mirror tasks here because MyDayStagesSection displays them cleanly grouped (ZERO duplicates!)
  const myTasks = tasks.filter(t => t.assigneeId === currentUser?.uid && t.type !== 'delivery_stage');

  const previousPendingTasks = useMemo(() => {
    return myTasks.filter(t => {
       if (t.status === 'Done') return false;
       let tDate = '';
       if (t.createdAt) { 
         try { 
           const d = typeof t.createdAt === 'number' ? new Date(t.createdAt) : (t.createdAt.toDate ? t.createdAt.toDate() : new Date(t.createdAt));
           if (!isNaN(d.getTime())) tDate = formatLocalDateInput(d);
         } catch { /* ignore invalid date */ } 
       }
       return tDate && tDate < selectedDate;
    });
  }, [myTasks, selectedDate]);

  const todaysTasks = useMemo(() => {
    return myTasks.filter(t => {
       let tDate = '';
       if (t.createdAt) { 
         try { 
           const d = typeof t.createdAt === 'number' ? new Date(t.createdAt) : (t.createdAt.toDate ? t.createdAt.toDate() : new Date(t.createdAt));
           if (!isNaN(d.getTime())) tDate = formatLocalDateInput(d);
         } catch { /* ignore invalid date */ } 
       }
       return tDate === selectedDate;
    });
  }, [myTasks, selectedDate]);

  const isMyTaskDone = (t) => t?.status === 'Done' || t?.status === 'Completed' || t?.status === 'Late Submit' || t?.status === 'pending_edit';
  const getMyTaskLink = (t) => t?.workLink || t?.assigneeLink || '';
  const getMyTaskNotes = (t) => t?.submissionNotes || t?.assigneeNotes || '';

  const getTaskMonthKey = (t) => {
    const raw = t?.dueDate || t?.targetDate || t?.completedAt || t?.createdAt;
    if (!raw) return '';
    if (typeof raw === 'string' && /^\d{4}-\d{2}/.test(raw)) return raw.slice(0, 7);
    try {
      const d = typeof raw === 'number' ? new Date(raw) : (raw.toDate ? raw.toDate() : new Date(raw));
      if (isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    } catch {
      return '';
    }
  };

  const availableMonths = useMemo(() => {
    const set = new Set();
    const now = new Date();
    set.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    myTasks.forEach((t) => {
      const mk = getTaskMonthKey(t);
      if (mk) set.add(mk);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [myTasks]);

  const wizardTasks = useMemo(() => {
    let combined = [];
    if (historyMode) {
      combined = myTasks.filter(t => isMyTaskDone(t));
    } else {
      // Show ALL pending assigned tasks reliably (never hide tasks due to date mismatch)
      combined = myTasks.filter(t => !isMyTaskDone(t));
    }
    if (selectedMonth && selectedMonth !== 'all') {
      combined = combined.filter(t => {
        const mk = getTaskMonthKey(t);
        return !mk || mk === selectedMonth;
      });
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      combined = combined.filter(t =>
        getTaskDisplayTitle(t).toLowerCase().includes(q) ||
        getClientName(t).toLowerCase().includes(q)
      );
    }
    const getMs = (val) => {
      if (!val) return 0;
      return typeof val === 'number' ? val : (val.toDate ? val.toDate().getTime() : new Date(val).getTime());
    };
    const getDueMs = (t) => {
      const raw = t?.reminderDateTime || t?.deadline || t?.dueAt || t?.dueDate || t?.targetDate;
      if (!raw) return Number.MAX_SAFE_INTEGER;
      const ms = getMs(raw);
      return isNaN(ms) || ms === 0 ? Number.MAX_SAFE_INTEGER : ms;
    };
    
    combined.sort((a, b) => {
      const msA = getMs(a.createdAt);
      const msB = getMs(b.createdAt);
      if (sortBy === 'due_date') {
        const dA = getDueMs(a);
        const dB = getDueMs(b);
        if (dA !== dB) return dA - dB;
        return msB - msA;
      } else if (sortBy === 'client') {
        return getClientName(a).localeCompare(getClientName(b));
      } else if (sortBy === 'priority') {
        const pMap = { 'High': 3, 'Medium': 2, 'Low': 1, '': 0, undefined: 0 };
        if (pMap[a.priority] !== pMap[b.priority]) return pMap[b.priority] - pMap[a.priority];
        return msB - msA;
      } else if (sortBy === 'oldest') {
        return msA - msB;
      }
      return msB - msA; // newest fallback
    });
    return combined;
  }, [myTasks, sortBy, searchQuery, historyMode, selectedMonth]);

  const paginatedQueue = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return wizardTasks.slice(start, start + itemsPerPage);
  }, [wizardTasks, currentPage, itemsPerPage]);

  useEffect(() => {
    if (!activeTaskId && paginatedQueue.length > 0) setActiveTaskId(paginatedQueue[0].id);
  }, [paginatedQueue, activeTaskId]);

  const activeTask = wizardTasks.find(t => t.id === activeTaskId) || null;
  const activeTaskGlobalIndex = wizardTasks.findIndex(t => t.id === activeTaskId);

  useEffect(() => {
    const notes = activeTask?.submissionNotes || activeTask?.assigneeNotes || '';
    setResponseNotes(notes);
    setResponseWorkLink(activeTask?.workLink || activeTask?.assigneeLink || '');
  }, [activeTask?.id]);

  const handleSkip = () => {
    if (activeTaskGlobalIndex < wizardTasks.length - 1) {
      const nextTask = wizardTasks[activeTaskGlobalIndex + 1];
      setActiveTaskId(nextTask.id);
      const nextTaskPage = Math.ceil((activeTaskGlobalIndex + 2) / itemsPerPage);
      if (nextTaskPage !== currentPage) setCurrentPage(nextTaskPage);
    }
  };

  const handlePrevious = () => {
    if (activeTaskGlobalIndex > 0) {
      const prevTask = wizardTasks[activeTaskGlobalIndex - 1];
      setActiveTaskId(prevTask.id);
      const prevTaskPage = Math.ceil(activeTaskGlobalIndex / itemsPerPage);
      if (prevTaskPage !== currentPage) setCurrentPage(prevTaskPage);
    }
  };

  const handleSubmitResponse = async (overrideTask = null) => {
    const isEvent = overrideTask && typeof overrideTask.preventDefault === 'function';
    const targetTask = (!overrideTask || isEvent) ? activeTask : overrideTask;
    if (!targetTask) return;
    const isActiveSheet = targetTask.id === activeTask?.id || targetTask.id === mobileDetailTask?.id;
    const cleanNotes = String(isActiveSheet ? responseNotes : getMyTaskNotes(targetTask) || '').trim();
    if (!allowQuickSubmit && !cleanNotes) {
      showMyDayToast('Please write submission notes before marking done');
      if (isMobile && !mobileDetailOpen) {
        setMobileDetailTask(targetTask);
        setResponseNotes(getMyTaskNotes(targetTask));
        setResponseWorkLink(getMyTaskLink(targetTask));
        setMobileDetailOpen(true);
      }
      return;
    }
    const cleanLink = isActiveSheet ? normalizeWorkUrl(responseWorkLink) : getMyTaskLink(targetTask);
    const today = formatLocalDateInput(new Date());
    const prevStatus = targetTask.status || 'Pending';
    const submittedLate = Boolean(targetTask.dueDate && today > targetTask.dueDate);
    const now = Date.now();
    await updateDoc(doc(db, 'tasks', targetTask.id), {
      status: 'Done',
      submittedLate,
      completedAt: now,
      submittedAt: now,
      submissionNotes: cleanNotes,
      assigneeNotes: cleanNotes,
      workLink: cleanLink,
      assigneeLink: cleanLink,
      reopenReason: '',
    });
    sendNotification?.({
      title: 'Work Submitted',
      body: `${userData?.name || 'Teammate'} completed: ${getTaskDisplayTitle(targetTask)}`,
      module: 'evoboard',
      targetUid: 'admin',
      type: submittedLate ? 'warning' : 'success',
    });
    logActivity({ action: 'COMPLETE_DASHBOARD_TASK', module: 'myday', detail: `Completed: ${getTaskDisplayTitle(targetTask)}` });
    showSmartToast(`Done: ${getTaskDisplayTitle(targetTask)}`, {
      type: 'success',
      undoLabel: 'Undo',
      onUndo: async () => {
        await updateDoc(doc(db, 'tasks', targetTask.id), { status: prevStatus, completedAt: null });
      },
    });
    if (targetTask.id === activeTask?.id) handleSkip();
    if (isMobile) { setMobileDetailOpen(false); setMobileDetailTask(null); }
  };

  const handleUndo = async (overrideTask = null) => {
    const isEvent = overrideTask && overrideTask.nativeEvent;
    const targetTask = (!overrideTask || isEvent) ? activeTask : overrideTask;
    if (!targetTask) return;
    if (await confirm('Reopen this task?')) {
      await updateDoc(doc(db, 'tasks', targetTask.id), { status: 'Pending', completedAt: null, editRequested: false });
      logActivity({ action: 'UNDO_TASK', module: 'myday', detail: `Reopened: ${getTaskDisplayTitle(targetTask)}` });
      if (isMobile) { setMobileDetailOpen(false); setMobileDetailTask(null); }
    }
  };

  const completedToday = todaysTasks.filter(t => t.status === 'Done').length;
  const totalToday = todaysTasks.length;
  const progressPercent = totalToday === 0 ? 100 : Math.round((completedToday / totalToday) * 100);

  // ── MOBILE RENDER ───────────────────────────────────────────
  if (isMobile) {
    const pPill  = p => p==='High'?'mob-pill--red':p==='Medium'?'mob-pill--orange':'mob-pill--green';

    const openDetail = (task) => {
      setMobileDetailTask(task);
      setResponseNotes(getMyTaskNotes(task));
      setResponseWorkLink(getMyTaskLink(task));
      setMobileDetailOpen(true);
    };

    const histTasks = paginatedQueue;

    const formatDate = (val) => {
      if (!val) return '';
      try {
        const d = typeof val === 'number' ? new Date(val) : (val.toDate ? val.toDate() : new Date(val));
        if (isNaN(d.getTime())) return '';
        return d.toLocaleDateString();
      } catch { return ''; }
    };

    const totalPendingRegular = myTasks.filter(t => !isMyTaskDone(t)).length;
    const totalPendingAll = totalPendingRegular + stageWorkCount;
    const totalDoneAll = myTasks.filter(t => isMyTaskDone(t)).length;

    const renderCleanTaskCard = (task) => {
      const dl = getTaskDeadlineInfo(task);
      const prioColor = task.priority === 'High' ? '#DC2626' : task.priority === 'Medium' ? '#D97706' : '#059669';
      const prioBg = task.priority === 'High' ? '#FEF2F2' : task.priority === 'Medium' ? '#FFFBEB' : '#ECFDF5';
      return (
        <SwipeableRow
          key={task.id}
          rightLabel={allowQuickSubmit ? 'Quick Done' : 'Submit'}
          rightColor={allowQuickSubmit ? '#059669' : '#0066CC'}
          onSwipeRight={() => (allowQuickSubmit ? handleSubmitResponse(task) : openDetail(task))}
          leftLabel="Alarm"
          leftColor="#7C3AED"
          leftIcon={<AlarmClock size={16} />}
          onSwipeLeft={() => openAlarmForTask(task)}
        >
        <div
          {...longPress.bind(() => setLongPressTask(task))}
          onClick={longPress.guardClick(() => openDetail(task))}
          style={{
            background: 'var(--evo-surface, #FFFFFF)',
            borderRadius: '16px',
            padding: '13px 14px',
            boxShadow: 'var(--evo-shadow-sm, 0 1px 4px rgba(15,23,42,0.06))',
            border: task.reopenReason ? '1.5px solid #F59E0B' : '1px solid var(--evo-border, rgba(15,23,42,0.05))',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            cursor: 'pointer',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {task.clientId ? getClientName(task) : 'General Task'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
              {task.priority && (
                <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '6px', background: prioBg, color: prioColor }}>
                  {task.priority}
                </span>
              )}
              <span style={{ fontSize: '11px', fontWeight: 700, color: dl.color, background: dl.bg, padding: '2px 7px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Clock size={10} /> {dl.countdown}
              </span>
            </div>
          </div>

          <MobileExpandableText
            text={getTaskDisplayTitle(task)}
            title={task.clientId ? getClientName(task) : 'Task Details'}
            subtitle={dl.hasDeadline ? dl.label : 'Flexible'}
            maxLines={2}
            threshold={72}
            fontSize={14.5}
            fontWeight={700}
            color="#0F172A"
          />

          {task.reopenReason && (
            <div style={{ padding: '6px 9px', borderRadius: '8px', background: '#FFFBEB', color: '#B45309', fontSize: '12px', fontWeight: 700 }}>
              ↺ Returned for Redo: {task.reopenReason}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
            {allowQuickSubmit ? (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); handleSubmitResponse(task); }}
                  style={{ flex: 1, padding: '9px 12px', borderRadius: '10px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                >
                  <CheckCircle size={14} /> Quick Done
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openDetail(task); }}
                  style={{ padding: '9px 12px', borderRadius: '10px', border: '1px solid var(--evo-border-strong, #CBD5E1)', background: 'var(--evo-surface, #FFFFFF)', color: 'var(--evo-text, #334155)', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Notes
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); openDetail(task); }}
                style={{ flex: 1, padding: '9px 12px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
              >
                <CheckCircle size={14} /> Submit Notes &amp; Done
              </button>
            )}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); openAlarmForTask(task); }}
              aria-label="Set Personal Alarm"
              title="Set Personal Alarm"
              style={{ width: 36, height: 36, borderRadius: '10px', border: '1px solid var(--evo-border, #E2E8F0)', background: 'var(--evo-purple-soft, #F5F3FF)', color: 'var(--evo-purple, #6D28D9)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
            >
              <AlarmClock size={15} />
            </button>
          </div>
        </div>
        </SwipeableRow>
      );
    };

    return (
      <div className="mob-page" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>

        {/* ── Ultra-Clean Single 42px Control Bar (Zero clutter!) ── */}
        <div style={{ padding: '8px 14px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexShrink: 0 }}>
          <div className="evo-seg-bar" style={{ flex: 1, margin: 0 }}>
            <button
              type="button"
              className={`evo-seg-btn ${!historyMode ? 'active' : ''}`}
              onClick={() => { setHistoryMode(false); setCurrentPage(1); setActiveTaskId(null); }}
            >
              To Do ({totalPendingAll})
            </button>
            <button
              type="button"
              className={`evo-seg-btn ${historyMode ? 'active' : ''}`}
              onClick={() => { setHistoryMode(true); setCurrentPage(1); setActiveTaskId(null); }}
            >
              Completed ({totalDoneAll})
            </button>
          </div>
          <HangingActionMenu
            direction="down"
            align="right"
            size="md"
            accent="#0066CC"
            triggerIcon={<SlidersHorizontal size={16} strokeWidth={2.3} />}
            ariaLabel="My Day actions"
            items={[
              {
                id: 'quick-task',
                label: 'New Quick Task',
                icon: <Plus size={16} />,
                color: '#0066CC',
                onClick: () => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } })),
              },
              {
                id: 'search-sort',
                label: showMyDaySearch ? 'Hide Search' : 'Search & Sort',
                icon: <Search size={16} />,
                color: '#0EA5E9',
                onClick: () => setShowMyDaySearch((v) => !v),
              },
              {
                id: 'alarms',
                label: 'Work Alarms',
                icon: <AlarmClock size={16} />,
                color: '#7C3AED',
                onClick: () => window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: 'alarms' } })),
              },
              ...(isAdmin
                ? [
                    {
                      id: 'toggle-quick-submit',
                      label: allowQuickSubmit ? 'Quick Submit: ON' : 'Quick Submit: OFF',
                      icon: <Zap size={16} />,
                      color: allowQuickSubmit ? '#059669' : '#EA580C',
                      onClick: toggleQuickSubmit,
                    },
                  ]
                : []),
              {
                id: 'all-tasks',
                label: 'Open All Tasks',
                icon: <ListTodo size={16} />,
                color: '#10B981',
                onClick: () => window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: 'evoboard' } })),
              },
            ]}
          />
        </div>

        {/* Compact Always-Visible Monthly Filter & Sort Bar (+ Admin Quick Submit Pill) */}
        <div style={{ padding: '0 14px 8px', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Filter by month"
            value={selectedMonth}
            onChange={(e) => { setSelectedMonth(e.target.value); setCurrentPage(1); setActiveTaskId(null); }}
            style={{ flex: 1, minWidth: 112, minHeight: 34, padding: '5px 8px', borderRadius: 10, border: '1px solid rgba(15,23,42,0.09)', fontWeight: 700, background: '#FFFFFF', fontSize: 12, color: '#0F172A' }}
          >
            <option value="all">All Months</option>
            {availableMonths.map((mk) => {
              const [y, m] = mk.split('-').map(Number);
              const label = new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
              return <option key={mk} value={mk}>{label}</option>;
            })}
          </select>
          <select
            aria-label="Sort tasks"
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value); setCurrentPage(1); setActiveTaskId(null); }}
            style={{ flex: 1, minWidth: 112, minHeight: 34, padding: '5px 8px', borderRadius: 10, border: '1px solid rgba(15,23,42,0.09)', fontWeight: 700, background: '#FFFFFF', fontSize: 12, color: '#0F172A' }}
          >
            <option value="priority">Urgent First</option>
            <option value="due_date">Due Date</option>
            <option value="client">Client (A–Z)</option>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
          </select>
          {isAdmin && (
            <button
              type="button"
              onClick={toggleQuickSubmit}
              style={{
                minHeight: 34,
                padding: '5px 9px',
                borderRadius: 10,
                border: allowQuickSubmit ? '1px solid #A7F3D0' : '1px solid #FED7AA',
                background: allowQuickSubmit ? '#ECFDF5' : '#FFF7ED',
                color: allowQuickSubmit ? '#059669' : '#EA580C',
                fontSize: 11.5,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                flexShrink: 0,
              }}
            >
              <Zap size={12} /> {allowQuickSubmit ? 'Quick: ON' : 'Quick: OFF'}
            </button>
          )}
        </div>

        {/* Collapsible Search */}
        {(showMyDaySearch || searchQuery) && (
          <div style={{ padding: '0 14px 8px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <div className="evo-mob-search-box" style={{ flex: 1 }}>
              <Search size={15} color="#94A3B8" />
              <input type="text" placeholder="Search my work or client..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            </div>
          </div>
        )}

        {/* ── Grouped Multi-Stage Client Package Work (Zero duplicates!) ── */}
        {!historyMode && (
          <MyDayStagesSection
            users={users}
            searchQuery={searchQuery}
            selectedMonth={selectedMonth}
            sortBy={sortBy}
            allowQuickSubmit={allowQuickSubmit}
            onToast={showMyDayToast}
            onCountChange={setStageWorkCount}
          />
        )}

        {/* ── Individual Tasks List ────────────────────────────────── */}
        <div style={{ paddingBottom: 104 }}>

          {wizardTasks.length === 0 && (historyMode || stageWorkCount === 0) ? (
            <div className="mob-empty" style={{ paddingTop: 32 }}>
              <div className="mob-empty__icon">
                <Target size={36} color={historyMode ? '#8E8E93' : '#34C759'} />
              </div>
              <p className="mob-empty__title">{historyMode ? 'No completed work yet' : 'All caught up! 🎉'}</p>
              <p className="mob-empty__sub">
                {historyMode ? 'Finished tasks will show up here.' : 'You have no pending work right now.'}
              </p>
            </div>
          ) : historyMode ? (
            <div style={{ padding: '4px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {histTasks.map(task => {
                const link = getMyTaskLink(task);
                return (
                <div
                  key={task.id}
                  onClick={() => openDetail(task)}
                  style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px 14px', boxShadow: '0 1px 3px rgba(15,23,42,0.05)', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
                >
                  <div className="mob-task-row__check done" style={{ flexShrink: 0 }}><CheckCircle size={14} color="white" /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#64748B', textDecoration: 'line-through', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {getTaskDisplayTitle(task)}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#8E8E93', marginTop: 2 }}>
                      {task.clientId ? `${getClientName(task)} · ` : ''}{formatDate(task.completedAt || task.submittedAt || task.createdAt)}
                    </div>
                  </div>
                  {link && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openWorkLink(link); }}
                      style={{ padding: '6px 9px', borderRadius: '8px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', flexShrink: 0 }}
                    >
                      <ExternalLink size={11} /> Link
                    </button>
                  )}
                  <ChevronRight size={16} color="#CBD5E1" />
                </div>
                );
              })}
            </div>
          ) : wizardTasks.length > 0 ? (
            <div style={{ padding: '4px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {stageWorkCount > 0 && (
                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', paddingTop: 4 }}>
                  Other Assigned Tasks ({wizardTasks.length})
                </div>
              )}
              {paginatedQueue.map(renderCleanTaskCard)}
            </div>
          ) : null}

          {/* Mobile Pagination — only show if > 1 page */}
          {wizardTasks.length > itemsPerPage && (
            <div style={{ padding: '14px' }}>
              <Pagination
                currentPage={currentPage}
                totalItems={wizardTasks.length}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={(val) => { setItemsPerPage(val); setCurrentPage(1); }}
              />
            </div>
          )}
        </div>

        {/* ── Task Detail Bottom Sheet (Native Finger-Drag!) ─────────────── */}
        <MobileBottomSheet
          open={Boolean(mobileDetailOpen && mobileDetailTask)}
          onClose={() => setMobileDetailOpen(false)}
          maxWidth="540px"
          maxHeight="90dvh"
          header={
            mobileDetailTask && (
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{mobileDetailTask.clientId ? getClientName(mobileDetailTask) : 'My Day Task'}</div>
                <div style={{ fontSize: '16.5px', fontWeight: 800, color: 'var(--evo-text, #0F172A)', lineHeight: 1.25 }}>{getTaskDisplayTitle(mobileDetailTask)}</div>
              </div>
            )
          }
        >
          {mobileDetailTask && (
            <div style={{ paddingBottom: 'calc(28px + env(safe-area-inset-bottom))' }}>
                {/* Live Deadline Countdown Banner + 1-Tap Set Alarm */}
                {(() => {
                  const dl = getTaskDeadlineInfo(mobileDetailTask);
                  return (
                    <div style={{ margin: '12px 16px 4px', padding: '12px 14px', borderRadius: 14, background: dl.bg, border: `1px solid ${dl.color}33`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: dl.color, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          {dl.overdue ? 'Deadline Missed' : 'Live Deadline Countdown'}
                        </div>
                        <div style={{ fontSize: 17, fontWeight: 900, color: dl.color, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
                          {dl.countdown}
                        </div>
                        <div style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>{dl.label}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAlarmForTask(mobileDetailTask)}
                        style={{ padding: '9px 12px', borderRadius: 11, border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', flexShrink: 0 }}
                      >
                        <AlarmClock size={14} /> Set Alarm
                      </button>
                    </div>
                  );
                })()}
                {/* Title + Status */}
                <div style={{ padding:'12px 16px 0' }}>
                  <div style={{ display:'flex', gap:8, marginBottom:8, flexWrap:'wrap' }}>
                    {mobileDetailTask.priority && (
                      <span className={`mob-pill ${pPill(mobileDetailTask.priority)}`}>{mobileDetailTask.priority}</span>
                    )}
                    <span className={`mob-pill ${mobileDetailTask.status==='Done' ? 'mob-pill--green' : 'mob-pill--blue'}`}>
                      {mobileDetailTask.status==='Done' ? 'Completed' : 'Pending'}
                    </span>
                  </div>
                  <h2 style={{ margin:'0 0 4px', fontSize:22, fontWeight:700, color:'#000', letterSpacing:'-0.02em', lineHeight:1.2 }}>
                    {getTaskDisplayTitle(mobileDetailTask)}
                  </h2>
                  {mobileDetailTask.clientId && (
                    <div style={{ color: '#007AFF', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                      Client: {getClientName(mobileDetailTask)}
                    </div>
                  )}
                  {(() => {
                    const audit = getMyDayAudit(mobileDetailTask);
                    return (
                      <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 12, background: '#F8FAFC', border: '1px solid rgba(15,23,42,0.06)', fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <div>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Assigned By</div>
                          <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 1 }}>{audit.assignedBy}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Assigned Time</div>
                          <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 1 }}>{audit.assignedWhen}</div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Instructions */}
                <p className="mob-sec-hdr" style={{ paddingTop:0 }}>Instructions</p>
                <div className="mob-group" style={{ marginBottom:0 }}>
                  <div style={{ padding:'12px 14px' }}>
                    <MobileExpandableText
                      text={mobileDetailTask.description || mobileDetailTask.notes || 'No details provided for this task.'}
                      title="Task Instructions"
                      maxLines={3}
                      threshold={120}
                      useSheet={true}
                      fontSize={14.5}
                      color="#0F172A"
                    />
                  </div>
                </div>

                {/* Response notes + Google Drive / Work Link */}
                {!isMyTaskDone(mobileDetailTask) && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px 6px' }}>
                      <p className="mob-sec-hdr" style={{ padding: 0, margin: 0 }}>Drive / Work Link</p>
                      <button
                        type="button"
                        onClick={() => openWorkLink('https://drive.google.com')}
                        style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: 8, padding: '5px 10px', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                      >
                        <ExternalLink size={12} /> Open Drive
                      </button>
                    </div>
                    <div className="mob-form-group" style={{ marginBottom: 8 }}>
                      <input
                        type="url"
                        className="mob-form-input"
                        value={responseWorkLink}
                        onChange={e => setResponseWorkLink(e.target.value)}
                        placeholder="Paste Google Drive or deliverable link..."
                        style={{ width: '100%', padding: '12px 14px', border: 'none', outline: 'none', fontSize: 14.5, boxSizing: 'border-box' }}
                      />
                    </div>
                    {responseWorkLink.trim() && (
                      <div style={{ padding: '0 16px 8px' }}>
                        <button
                          type="button"
                          onClick={() => openWorkLink(responseWorkLink)}
                          style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Link2 size={14} /> Open Link Directly</span>
                          <ExternalLink size={14} />
                        </button>
                      </div>
                    )}
                    <p className="mob-sec-hdr">Your Response</p>
                    <div className="mob-form-group" style={{ marginBottom:0, padding: '8px' }}>
                      <AutoGrowTextarea
                        minHeight={72}
                        maxHeight={180}
                        value={responseNotes}
                        onChange={e => setResponseNotes(e.target.value)}
                        placeholder="Type your notes, completion summary..."
                        style={{ border: 'none', padding: '6px 8px', fontSize: '15px' }}
                      />
                    </div>
                  </>
                )}

                {/* Submitted Drive / Work Link (direct click, no copy needed) */}
                {getMyTaskLink(mobileDetailTask) && (
                  <div style={{ padding: '12px 16px 0' }}>
                    <button
                      type="button"
                      onClick={() => openWorkLink(getMyTaskLink(mobileDetailTask))}
                      style={{ width: '100%', padding: '12px 14px', borderRadius: 12, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Link2 size={15} /> Open Submitted Drive / Work Link</span>
                      <ExternalLink size={15} />
                    </button>
                  </div>
                )}

                {/* Submitted notes (read-only) */}
                {getMyTaskNotes(mobileDetailTask) && isMyTaskDone(mobileDetailTask) && (
                  <>
                    <p className="mob-sec-hdr">Submitted Notes</p>
                    <div className="mob-group" style={{ marginBottom:0 }}>
                      <div style={{ padding:'14px 16px' }}>
                        <MobileExpandableText
                          text={getMyTaskNotes(mobileDetailTask)}
                          title="Submitted Notes"
                          maxLines={3}
                          threshold={100}
                          fontSize={15}
                          color="#0F172A"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="mob-spacer-lg" />

              {/* Sheet Footer with Prev/Next Focus Stepper */}
              <div className="mob-sheet__footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(() => {
                  const idx = paginatedQueue.findIndex(t => t.id === mobileDetailTask.id);
                  if (idx === -1 || paginatedQueue.length <= 1) return null;
                  return (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        disabled={idx <= 0}
                        onClick={() => openDetail(paginatedQueue[idx - 1])}
                        style={{ flex: 1, padding: '9px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: '#FFFFFF', color: idx <= 0 ? '#CBD5E1' : '#0F172A', fontSize: 13, fontWeight: 700, cursor: idx <= 0 ? 'default' : 'pointer' }}
                      >
                        ‹ Prev Task
                      </button>
                      <button
                        type="button"
                        disabled={idx >= paginatedQueue.length - 1}
                        onClick={() => openDetail(paginatedQueue[idx + 1])}
                        style={{ flex: 1, padding: '9px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: '#FFFFFF', color: idx >= paginatedQueue.length - 1 ? '#CBD5E1' : '#0F172A', fontSize: 13, fontWeight: 700, cursor: idx >= paginatedQueue.length - 1 ? 'default' : 'pointer' }}
                      >
                        Next Task ›
                      </button>
                    </div>
                  );
                })()}
                {!isMyTaskDone(mobileDetailTask) ? (
                  <button className="mob-btn mob-btn--green"
                    onClick={() => handleSubmitResponse(mobileDetailTask)}>
                    <CheckCircle size={20} /> Submit Work &amp; Mark Done
                  </button>
                ) : mobileDetailTask.status !== 'pending_edit' ? (
                  <button className="mob-btn mob-btn--ghost"
                    onClick={() => handleUndo(mobileDetailTask)}>
                    Reopen Task
                  </button>
                ) : (
                  <button className="mob-btn mob-btn--ghost" disabled>
                    Edit Requested — Awaiting Admin
                  </button>
                )}
              </div>
            </div>
          )}
        </MobileBottomSheet>

        {/* ── Inline Personal Task Alarm Bottom Sheet (Native Finger-Drag!) ──── */}
        <MobileBottomSheet
          open={Boolean(alarmModalTask)}
          onClose={() => setAlarmModalTask(null)}
          disabled={alarmSaving}
          maxWidth="500px"
          header={<div style={{ fontSize: 16.5, fontWeight: 800, color: 'var(--evo-text, #0F172A)' }}>Set Personal Alarm</div>}
        >
          {alarmModalTask && (
            <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--evo-text, #0F172A)', marginBottom: 12 }}>
                {getTaskDisplayTitle(alarmModalTask)}
              </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  {[
                    { label: '+15 min', offsetMin: 15 },
                    { label: '+1 hour', offsetMin: 60 },
                    { label: '+3 hours', offsetMin: 180 },
                  ].map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        const t = new Date(Date.now() + p.offsetMin * 60000);
                        setAlarmDate(formatLocalDateInput(t));
                        setAlarmTime(formatLocalTimeInput(t));
                      }}
                      style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid rgba(0,102,204,0.22)', background: 'rgba(0,102,204,0.08)', color: '#0066CC', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const t = new Date(Date.now() + 86400000);
                      setAlarmDate(formatLocalDateInput(t));
                      setAlarmTime('09:00');
                    }}
                    style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid rgba(124,58,237,0.22)', background: 'rgba(124,58,237,0.08)', color: '#6D28D9', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Tomorrow 9 AM
                  </button>
                </div>

                {/* Alert Mode Picker: Notification | Alarm | Both */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 14 }}>
                  {[
                    { key: 'notification', label: 'Notification' },
                    { key: 'alarm', label: 'Loud Alarm' },
                    { key: 'both', label: 'Both' },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setAlarmMode(m.key)}
                      style={{
                        padding: '9px 6px',
                        borderRadius: 11,
                        border: alarmMode === m.key ? '1.5px solid #0066CC' : '1px solid #CBD5E1',
                        background: alarmMode === m.key ? '#EFF6FF' : '#FFFFFF',
                        color: alarmMode === m.key ? '#0066CC' : '#334155',
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="mob-form-group" style={{ marginBottom: 16 }}>
                  <div className="mob-form-row">
                    <span className="mob-form-label">Date</span>
                    <input type="date" className="mob-form-select" value={alarmDate} onChange={e => setAlarmDate(e.target.value)} />
                  </div>
                  <div className="mob-form-row" style={{ borderBottom: 'none' }}>
                    <span className="mob-form-label">Time</span>
                    <input type="time" className="mob-form-select" value={alarmTime} onChange={e => setAlarmTime(e.target.value)} />
                  </div>
                </div>

                <button
                  type="button"
                  className="mob-btn mob-btn--blue"
                  disabled={alarmSaving}
                  onClick={handleSavePersonalAlarm}
                >
                  <AlarmClock size={18} /> {alarmSaving ? 'Scheduling…' : alarmMode === 'notification' ? 'Schedule Notification' : alarmMode === 'alarm' ? 'Schedule Loud Alarm' : 'Schedule Alarm & Notification'}
                </button>
              </div>
          )}
        </MobileBottomSheet>

        {/* Long-Press Quick Actions Sheet (Native Finger-Drag to Close) */}
        <MobileBottomSheet
          open={Boolean(longPressTask)}
          onClose={() => setLongPressTask(null)}
          maxWidth="480px"
          header={
            longPressTask && (
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{longPressTask.clientId ? getClientName(longPressTask) : 'General Task'}</div>
                <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#0F172A' }}>{getTaskDisplayTitle(longPressTask)}</div>
              </div>
            )
          }
        >
          {longPressTask && (
            <div style={{ padding: '12px 14px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {!isMyTaskDone(longPressTask) && (
                <button
                  type="button"
                  onClick={() => {
                    const t = longPressTask;
                    setLongPressTask(null);
                    handleSubmitResponse(t);
                  }}
                  style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#ECFDF5', color: '#059669', fontSize: '14.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
                >
                  <CheckCircle size={18} /> Mark Done
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const t = longPressTask;
                  setLongPressTask(null);
                  openDetail(t);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0F172A', fontSize: '14.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Link2 size={18} /> Open &amp; Attach Drive Link
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = longPressTask;
                  setLongPressTask(null);
                  openAlarmForTask(t);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#F5F3FF', color: '#7C3AED', fontSize: '14.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <AlarmClock size={18} /> Set Personal Alarm
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = longPressTask;
                  setLongPressTask(null);
                  setAuditTask(t);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#475569', fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <History size={18} /> Assigned Info
              </button>
            </div>
          )}
        </MobileBottomSheet>

        {myDayToast && <div className="eb-toast">{myDayToast}</div>}

        {/* ── Task Assignment Info Bottom Sheet (Native Finger-Drag!) ───────── */}
        <MobileBottomSheet
          open={Boolean(auditTask)}
          onClose={() => setAuditTask(null)}
          maxWidth="480px"
          header={<div style={{ fontSize: 16, fontWeight: 800, color: 'var(--evo-text, #0F172A)' }}>Task Assignment Info</div>}
        >
          {auditTask && (
            <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))' }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--evo-text, #0F172A)', marginBottom: 12 }}>
                {getTaskDisplayTitle(auditTask)}
              </div>
              {(() => {
                const audit = getMyDayAudit(auditTask);
                return (
                  <div className="mob-form-group" style={{ marginBottom: 14 }}>
                    <div className="mob-form-row"><span className="mob-form-label">Assigned To</span><span style={{ fontWeight: 700, color: 'var(--evo-text, #0F172A)' }}>{audit.assignedTo}</span></div>
                    <div className="mob-form-row"><span className="mob-form-label">Assigned By</span><span style={{ fontWeight: 700, color: '#0066CC' }}>{audit.assignedBy}</span></div>
                    <div className="mob-form-row" style={{ borderBottom: 'none' }}><span className="mob-form-label">Assigned / Created</span><span style={{ fontWeight: 600, color: 'var(--evo-text-muted, #334155)', fontSize: 13 }}>{audit.assignedWhen}</span></div>
                  </div>
                );
              })()}
              <button type="button" className="mob-btn mob-btn--blue" onClick={() => { const t = auditTask; setAuditTask(null); openDetail(t); }}>
                Open Full Task
              </button>
            </div>
          )}
        </MobileBottomSheet>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', height: '100%' }}>
      
      {/* Top Header */}
      <div className="glass-panel" style={{ padding: '12px 20px', borderRadius: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'white', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(11,87,208,0.2)' }}>
            <Target size={20} color="white"/>
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)' }}>Focus Mode</h1>
            <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>Master-Detail task execution</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
             <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Daily Progress</span>
             <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
               <div style={{ width: '120px', height: '6px', background: 'rgba(0,0,0,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                 <div style={{ width: `${progressPercent}%`, height: '100%', background: '#10b981', transition: 'width 0.5s ease' }} />
               </div>
               <span style={{ fontSize: '12px', fontWeight: 700, color: '#10b981' }}>{progressPercent}%</span>
             </div>
          </div>
          <select value={sortBy} onChange={e => { setSortBy(e.target.value); setCurrentPage(1); setActiveTaskId(null); }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)', outline: 'none', fontWeight: 600, background: 'rgba(0,0,0,0.02)', fontSize: '13px' }}>
             <option value="priority">Sort: Priority (High to Low)</option>
             <option value="time">Sort: Newest First</option>
          </select>
          <input type="date" value={selectedDate} onChange={e => { setSelectedDate(e.target.value); setCurrentPage(1); setActiveTaskId(null); }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)', outline: 'none', fontWeight: 600, background: 'rgba(0,0,0,0.02)', fontSize: '13px' }} disabled={historyMode} />
          
          <button 
            onClick={() => { setHistoryMode(!historyMode); setCurrentPage(1); setActiveTaskId(null); }}
            style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--glass-border)', outline: 'none', fontWeight: 600, background: historyMode ? 'linear-gradient(135deg, #f59e0b, #d97706)' : 'rgba(0,0,0,0.02)', color: historyMode ? 'white' : 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
          >
            <History size={14} /> {historyMode ? 'Back to Queue' : 'Work History'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '20px', flex: 1, minHeight: 0 }}>
        
        {/* Left Sidebar: Paginated Queue */}
        <div className="glass-panel" style={{ width: '320px', display: 'flex', flexDirection: 'column', borderRadius: '16px', background: 'white', flexShrink: 0 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--glass-border)' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
              <CheckSquare size={16} /> Fast Task Queue ({wizardTasks.length})
            </h3>
            <input 
              type="text" 
              placeholder="🔍 Search tasks..." 
              value={searchQuery}
              onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)', outline: 'none', background: 'rgba(0,0,0,0.03)', fontSize: '13px', fontWeight: 600 }}
            />
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', padding: '8px' }}>
            {paginatedQueue.length === 0 ? (
              <div style={{ padding: '30px 0', textAlign: 'center', color: 'var(--text-secondary)' }}>No tasks for this date.</div>
            ) : (
              paginatedQueue.map((task, index) => {
                const isActive = task.id === activeTaskId;
                const isDone = task.status === 'Done';
                const isPendingEdit = task.status === 'pending_edit';
                const hasDetails = !!(task.description || task.notes);
                
                let priorityColor = 'var(--text-secondary)';
                if(task.priority === 'High') priorityColor = '#ef4444';
                if(task.priority === 'Medium') priorityColor = '#f59e0b';
                if(task.priority === 'Low') priorityColor = '#10b981';
                
                const seqNumber = index + 1 + (currentPage - 1) * itemsPerPage;

                return (
                  <div 
                    key={task.id} 
                    onClick={() => setActiveTaskId(task.id)}
                    style={{ 
                      padding: '6px 8px', 
                      borderRadius: '6px', 
                      background: isActive ? 'linear-gradient(135deg, #0b57d0, #1a73e8)' : isDone ? 'rgba(16,185,129,0.05)' : 'white',
                      border: `1px solid ${isActive ? 'transparent' : isDone ? 'rgba(16,185,129,0.2)' : 'var(--glass-border)'}`,
                      cursor: 'pointer',
                      transition: 'all 0.1s',
                      boxShadow: isActive ? '0 2px 4px rgba(11,87,208,0.2)' : 'none',
                      color: isActive ? 'white' : 'var(--text-primary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, opacity: isActive ? 0.9 : 0.5, minWidth: '16px' }}>#{seqNumber}</span>
                      {isDone ? (
                        <CheckCircle size={14} color={isActive ? 'white' : '#10b981'} style={{ flexShrink: 0 }} />
                      ) : isPendingEdit ? (
                        <AlertCircle size={14} color={isActive ? 'white' : '#f59e0b'} style={{ flexShrink: 0 }} />
                      ) : (
                        <div style={{ width: '12px', height: '12px', borderRadius: '50%', border: `2px solid ${isActive ? 'white' : 'var(--color-ocean-blue)'}`, flexShrink: 0 }} />
                      )}
                      <div style={{ fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: isDone ? 'line-through' : 'none', opacity: isDone && !isActive ? 0.6 : 1, display: 'flex', flexDirection: 'column' }}>
                        <div>{getTaskDisplayTitle(task)}</div>
                        {task.clientId && <div style={{ fontSize: '11px', color: '#007AFF', marginTop: '2px', fontWeight: 600 }}>{getClientName(task)}</div>}
                      </div>
                    </div>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, paddingLeft: '8px' }}>
                      {hasDetails && (
                        <Briefcase size={12} color={isActive ? 'rgba(255,255,255,0.8)' : 'var(--text-secondary)'} title="Has Instructions" />
                      )}
                      {task.priority && (
                         <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', background: isActive ? 'rgba(255,255,255,0.2)' : `${priorityColor}15`, color: isActive ? 'white' : priorityColor }}>
                           {task.priority.charAt(0)}
                         </span>
                      )}
                      {!isDone && !isPendingEdit && (
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleSubmitResponse(task); }}
                          title="Quick Complete"
                          style={{ background: isActive ? 'white' : '#10b981', color: isActive ? 'var(--color-ocean-blue)' : 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          <CheckCircle size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
          
          {wizardTasks.length > itemsPerPage && (
            <div style={{ padding: '16px', borderTop: '1px solid var(--glass-border)' }}>
              <Pagination
                currentPage={currentPage}
                totalItems={wizardTasks.length}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={(val) => { setItemsPerPage(val); setCurrentPage(1); }}
              />
            </div>
          )}
        </div>

        {/* Right Area: Active Task Details */}
        <div className="glass-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRadius: '16px', background: 'white', overflow: 'hidden' }}>
          {!activeTask ? (
             <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
               <Target size={48} style={{ opacity: 0.2, marginBottom: '12px' }} />
               <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>No Task Selected</h2>
               <p style={{ margin: '6px 0 0 0', fontSize: '13px' }}>Select a task from the queue to begin.</p>
             </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              
              {/* Task Header info */}
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', background: 'rgba(0,0,0,0.01)', flexShrink: 0 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <span style={{ padding: '4px 8px', background: activeTask.status === 'Done' ? 'rgba(16,185,129,0.1)' : activeTask.status === 'pending_edit' ? 'rgba(245,158,11,0.1)' : 'rgba(11,87,208,0.1)', color: activeTask.status === 'Done' ? '#10b981' : activeTask.status === 'pending_edit' ? '#f59e0b' : 'var(--color-ocean-blue)', borderRadius: '6px', fontSize: '11px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                      {activeTask.status === 'Done' ? <CheckCircle size={12}/> : activeTask.status === 'pending_edit' ? <AlertCircle size={12}/> : <Clock size={12}/>}
                      {activeTask.status === 'Done' ? 'Completed' : activeTask.status === 'pending_edit' ? 'Edit Pending' : 'Pending Action'}
                    </span>
                    <span style={{ fontSize: '11px', color: activeTask.priority === 'High' ? '#ef4444' : activeTask.priority === 'Medium' ? '#f59e0b' : 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700, background: activeTask.priority === 'High' ? 'rgba(239,68,68,0.1)' : activeTask.priority === 'Medium' ? 'rgba(245,158,11,0.1)' : 'rgba(0,0,0,0.05)', padding: '4px 8px', borderRadius: '6px' }}>
                      <AlertCircle size={12}/> Priority: {activeTask.priority || 'Medium'}
                    </span>
                  </div>
                  <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.3px' }}>
                    {getTaskDisplayTitle(activeTask)}
                  </h2>
                  {activeTask.clientId && (
                    <div style={{ color: '#007AFF', fontSize: '13px', fontWeight: 600, marginTop: '4px' }}>
                      Client: {getClientName(activeTask)}
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', background: 'white', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)' }}>
                  Task {activeTaskGlobalIndex + 1} of {wizardTasks.length}
                </div>
              </div>

              {/* Scrollable Content Area */}
              <div style={{ flex: 1, padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                
                <div style={{ background: 'white', padding: '16px', borderRadius: '12px', border: '1px solid var(--glass-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                  <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Briefcase size={16}/> Instructions & Details
                  </h4>
                  <div style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                    <Linkify text={activeTask.description || activeTask.notes || 'No detailed instructions provided for this task.'} />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                  <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <MessageCircle size={16} /> Your Response / Work Submission
                  </h4>
                  <textarea 
                    value={responseNotes}
                    onChange={e => setResponseNotes(e.target.value)}
                    placeholder="Type your notes, paste links, or provide a completion summary here..."
                    style={{ flex: 1, minHeight: '120px', padding: '12px', borderRadius: '12px', border: '1px solid var(--glass-border)', outline: 'none', fontSize: '14px', resize: 'vertical', background: 'white', fontFamily: 'inherit', boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.02)' }}
                    disabled={activeTask.status === 'Done'}
                  />
                </div>

              </div>

              {/* Fixed Footer Controls */}
              <div style={{ padding: '12px 20px', background: 'white', borderTop: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                
                <button 
                  onClick={handlePrevious} 
                  disabled={activeTaskGlobalIndex === 0}
                  style={{ padding: '8px 16px', background: 'white', border: '1px solid var(--glass-border)', borderRadius: '10px', cursor: activeTaskGlobalIndex === 0 ? 'not-allowed' : 'pointer', fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', opacity: activeTaskGlobalIndex === 0 ? 0.5 : 1, transition: 'all 0.2s', color: 'var(--text-primary)' }}
                >
                  <ArrowLeft size={14}/> Previous
                </button>

                <div style={{ display: 'flex', gap: '12px' }}>
                  {activeTask.status !== 'Done' && (
                    <button 
                      onClick={handleSkip}
                      style={{ padding: '8px 16px', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--glass-border)', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', transition: 'all 0.2s' }}
                      onMouseOver={e => { e.currentTarget.style.background = 'rgba(0,0,0,0.05)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
                      onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
                    >
                      Skip
                    </button>
                  )}

                  {activeTask.status === 'Done' && (
                    <button 
                      onClick={handleUndo}
                      style={{ padding: '8px 16px', background: 'transparent', color: '#f59e0b', border: '1px solid #f59e0b', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <History size={16}/> Undo Completion
                    </button>
                  )}

                  {activeTask.status !== 'Done' && activeTask.status !== 'pending_edit' ? (
                    <button 
                      onClick={() => handleSubmitResponse()}
                      style={{ padding: '8px 24px', background: '#10b981', color: 'white', border: 'none', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 4px 12px rgba(16,185,129,0.3)', transition: 'transform 0.2s' }}
                      onMouseOver={e => e.currentTarget.style.transform = 'translateY(-2px)'}
                      onMouseOut={e => e.currentTarget.style.transform = 'none'}
                    >
                      <CheckCircle size={16}/> Submit & Mark Done
                    </button>
                  ) : (
                    <button 
                      onClick={handleSkip}
                      style={{ padding: '8px 24px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', color: 'white', border: 'none', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 4px 12px rgba(11,87,208,0.3)' }}
                    >
                      Next Task <ArrowRight size={16}/>
                    </button>
                  )}
                </div>

              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MyDay;
