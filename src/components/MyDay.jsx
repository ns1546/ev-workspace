import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, onSnapshot, doc, updateDoc, addDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useActivity } from '../contexts/ActivityContext';
import { AlertCircle, CheckCircle, Target, ArrowRight, ArrowLeft, Briefcase, Clock, CheckSquare, MessageCircle, History, ChevronRight, X, Search, AlarmClock, ExternalLink, Link2 } from 'lucide-react';
import { normalizeWorkUrl, openWorkLink } from '../delivery/templates';
import Pagination from './Pagination';
import Linkify from './Linkify';
import MobileExpandableText from './MobileExpandableText';
import AutoGrowTextarea from './AutoGrowTextarea';
import MyDayStagesSection from '../delivery/MyDayStagesSection';
import { useIsMobile } from '../hooks/useIsMobile';
import '../index.css';
import { useConfirm } from '../contexts/ConfirmContext';

const MyDay = () => {
  const { confirm } = useConfirm();
  const { currentUser } = useAuth();
  const { logActivity } = useActivity();
  const isMobile = useIsMobile();
  const [tasks, setTasks] = useState([]);
  const [clients, setClients] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchQuery, setSearchQuery] = useState('');
  const [historyMode, setHistoryMode] = useState(false);
  const [sortBy, setSortBy] = useState('priority');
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
  const [alarmDate, setAlarmDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [alarmTime, setAlarmTime] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [alarmSaving, setAlarmSaving] = useState(false);
  const [myDayToast, setMyDayToast] = useState('');
  const [auditTask, setAuditTask] = useState(null);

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

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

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
    setAlarmDate(d.toISOString().split('T')[0]);
    setAlarmTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setAlarmModalTask(task);
  };

  const handleSavePersonalAlarm = async () => {
    if (!alarmModalTask || !alarmDate || !alarmTime) return;
    const triggerMs = new Date(`${alarmDate}T${alarmTime}:00`).getTime();
    if (isNaN(triggerMs)) {
      showMyDayToast('Pick a valid date & time');
      return;
    }
    setAlarmSaving(true);
    try {
      const title = getTaskDisplayTitle(alarmModalTask);
      await updateDoc(doc(db, 'tasks', alarmModalTask.id), {
        personalAlarmAt: triggerMs,
        personalAlarmBy: currentUser?.uid || null,
      });
      if (mobileDetailTask?.id === alarmModalTask.id) {
        setMobileDetailTask({ ...mobileDetailTask, personalAlarmAt: triggerMs });
      }
      await addDoc(collection(db, 'alarms'), {
        title: `Task Alarm: ${title}`,
        body: `Personal reminder for "${title}"`,
        triggerAt: triggerMs,
        createdBy: currentUser?.uid || 'user',
        memberIds: currentUser?.uid ? [currentUser.uid] : [],
        taskId: alarmModalTask.id,
        type: 'personal_task_alarm',
        active: true,
        createdAt: serverTimestamp(),
      });
      if (window.EvoriseNative?.scheduleExactAlert) {
        window.EvoriseNative.scheduleExactAlert(JSON.stringify({
          id: `myday_alarm_${alarmModalTask.id}`,
          title: `Task Alarm: ${title}`,
          body: `Scheduled reminder for "${title}"`,
          triggerAtMillis: triggerMs,
          type: 'warning',
          module: 'myday',
          linkedTaskId: alarmModalTask.id,
          speakAloud: true,
          fullScreen: true,
          persistentEscalation: false,
        }));
      }
      const nice = new Date(triggerMs).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      showMyDayToast(`Alarm set for ${nice}`);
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

  const myTasks = tasks.filter(t => t.assigneeId === currentUser?.uid);

  const previousPendingTasks = useMemo(() => {
    return myTasks.filter(t => {
       if (t.status === 'Done') return false;
       let tDate = '';
       if (t.createdAt) { 
         try { 
           const d = typeof t.createdAt === 'number' ? new Date(t.createdAt) : (t.createdAt.toDate ? t.createdAt.toDate() : new Date(t.createdAt));
           if (!isNaN(d.getTime())) tDate = d.toISOString().split('T')[0];
         } catch(e) {} 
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
           if (!isNaN(d.getTime())) tDate = d.toISOString().split('T')[0];
         } catch(e) {} 
       }
       return tDate === selectedDate;
    });
  }, [myTasks, selectedDate]);

  const wizardTasks = useMemo(() => {
    let combined = [];
    if (historyMode) {
      combined = myTasks.filter(t => t.status === 'Done' || t.status === 'pending_edit');
    } else {
      combined = [...previousPendingTasks, ...todaysTasks].filter(t => t.status !== 'Done' && t.status !== 'pending_edit');
    }
    if (searchQuery) {
      combined = combined.filter(t => getTaskDisplayTitle(t).toLowerCase().includes(searchQuery.toLowerCase()));
    }
    const getMs = (val) => {
      if (!val) return 0;
      return typeof val === 'number' ? val : (val.toDate ? val.toDate().getTime() : new Date(val).getTime());
    };
    
    combined.sort((a, b) => {
      const msA = getMs(a.createdAt);
      const msB = getMs(b.createdAt);
      if (sortBy === 'priority') {
        const pMap = { 'High': 3, 'Medium': 2, 'Low': 1, '': 0, undefined: 0 };
        if (pMap[a.priority] !== pMap[b.priority]) return pMap[b.priority] - pMap[a.priority];
        return msB - msA;
      } else if (sortBy === 'oldest') {
        return msA - msB;
      }
      return msB - msA; // newest fallback
    });
    return combined;
  }, [previousPendingTasks, todaysTasks, sortBy, searchQuery, historyMode]);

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
    if (activeTask?.submissionNotes) setResponseNotes(activeTask.submissionNotes);
    else setResponseNotes('');
    setResponseWorkLink(activeTask?.workLink || '');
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
    await updateDoc(doc(db, 'tasks', targetTask.id), {
      status: 'Done', completedAt: Date.now(),
      submissionNotes: (targetTask.id === activeTask?.id || targetTask.id === mobileDetailTask?.id)
        ? responseNotes
        : (targetTask.submissionNotes || ''),
      workLink: (targetTask.id === activeTask?.id || targetTask.id === mobileDetailTask?.id)
        ? normalizeWorkUrl(responseWorkLink)
        : (targetTask.workLink || ''),
    });
    logActivity({ action: 'COMPLETE_DASHBOARD_TASK', module: 'myday', detail: `Completed: ${getTaskDisplayTitle(targetTask)}` });
    if (targetTask.id === activeTask?.id) handleSkip();
    if (isMobile) { setMobileDetailOpen(false); setMobileDetailTask(null); }
  };

  const handleUndo = async (overrideTask = null) => {
    const isEvent = overrideTask && overrideTask.nativeEvent;
    const targetTask = (!overrideTask || isEvent) ? activeTask : overrideTask;
    if (!targetTask) return;
    if (await confirm('Undo this task?')) {
      await updateDoc(doc(db, 'tasks', targetTask.id), { status: 'pending', completedAt: null, editRequested: false });
      logActivity({ action: 'UNDO_TASK', module: 'myday', detail: `Undid: ${getTaskDisplayTitle(targetTask)}` });
      if (isMobile) { setMobileDetailOpen(false); setMobileDetailTask(null); }
    }
  };

  const completedToday = todaysTasks.filter(t => t.status === 'Done').length;
  const totalToday = todaysTasks.length;
  const progressPercent = totalToday === 0 ? 100 : Math.round((completedToday / totalToday) * 100);

  // ── MOBILE RENDER ───────────────────────────────────────────
  if (isMobile) {
    const pColor = p => p==='High'?'#FF3B30':p==='Medium'?'#FF9500':p==='Low'?'#34C759':'#8E8E93';
    const pPill  = p => p==='High'?'mob-pill--red':p==='Medium'?'mob-pill--orange':'mob-pill--green';

    const openDetail = (task) => {
      setMobileDetailTask(task);
      setResponseNotes(task.submissionNotes || '');
      setResponseWorkLink(task.workLink || '');
      setMobileDetailOpen(true);
    };

    const quickMarkDone = async (e, task) => {
      e.stopPropagation();
      try {
        await updateDoc(doc(db, 'tasks', task.id), {
          status: 'Done',
          completedAt: Date.now()
        });
        logActivity?.({ action: 'COMPLETE_TASK', module: 'myday', detail: `Quick completed: ${getTaskDisplayTitle(task)}` });
      } catch (err) {
        console.error('Quick complete failed', err);
      }
    };

    // Group tasks by priority using the paginated queue
    const highTasks = paginatedQueue.filter(t => t.priority === 'High'   && t.status !== 'Done');
    const medTasks  = paginatedQueue.filter(t => t.priority === 'Medium' && t.status !== 'Done');
    const lowTasks  = paginatedQueue.filter(t => (!t.priority || t.priority === 'Low') && t.status !== 'Done');
    const doneTasks = paginatedQueue.filter(t => t.status === 'Done');
    const histTasks = paginatedQueue;

    const formatDate = (val) => {
      if (!val) return '';
      try {
        const d = typeof val === 'number' ? new Date(val) : (val.toDate ? val.toDate() : new Date(val));
        if (isNaN(d.getTime())) return '';
        return d.toLocaleDateString();
      } catch(e) { return ''; }
    };

    return (
      <div className="mob-page" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>

        {/* ── Progress bar strip ───────────────────────── */}
        {!historyMode && (
          <div style={{ padding: '0 16px 12px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <span style={{ fontSize:13, color:'#8E8E93', fontWeight:600 }}>
                {completedToday} of {totalToday} done today
              </span>
              <span style={{ fontSize:15, fontWeight:800, color:'#34C759' }}>{progressPercent}%</span>
            </div>
            <div className="mob-progress">
              <div className="mob-progress__fill" style={{ width:`${progressPercent}%`, background:'#34C759' }}/>
            </div>
          </div>
        )}

        {/* ── Unified Search + Date + Sort + History Bar ── */}
        <div className="evo-mob-search-row" style={{ paddingBottom: 6 }}>
          <div className="evo-mob-search-box">
            <Search size={16} color="#94A3B8" />
            <input type="text" placeholder="Search tasks..."
              value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <button
            type="button"
            onClick={() => { setHistoryMode(!historyMode); setCurrentPage(1); setActiveTaskId(null); }}
            style={{
              padding: '0 13px', minHeight: 42, borderRadius: 13, border: 'none', fontWeight: 700, fontSize: 13,
              background: historyMode ? '#FF6820' : '#FFFFFF', color: historyMode ? '#FFFFFF' : '#0F172A',
              boxShadow: '0 1px 3px rgba(15,23,42,0.06)', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0
            }}
          >
            {historyMode ? '← Queue' : 'History'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '0 16px 10px', alignItems: 'center' }}>
          <input
            type="date"
            value={selectedDate}
            onChange={e => { setSelectedDate(e.target.value); setCurrentPage(1); }}
            style={{
              flex: 1, minHeight: 36, padding: '6px 10px', borderRadius: 10,
              border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF',
              fontSize: 13, fontWeight: 600, color: '#0F172A'
            }}
          />
          <select
            value={sortBy}
            onChange={e => { setSortBy(e.target.value); setCurrentPage(1); setActiveTaskId(null); }}
            style={{
              flex: 1, minHeight: 36, padding: '6px 10px', borderRadius: 10,
              border: '1px solid rgba(15,23,42,0.08)', outline: 'none',
              fontWeight: 600, background: '#FFFFFF', fontSize: 13, color: '#0F172A'
            }}
          >
            <option value="priority">Priority First</option>
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </div>

        {/* ── Grouped Multi-Stage Production Tasks ─────── */}
        {!historyMode && (
          <MyDayStagesSection users={users} onToast={showMyDayToast} />
        )}

        {/* ── Task List ────────────────────────────────── */}
        <div style={{ paddingBottom:100 }}>

          {wizardTasks.length === 0 ? (
            <div className="mob-empty">
              <div className="mob-empty__icon">
                <Target size={36} color={historyMode ? '#8E8E93' : '#34C759'} />
              </div>
              <p className="mob-empty__title">{historyMode ? 'No history' : 'All done! 🎉'}</p>
              <p className="mob-empty__sub">
                {historyMode ? 'No completed tasks yet.' : 'You have no pending tasks for today.'}
              </p>
            </div>
          ) : historyMode ? (
            /* History view — flat list */
            <>
              <p className="mob-sec-hdr" style={{ paddingTop:12 }}>Work History ({histTasks.length})</p>
              <div className="mob-group">
                {histTasks.map(task => (
                  <div key={task.id} className="mob-task-row" onClick={() => openDetail(task)}>
                    <div className="mob-task-row__check done"><CheckCircle size={14} color="white" /></div>
                    <div className="mob-task-row__body">
                      <div className="mob-task-row__name done">{getTaskDisplayTitle(task)}</div>
                      <div className="mob-task-row__meta" style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                        {task.clientId && <span style={{ color:'#007AFF', marginTop: '2px', fontSize: '11px', fontWeight: 600 }}>{getClientName(task)}</span>}
                        {task.createdAt && <span style={{ color:'#8E8E93', fontSize: '11px', fontWeight: 600 }}>{formatDate(task.createdAt)}</span>}
                      </div>
                      {task.submissionNotes && <div className="mob-task-row__meta">Note: {task.submissionNotes.slice(0,40)}</div>}
                    </div>
                    <div className="mob-task-row__trailing"><span style={{ color:'#C7C7CC', fontSize:20 }}>›</span></div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            /* Queue — grouped by priority */
            <>
              {highTasks.length > 0 && (
                <>
                  <div className="evo-mob-section-title" style={{ paddingTop: 10 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#FF3B30' }} />
                      High Priority ({highTasks.length})
                    </span>
                  </div>
                  <div className="mob-group">
                    {highTasks.map(task => {
                      const dl = getTaskDeadlineInfo(task);
                      return (
                        <div key={task.id} className="mob-task-row" onClick={() => openDetail(task)}>
                          <button type="button" aria-label="Quick complete" className="mob-task-row__check" onClick={(e) => quickMarkDone(e, task)} style={{ background: '#FFF', padding: 0, cursor: 'pointer' }} />
                          <div className="mob-task-row__body">
                            <div className="mob-task-row__name">{getTaskDisplayTitle(task)}</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: dl.color, background: dl.bg, padding: '2px 7px', borderRadius: 6, display: 'inline-flex', alignItems: 'center', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                                <Clock size={11} /> {dl.countdown}
                              </span>
                              {!dl.hasDeadline && (
                                <button type="button" onClick={(e) => { e.stopPropagation(); openAlarmForTask(task); }} style={{ border: 'none', background: 'rgba(124,58,237,0.1)', color: '#6D28D9', padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                                  <AlarmClock size={11} /> Set Alarm
                                </button>
                              )}
                              <button type="button" onClick={(e) => { e.stopPropagation(); setAuditTask(task); }} style={{ border: 'none', background: '#F1F5F9', color: '#475569', padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                                Info
                              </button>
                              {dl.hasDeadline && <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{dl.label}</span>}
                              {task.clientId && <span style={{ color: '#0066CC', fontSize: 11, fontWeight: 700 }}>· {getClientName(task)}</span>}
                            </div>
                            {task.status === 'pending_edit' && <div className="mob-task-row__meta" style={{ color:'#FF9500' }}>Edit Requested</div>}
                          </div>
                          <div className="mob-task-row__trailing">
                            <span className="mob-pill mob-pill--red">High</span>
                            <span style={{ color:'#C7C7CC', fontSize:20, marginLeft:4 }}>›</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {medTasks.length > 0 && (
                <>
                  <div className="evo-mob-section-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#FF9500' }} />
                      Medium Priority ({medTasks.length})
                    </span>
                  </div>
                  <div className="mob-group">
                    {medTasks.map(task => {
                      const dl = getTaskDeadlineInfo(task);
                      return (
                        <div key={task.id} className="mob-task-row" onClick={() => openDetail(task)}>
                          <button type="button" aria-label="Quick complete" className="mob-task-row__check" onClick={(e) => quickMarkDone(e, task)} style={{ background: '#FFF', padding: 0, cursor: 'pointer' }} />
                          <div className="mob-task-row__body">
                            <div className="mob-task-row__name">{getTaskDisplayTitle(task)}</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: dl.color, background: dl.bg, padding: '2px 7px', borderRadius: 6, display: 'inline-flex', alignItems: 'center', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                                <Clock size={11} /> {dl.countdown}
                              </span>
                              {!dl.hasDeadline && (
                                <button type="button" onClick={(e) => { e.stopPropagation(); openAlarmForTask(task); }} style={{ border: 'none', background: 'rgba(124,58,237,0.1)', color: '#6D28D9', padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                                  <AlarmClock size={11} /> Set Alarm
                                </button>
                              )}
                              <button type="button" onClick={(e) => { e.stopPropagation(); setAuditTask(task); }} style={{ border: 'none', background: '#F1F5F9', color: '#475569', padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                                Info
                              </button>
                              {dl.hasDeadline && <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{dl.label}</span>}
                              {task.clientId && <span style={{ color: '#0066CC', fontSize: 11, fontWeight: 700 }}>· {getClientName(task)}</span>}
                            </div>
                            {task.status === 'pending_edit' && <div className="mob-task-row__meta" style={{ color:'#FF9500' }}>Edit Requested</div>}
                          </div>
                          <div className="mob-task-row__trailing">
                            <span className="mob-pill mob-pill--orange">Med</span>
                            <span style={{ color:'#C7C7CC', fontSize:20, marginLeft:4 }}>›</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {lowTasks.length > 0 && (
                <>
                  <div className="evo-mob-section-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#34C759' }} />
                      Other Tasks ({lowTasks.length})
                    </span>
                  </div>
                  <div className="mob-group">
                    {lowTasks.map(task => {
                      const dl = getTaskDeadlineInfo(task);
                      return (
                        <div key={task.id} className="mob-task-row" onClick={() => openDetail(task)}>
                          <button type="button" aria-label="Quick complete" className="mob-task-row__check" onClick={(e) => quickMarkDone(e, task)} style={{ background: '#FFF', padding: 0, cursor: 'pointer' }} />
                          <div className="mob-task-row__body">
                            <div className="mob-task-row__name">{getTaskDisplayTitle(task)}</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: dl.color, background: dl.bg, padding: '2px 7px', borderRadius: 6, display: 'inline-flex', alignItems: 'center', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                                <Clock size={11} /> {dl.countdown}
                              </span>
                              {!dl.hasDeadline && (
                                <button type="button" onClick={(e) => { e.stopPropagation(); openAlarmForTask(task); }} style={{ border: 'none', background: 'rgba(124,58,237,0.1)', color: '#6D28D9', padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                                  <AlarmClock size={11} /> Set Alarm
                                </button>
                              )}
                              <button type="button" onClick={(e) => { e.stopPropagation(); setAuditTask(task); }} style={{ border: 'none', background: '#F1F5F9', color: '#475569', padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                                Info
                              </button>
                              {dl.hasDeadline && <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{dl.label}</span>}
                              {task.clientId && <span style={{ color: '#0066CC', fontSize: 11, fontWeight: 700 }}>· {getClientName(task)}</span>}
                            </div>
                          </div>
                          <div className="mob-task-row__trailing">
                            <span style={{ color:'#C7C7CC', fontSize:20 }}>›</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {doneTasks.length > 0 && (
                <>
                  <p className="mob-sec-hdr">✅ Done Today ({doneTasks.length})</p>
                  <div className="mob-group">
                    {doneTasks.map(task => (
                      <div key={task.id} className="mob-task-row" onClick={() => openDetail(task)}>
                        <div className="mob-task-row__check done"><CheckCircle size={14} color="white" /></div>
                        <div className="mob-task-row__body">
                          <div className="mob-task-row__name done">{getTaskDisplayTitle(task)}</div>
                          <div className="mob-task-row__meta" style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                            {task.clientId && <span style={{ color:'#007AFF', marginTop: '2px', fontSize: '11px', fontWeight: 600 }}>{getClientName(task)}</span>}
                            {task.createdAt && <span style={{ color:'#8E8E93', fontSize: '11px', fontWeight: 600 }}>{formatDate(task.createdAt)}</span>}
                          </div>
                        </div>
                        <div className="mob-task-row__trailing">
                          <span className="mob-pill mob-pill--green">Done</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {highTasks.length === 0 && medTasks.length === 0 && lowTasks.length === 0 && doneTasks.length === 0 && (
                <div className="mob-empty">
                  <div className="mob-empty__icon"><Target size={36} color="#34C759" /></div>
                  <p className="mob-empty__title">All Done! 🎉</p>
                  <p className="mob-empty__sub">No pending tasks found.</p>
                </div>
              )}
            </>
          )}

          {/* Mobile Pagination */}
          {wizardTasks.length > 0 && (
            <div style={{ padding: '16px', borderTop: '1px solid rgba(0,0,0,0.05)' }}>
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

        {/* ── Task Detail Bottom Sheet ─────────────────── */}
        {mobileDetailOpen && mobileDetailTask && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setMobileDetailOpen(false)} />
            <div className="mob-sheet">
              {/* Sheet Nav */}
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => setMobileDetailOpen(false)}>Cancel</button>
                <span className="mob-sheet__title">Task Detail</span>
                <div style={{ minWidth:60 }} />
              </div>

              {/* Sheet Body */}
              <div className="mob-sheet__body">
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
                {mobileDetailTask.status !== 'Done' && (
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
                {mobileDetailTask.workLink && (
                  <div style={{ padding: '12px 16px 0' }}>
                    <button
                      type="button"
                      onClick={() => openWorkLink(mobileDetailTask.workLink)}
                      style={{ width: '100%', padding: '12px 14px', borderRadius: 12, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Link2 size={15} /> Open Submitted Drive / Work Link</span>
                      <ExternalLink size={15} />
                    </button>
                  </div>
                )}

                {/* Submitted notes (read-only) */}
                {mobileDetailTask.submissionNotes && mobileDetailTask.status === 'Done' && (
                  <>
                    <p className="mob-sec-hdr">Submitted Notes</p>
                    <div className="mob-group" style={{ marginBottom:0 }}>
                      <div style={{ padding:'14px 16px' }}>
                        <MobileExpandableText
                          text={mobileDetailTask.submissionNotes}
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
              </div>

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
                {mobileDetailTask.status !== 'Done' && mobileDetailTask.status !== 'pending_edit' ? (
                  <button className="mob-btn mob-btn--green"
                    onClick={() => handleSubmitResponse(mobileDetailTask)}>
                    <CheckCircle size={20} /> Mark as Done
                  </button>
                ) : mobileDetailTask.status === 'Done' ? (
                  <button className="mob-btn mob-btn--ghost"
                    onClick={() => handleUndo(mobileDetailTask)}>
                    ↩ Undo Completion
                  </button>
                ) : (
                  <button className="mob-btn mob-btn--ghost" disabled>
                    Edit Requested — Awaiting Admin
                  </button>
                )}
              </div>
            </div>
          </>,
          document.body
        )}

        {/* ── Inline Personal Task Alarm Bottom Sheet ────────────── */}
        {alarmModalTask && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setAlarmModalTask(null)} style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 1001 }} />
            <div className="mob-sheet" style={{ position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 1002 }}>
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => setAlarmModalTask(null)}>Cancel</button>
                <span className="mob-sheet__title">Set Personal Alarm</span>
                <button className="mob-sheet__confirm" disabled={alarmSaving} onClick={handleSavePersonalAlarm}>
                  {alarmSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
              <div className="mob-sheet__body" style={{ padding: '14px 16px 24px' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', marginBottom: 12 }}>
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
                        setAlarmDate(t.toISOString().split('T')[0]);
                        setAlarmTime(`${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`);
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
                      setAlarmDate(t.toISOString().split('T')[0]);
                      setAlarmTime('09:00');
                    }}
                    style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid rgba(124,58,237,0.22)', background: 'rgba(124,58,237,0.08)', color: '#6D28D9', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Tomorrow 9 AM
                  </button>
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
                  <AlarmClock size={18} /> {alarmSaving ? 'Scheduling…' : 'Set Alarm & Alert Me'}
                </button>
              </div>
            </div>
          </>,
          document.body
        )}

        {myDayToast && <div className="eb-toast">{myDayToast}</div>}

        {/* ── Task Assignment Info Bottom Sheet ───────────── */}
        {auditTask && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setAuditTask(null)} style={{ position: 'fixed', inset: 0, zIndex: 1003 }} />
            <div className="mob-sheet" style={{ position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 1004 }}>
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => setAuditTask(null)}>Close</button>
                <span className="mob-sheet__title">Task Assignment Info</span>
                <div style={{ minWidth: 50 }} />
              </div>
              <div className="mob-sheet__body" style={{ padding: '14px 16px 24px' }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A', marginBottom: 12 }}>
                  {getTaskDisplayTitle(auditTask)}
                </div>
                {(() => {
                  const audit = getMyDayAudit(auditTask);
                  return (
                    <div className="mob-form-group" style={{ marginBottom: 14 }}>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned To</span><span style={{ fontWeight: 700, color: '#0F172A' }}>{audit.assignedTo}</span></div>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned By</span><span style={{ fontWeight: 700, color: '#0066CC' }}>{audit.assignedBy}</span></div>
                      <div className="mob-form-row" style={{ borderBottom: 'none' }}><span className="mob-form-label">Assigned / Created</span><span style={{ fontWeight: 600, color: '#334155', fontSize: 13 }}>{audit.assignedWhen}</span></div>
                    </div>
                  );
                })()}
                <button type="button" className="mob-btn mob-btn--blue" onClick={() => { const t = auditTask; setAuditTask(null); openDetail(t); }}>
                  Open Full Task
                </button>
              </div>
            </div>
          </>,
          document.body
        )}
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
