import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, onSnapshot, doc, updateDoc, deleteDoc, writeBatch, addDoc, query, where } from 'firebase/firestore';
import { CheckSquare, Clock, AlertCircle, CheckCircle, Users as UsersIcon, Filter, Search, Edit, ListTodo, Plus, X, Calendar, LayoutGrid, List, Briefcase, ArrowUp, ArrowDown, Send, Bell, Link2, Trash2, ChevronRight, ChevronLeft, Menu, Sparkles, Layers, Lightbulb, Flag, ExternalLink, RotateCcw } from 'lucide-react';
import DeliveryHub from './DeliveryHub';
import AutoGrowTextarea from './AutoGrowTextarea';
import { canEditPage } from '../utils/permissions';
import { normalizeWorkUrl, openWorkLink } from '../delivery/templates';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { useIsMobile } from '../hooks/useIsMobile';
import Pagination from './Pagination';
import SideDrawer from './SideDrawer';
import '../index.css';
import { useConfirm } from '../contexts/ConfirmContext';

const EvoBoard = () => {
  const { confirm } = useConfirm();
  const { currentUser, userData } = useAuth();
  const isAdmin = userData?.role === 'Admin' || userData?.role === 'Partner' || userData?.role === 'Administrator';
  const roleLower = (userData?.role || '').toLowerCase();
  const canSeeAllTasks = isAdmin || roleLower === 'manager' || roleLower === 'lead' || canEditPage(userData, 'evoboard');
  const isMobile = useIsMobile();
  const { sendNotification, notifications = [], markAsRead, markModuleAsRead } = useNotifications();
  const evoUnreadAlerts = useMemo(
    () => notifications.filter(n => !n.deletedBy?.includes(currentUser?.uid) && !n.readBy?.includes(currentUser?.uid) && n.module === 'evoboard'),
    [notifications, currentUser?.uid]
  );
  const { logActivity } = useActivity();
  const [tasks, setTasks] = useState([]);
  const [allServices, setAllServices] = useState([]);
  const [users, setUsers] = useState([]);
  const [clients, setClients] = useState([]);
  
  const [activeEngineTab, setActiveEngineTab] = useState('Tasks'); // Tasks, Clients Pace, Pipeline, Roadmaps, Idea Vault, Team Status, Client Services
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const [showBoardHealth, setShowBoardHealth] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [activeStatusTab, setActiveStatusTab] = useState(() => (typeof window !== 'undefined' && window.innerWidth <= 900 ? 'Assigned' : 'Unassigned')); // Total, Unassigned, Assigned, Monthly, Done, Missed

  const EVO_SECTIONS = useMemo(() => [
    { key: 'Tasks', label: 'Tasks', icon: ListTodo, color: '#0066CC' },
    { key: 'Clients Pace', label: 'Client Progress', icon: Layers, color: '#7C3AED' },
    { key: 'Roadmaps', label: 'Roadmaps', icon: Flag, color: '#0EA5E9' },
    { key: 'Idea Vault', label: 'Ideas', icon: Lightbulb, color: '#F59E0B' },
    ...(canSeeAllTasks ? [{ key: 'Team Status', label: 'Team', icon: UsersIcon, color: '#10B981' }] : []),
  ], [canSeeAllTasks]);

  const renderSectionSwitcher = (rightControls = null) => {
    return (
      <div style={{ padding: isMobile ? '6px 12px 4px' : '0 0 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', flex: 1, minWidth: 0 }}>
          {EVO_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeEngineTab === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => {
                  setActiveEngineTab(sec.key);
                  setCurrentPage(1);
                }}
                style={{
                  flexShrink: 0,
                  height: '34px',
                  padding: '0 11px',
                  borderRadius: '10px',
                  border: active ? `1.5px solid ${sec.color}` : '1px solid rgba(15,23,42,0.08)',
                  background: active ? sec.color : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#334155',
                  fontSize: '12px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon size={13} />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </div>

        {rightControls && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
            {rightControls}
          </div>
        )}
      </div>
    );
  };
  
  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterUser, setFilterUser] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);
  
  useEffect(() => {
    setCurrentPage(1);
  }, [activeEngineTab, activeStatusTab]);
  
  // Sorting
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', direction: 'desc' });

  // Multi-Select
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [lastSelectedIndex, setLastSelectedIndex] = useState(null);
  
  // Inline Editing
  const [editingField, setEditingField] = useState({ id: null, field: null, value: '' });

  // Modal States
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [activeTask, setActiveTask] = useState(null);
  const [taskChecklistForm, setTaskChecklistForm] = useState('');
  
  const [isCreateTaskModalOpen, setIsCreateTaskModalOpen] = useState(false);
  const [newTaskForm, setNewTaskForm] = useState({ taskName: '', assigneeId: '', priority: '', dueDate: '', clientId: '' });

  // Bulk Assign State
  const [bulkAssignUser, setBulkAssignUser] = useState('');
  const [bulkAssignPriority, setBulkAssignPriority] = useState('');
  const [bulkAssignDueDate, setBulkAssignDueDate] = useState('');
  const [bulkAssignStatus, setBulkAssignStatus] = useState('');
  
  const [loading, setLoading] = useState(false);

  // Mobile-specific state (must be at top level — React Rules of Hooks)
  const [mobileDetail, setMobileDetail] = useState(null);
  const [mobileNotes, setMobileNotes] = useState('');
  const [mobileLink, setMobileLink] = useState('');
  const [mobileCreateOpen, setMobileCreateOpen] = useState(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [mobileToast, setMobileToast] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [auditTask, setAuditTask] = useState(null);
  const [monthlyActiveCount, setMonthlyActiveCount] = useState(0);
  const [redoReason, setRedoReason] = useState('');

  const isDoneTask = (t) => t?.status === 'Done' || t?.status === 'Completed' || t?.status === 'Late Submit';
  const getTaskLink = (t) => t?.workLink || t?.assigneeLink || '';
  const getTaskSubmittedNotes = (t) => t?.submissionNotes || t?.assigneeNotes || '';

  useEffect(() => {
    if (!currentUser?.uid) return;
    const now = new Date();
    const curCycle = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const unsubDeliv = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', curCycle)),
      (snap) => {
        let count = 0;
        snap.forEach((d) => {
          const item = d.data();
          if (item.status === 'published' || item.status === 'skipped') return;
          if (!canSeeAllTasks) {
            const owns = (item.stages || []).some((s) => s.ownerId === currentUser.uid && s.status !== 'done' && s.status !== 'skipped');
            if (!owns) return;
          }
          count++;
        });
        setMonthlyActiveCount(count);
      },
      () => {}
    );
    return () => unsubDeliv();
  }, [currentUser?.uid, canSeeAllTasks]);

  const formatAuditTime = (val) => {
    if (!val) return 'Not recorded';
    const ms = typeof val === 'number' ? val : (val?.toDate ? val.toDate().getTime() : new Date(val).getTime());
    if (isNaN(ms)) return 'Not recorded';
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const getAssignmentAudit = (task) => {
    if (!task) return { assignedTo: 'Unassigned', assignedBy: 'Workspace Admin', assignedWhen: 'Not recorded', updatedWhen: '—' };
    const assignee = getAssignee(task);
    const assignerUser = users.find(u => u.id === (task.assignedBy || task.createdBy));
    const assignedBy = task.assignedByName || task.createdByName || assignerUser?.name || 'Workspace Admin';
    const assignedWhen = formatAuditTime(task.assignedAt || task.createdAt);
    const updatedWhen = task.submittedAt || task.updatedAt ? formatAuditTime(task.submittedAt || task.updatedAt) : '—';
    return {
      assignedTo: assignee?.name || 'Unassigned',
      assignedBy,
      assignedWhen,
      updatedWhen,
    };
  };

  const showMobileToast = (msg) => {
    setMobileToast(msg);
    clearTimeout(window.__ebToastTimer);
    window.__ebToastTimer = setTimeout(() => setMobileToast(''), 2600);
  };

  const getDueUrgency = (dueDate, isDone) => {
    if (!dueDate || isDone) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(`${dueDate}T00:00:00`);
    if (Number.isNaN(due.getTime())) return { label: dueDate, cls: 'eb-tag--soon' };
    const diffDays = Math.round((due.getTime() - today.getTime()) / 86400000);
    if (diffDays < 0) return { label: `Overdue ${Math.abs(diffDays)}d`, cls: 'eb-tag--overdue' };
    if (diffDays === 0) return { label: 'Due Today', cls: 'eb-tag--today' };
    if (diffDays <= 2) return { label: `${diffDays}d left`, cls: 'eb-tag--today' };
    return { label: `${diffDays}d left`, cls: 'eb-tag--soon' };
  };

  // Focus Task Blinking State
  const [blinkingTaskId, setBlinkingTaskId] = useState(null);

  useEffect(() => {
    const handleFocusTask = (e) => {
      const taskId = e.detail?.taskId;
      if (taskId) {
        setActiveEngineTab('Tasks');
        setActiveStatusTab('Total');
        setSearchQuery('');
        setFilterClient('');
        setFilterUser('');
        setFilterPriority('');
        
        setBlinkingTaskId(taskId);
        setTimeout(() => {
          const el = document.getElementById(`task-row-${taskId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            
            setTimeout(() => {
                const clickEl = document.getElementById(`task-row-${taskId}`) || document.getElementById(`open-task-${taskId}`);
                if (clickEl) clickEl.click();
            }, 300);
          }
        }, 100);

        setTimeout(() => {
          setBlinkingTaskId(null);
        }, 5000);
      }
    };
    window.addEventListener('focus-task', handleFocusTask);
    return () => window.removeEventListener('focus-task', handleFocusTask);
  }, []);

  // FAB listener for mobile create task -> Unified Give Work sheet
  useEffect(() => {
    const handler = () => {
      window.dispatchEvent(new CustomEvent('open-give-work'));
    };
    window.addEventListener('mobile-fab-evoboard', handler);
    return () => window.removeEventListener('mobile-fab-evoboard', handler);
  }, []);

  // Global close-modals listener for back button navigation
  useEffect(() => {
    const handleCloseModals = () => {
      setIsTaskModalOpen(false);
      setIsCreateTaskModalOpen(false);
      setMobileDetail(null);
      setMobileCreateOpen(false);
      setIsMobileFilterOpen(false);
      setEditingField({ id: null, field: null, value: '' });
    };
    window.addEventListener('close-modals', handleCloseModals);
    return () => window.removeEventListener('close-modals', handleCloseModals);
  }, []);

  // Fetch Data
  useEffect(() => {
    let unsubscribers = [];
    const taskMap = new Map();
    const serviceMap = new Map();

    const updateTasks = () => setTasks(Array.from(taskMap.values()));
    const updateServices = () => setAllServices(Array.from(serviceMap.values()));

    const unsubTasks = onSnapshot(collection(db, 'tasks'), (snap) => {
      const data = [];
      snap.forEach(docSnap => {
        const t = { id: docSnap.id, ...docSnap.data() };
        data.push(t);
      });
      setTasks(data);
    });

    const unsubUsers = onSnapshot(query(collection(db, 'users')), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      setUsers(data);
    });

    const unsubClients = onSnapshot(query(collection(db, 'clients')), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      setClients(data);

      unsubscribers.forEach(unsub => unsub());
      unsubscribers = [];
      serviceMap.clear();

      data.forEach(client => {
        const unsubService = onSnapshot(collection(db, `clients/${client.id}/services`), (snap) => {
          snap.docChanges().forEach(change => {
            if (change.type === 'removed') serviceMap.delete(change.doc.id);
            else serviceMap.set(change.doc.id, { id: change.doc.id, clientId: client.id, ...change.doc.data() });
          });
          updateServices();
        });
        unsubscribers.push(unsubService);
      });
    });

    return () => {
      unsubTasks();
      unsubUsers();
      unsubClients();
      unsubscribers.forEach(unsub => unsub());
    };
  }, []);

  // Listen for open-task events (e.g. from notifications) + pending deep-link
  const openTaskById = (taskId, currentTasks) => {
    if (!taskId || !currentTasks || currentTasks.length === 0) return false;
    const task = currentTasks.find(t => t.id === taskId);
    if (!task) return false;
    window.__pendingOpenTaskId = null;
    setActiveEngineTab('Tasks');
    if (isMobile) {
      setMobileDetail(task);
      setMobileNotes(task.submissionNotes || task.assigneeNotes || '');
      setMobileLink(task.workLink || task.assigneeLink || '');
      setRedoReason('');
    } else {
      setActiveTask(task);
      setIsTaskModalOpen(true);
    }
    return true;
  };

  useEffect(() => {
    if (window.__pendingOpenTaskId && tasks.length > 0) {
      openTaskById(window.__pendingOpenTaskId, tasks);
    }
  }, [tasks, isMobile]);

  useEffect(() => {
    const handleOpenTask = (e) => {
      const taskId = e.detail?.taskId || window.__pendingOpenTaskId;
      if (!taskId) return;
      if (!openTaskById(taskId, tasks)) {
        window.__pendingOpenTaskId = taskId;
        setTimeout(() => {
          setTasks(latest => {
            openTaskById(taskId, latest);
            return latest;
          });
        }, 250);
      }
    };
    window.addEventListener('open-task', handleOpenTask);
    return () => window.removeEventListener('open-task', handleOpenTask);
  }, [tasks, isMobile]);

  // Filter & Sort Logic (excludes delivery_stage mirrors so Step-by-Step items never duplicate!)
  const filteredAndSortedTasks = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    let result = tasks.filter(task => {
      if (task.type === 'delivery_stage') return false;
      if (!canSeeAllTasks && task.assigneeId !== currentUser?.uid) return false;

      const done = isDoneTask(task);
      const late = !done && Boolean((task.dueDate && todayStr > task.dueDate) || task.status === 'Missed');

      // Status Tab Match
      let statusMatch = true;
      if (activeStatusTab !== 'Total') {
        if (activeStatusTab === 'Done' && !done) statusMatch = false;
        if (activeStatusTab === 'Unassigned' && (task.assigneeId || done)) statusMatch = false;
        if (activeStatusTab === 'Assigned' && (!task.assigneeId || done)) statusMatch = false;
        if (activeStatusTab === 'Missed' && !late) statusMatch = false;
      }
      
      // Dropdown Filters
      const clientMatch = filterClient ? task.clientId === filterClient : true;
      const userMatch = filterUser ? task.assigneeId === filterUser : true;
      const priorityMatch = filterPriority ? task.priority === filterPriority : true;
      
      // Search
      const searchMatch = searchQuery 
        ? (task.taskName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
           task.customName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
           task.serviceName?.toLowerCase().includes(searchQuery.toLowerCase()))
        : true;
      
      return statusMatch && clientMatch && userMatch && priorityMatch && searchMatch;
    });

    // Sorting
    result.sort((a, b) => {
      let aVal = a[sortConfig.key];
      let bVal = b[sortConfig.key];
      
      if (sortConfig.key === 'priority') {
        const pMap = { 'High': 3, 'Medium': 2, 'Low': 1, '': 0, undefined: 0 };
        aVal = pMap[aVal]; bVal = pMap[bVal];
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [tasks, canSeeAllTasks, currentUser?.uid, activeStatusTab, filterClient, filterUser, filterPriority, searchQuery, sortConfig]);

  const tabCounts = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    let baseTasks = tasks.filter(task => {
      if (task.type === 'delivery_stage') return false;
      if (!canSeeAllTasks && task.assigneeId !== currentUser?.uid) return false;
      const clientMatch = filterClient ? task.clientId === filterClient : true;
      const userMatch = filterUser ? task.assigneeId === filterUser : true;
      const priorityMatch = filterPriority ? task.priority === filterPriority : true;
      const searchMatch = searchQuery 
        ? (task.taskName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
           task.customName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
           task.serviceName?.toLowerCase().includes(searchQuery.toLowerCase()))
        : true;
      return clientMatch && userMatch && priorityMatch && searchMatch;
    });

    const counts = { Total: baseTasks.length, Unassigned: 0, Assigned: 0, Done: 0, Missed: 0 };

    baseTasks.forEach(task => {
      const done = isDoneTask(task);
      const late = !done && Boolean((task.dueDate && todayStr > task.dueDate) || task.status === 'Missed');
      if (done) counts.Done++;
      if (late) counts.Missed++;
      if (!task.assigneeId && !done) counts.Unassigned++;
      if (task.assigneeId && !done) counts.Assigned++;
    });

    return counts;
  }, [tasks, canSeeAllTasks, currentUser?.uid, filterClient, filterUser, filterPriority, searchQuery]);

  const paginatedTasks = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedTasks.slice(start, start + itemsPerPage);
  }, [filteredAndSortedTasks, currentPage, itemsPerPage]);

  useEffect(() => {
    setCurrentPage(1);
    setLastSelectedIndex(null);
  }, [activeStatusTab, filterClient, filterUser, filterPriority, searchQuery, sortConfig]);

  useEffect(() => {
    const handleCloseModals = () => {
      setMobileDetail(null);
      setIsTaskModalOpen(false);
      setIsMobileFilterOpen(false);
      setMobileCreateOpen(false);
    };
    window.addEventListener('close-modals', handleCloseModals);
    return () => window.removeEventListener('close-modals', handleCloseModals);
  }, []);

  const handleSort = (key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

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

  const getStatusColor = (status) => {
    if (status === 'To Do') return '#94a3b8';
    if (status === 'Pending') return '#f59e0b';
    if (status === 'In Progress') return '#3b82f6';
    if (status === 'Done') return '#10b981';
    if (status === 'Missed' || status === 'Late Submit') return '#ef4444';
    return '#94a3b8';
  };

  const getAssignee = (task) => {
    return users.find(u => u.id === task.assigneeId);
  };

  // Create Standalone Task
  const handleCreateTask = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        type: 'standalone',
        clientId: newTaskForm.clientId || null,
        taskName: newTaskForm.taskName,
        assigneeId: newTaskForm.assigneeId || null,
        priority: newTaskForm.priority,
        dueDate: newTaskForm.dueDate,
        status: newTaskForm.assigneeId ? 'Pending' : 'To Do',
        assignedBy: currentUser?.uid || null,
        assignedByName: userData?.name || null,
        assignedAt: newTaskForm.assigneeId ? Date.now() : null,
        createdAt: Date.now()
      };
      await addDoc(collection(db, 'tasks'), payload);
      
      if (newTaskForm.assigneeId) {
        sendNotification({
          title: 'New Task Assigned',
          body: `You have been assigned to: ${newTaskForm.taskName}`,
          module: 'evoboard',
          targetUid: newTaskForm.assigneeId,
          type: 'info'
        });
      }
      
      logActivity({
        action: 'CREATE_TASK',
        module: 'evoboard',
        detail: `Created new task: ${newTaskForm.taskName}`,
      });
      
      setIsCreateTaskModalOpen(false);
      setMobileCreateOpen(false);
      setNewTaskForm({ taskName: '', assigneeId: '', priority: '', dueDate: '', clientId: '' });
    } catch(err) {
      console.error(err);
    }
    setLoading(false);
  };

  // Bulk Actions
  const toggleSelectAll = () => {
    if (selectedTaskIds.length === filteredAndSortedTasks.length) setSelectedTaskIds([]);
    else setSelectedTaskIds(filteredAndSortedTasks.map(t => t.id));
  };

  const toggleSelect = (id, idx, event) => {
    if (event && event.shiftKey && lastSelectedIndex !== null) {
      const start = Math.min(lastSelectedIndex, idx);
      const end = Math.max(lastSelectedIndex, idx);
      const rangeIds = paginatedTasks.slice(start, end + 1).map(t => t.id);
      
      // Determine if we are selecting or deselecting based on the target item's new state
      const isSelecting = !selectedTaskIds.includes(id);
      
      let newSelections = [...selectedTaskIds];
      if (isSelecting) {
        // Add all in range
        newSelections = Array.from(new Set([...newSelections, ...rangeIds]));
      } else {
        // Remove all in range
        newSelections = newSelections.filter(taskId => !rangeIds.includes(taskId));
      }
      setSelectedTaskIds(newSelections);
    } else {
      if (selectedTaskIds.includes(id)) setSelectedTaskIds(selectedTaskIds.filter(taskId => taskId !== id));
      else setSelectedTaskIds([...selectedTaskIds, id]);
    }
    setLastSelectedIndex(idx);
  };

  const handleBulkAssign = async () => {
    if (selectedTaskIds.length === 0) return;
    setLoading(true);
    try {
      const batch = writeBatch(db);
      selectedTaskIds.forEach(id => {
        const task = tasks.find(t => t.id === id);
        if (task) {
          const taskRef = doc(db, 'tasks', task.id);
          const updates = {};
          if (bulkAssignUser) {
             updates.assigneeId = bulkAssignUser === 'UNASSIGN' ? null : bulkAssignUser;
          }
          if (bulkAssignPriority) updates.priority = bulkAssignPriority;
          if (bulkAssignDueDate) updates.dueDate = bulkAssignDueDate;
          if (bulkAssignStatus) updates.status = bulkAssignStatus;
          
          if (updates.assigneeId && updates.assigneeId !== null && task.status === 'To Do' && !bulkAssignStatus) {
             updates.status = 'Pending';
          } else if (bulkAssignUser === 'UNASSIGN' && !bulkAssignStatus) {
             updates.status = 'To Do';
          }
          batch.update(taskRef, updates);
        }
      });
      await batch.commit();
      
      if (bulkAssignUser) {
        sendNotification({
          title: 'Bulk Tasks Assigned',
          body: `You have been assigned ${selectedTaskIds.length} tasks.`,
          module: 'evoboard',
          targetUid: bulkAssignUser,
          type: 'info'
        });
      }
      
      logActivity({
        action: 'BULK_UPDATE_TASKS',
        module: 'evoboard',
        detail: `Bulk updated ${selectedTaskIds.length} tasks (Assignee: ${bulkAssignUser || 'unchanged'}, Priority: ${bulkAssignPriority || 'unchanged'})`,
      });
      
      setSelectedTaskIds([]); 
      setBulkAssignUser(''); setBulkAssignPriority(''); setBulkAssignDueDate('');
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const handleBulkDelete = async () => {
    if (selectedTaskIds.length === 0) return;
    if (!await confirm(`Are you sure you want to permanently delete ${selectedTaskIds.length} tasks?`)) return;
    setLoading(true);
    try {
      const batch = writeBatch(db);
      selectedTaskIds.forEach(id => {
        batch.delete(doc(db, 'tasks', id));
      });
      await batch.commit();
      
      logActivity({
        action: 'BULK_DELETE_TASKS',
        module: 'evoboard',
        detail: `Bulk deleted ${selectedTaskIds.length} tasks`,
      });
      
      setSelectedTaskIds([]); 
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  // Single Task Updates
  const updateTaskStatus = async (task, newStatus) => {
    let finalStatus = newStatus;
    if (newStatus === 'Done' && task.dueDate) {
      const today = new Date().toISOString().split('T')[0];
      if (today > task.dueDate) {
        finalStatus = 'Late Submit';
      }
    }
    await updateDoc(doc(db, 'tasks', task.id), { status: finalStatus });
    
    logActivity({
      action: 'UPDATE_TASK_STATUS',
      module: 'evoboard',
      detail: `Changed status of task "${getTaskDisplayTitle(task)}" to ${finalStatus}`,
      targetId: task.id
    });
    
    if (activeTask && activeTask.id === task.id) setActiveTask({...activeTask, status: finalStatus});
  };

  const handleInlineReassign = async (task, newAssigneeId) => {
    if (task.assigneeId && task.assigneeId !== newAssigneeId && newAssigneeId) {
      const currentAssignee = users.find(u => u.id === task.assigneeId);
      const newAssignee = users.find(u => u.id === newAssigneeId);
      const confirmReassign = await confirm(`This task is already assigned to ${currentAssignee?.name || 'someone'}.\nDo you want to re-assign it to ${newAssignee?.name}?`);
      if (!confirmReassign) return;
    }

    const updates = { assigneeId: newAssigneeId };
    if (newAssigneeId && task.status === 'To Do') updates.status = 'Pending';
    if (!newAssigneeId && task.status === 'Pending') updates.status = 'To Do';
    
    await updateDoc(doc(db, 'tasks', task.id), updates);
    if (newAssigneeId) {
      sendNotification({
        title: 'Task Re-assigned',
        body: `You are now assigned to: ${getTaskDisplayTitle(task)}`,
        module: 'evoboard',
        targetUid: newAssigneeId,
        type: 'info'
      });
    }
    
    logActivity({
      action: 'REASSIGN_TASK',
      module: 'evoboard',
      detail: `Re-assigned task "${getTaskDisplayTitle(task)}"`,
      targetId: task.id
    });
    
    if (activeTask && activeTask.id === task.id) setActiveTask({...activeTask, ...updates});
  };

  const handleInlineSave = async () => {
    if (!editingField.id || !editingField.field) return;
    
    const task = tasks.find(t => t.id === editingField.id);
    if (task && task[editingField.field] !== editingField.value) {
      let updateObj = {};
      if (editingField.field === 'title') {
         if (task.type === 'standalone') updateObj = { taskName: editingField.value };
         else updateObj = { customName: editingField.value };
      } else {
         updateObj = { [editingField.field]: editingField.value };
      }
      
      try {
        await updateDoc(doc(db, 'tasks', editingField.id), updateObj);
        logActivity({
          action: 'INLINE_EDIT_TASK',
          module: 'evoboard',
          detail: `Inline edited ${editingField.field} for task ${task.taskName || task.id}`
        });
      } catch (err) {
        console.error("Failed inline edit", err);
      }
    }
    setEditingField({ id: null, field: null, value: '' });
  };

  const handleInlineKeyDown = (e) => {
    if (e.key === 'Enter') handleInlineSave();
    if (e.key === 'Escape') setEditingField({ id: null, field: null, value: '' });
  };

  const handleSubmitWork = async () => {
    if (!activeTask) return;
    const today = new Date().toISOString().split('T')[0];
    const submittedLate = Boolean(activeTask.dueDate && today > activeTask.dueDate);
    const cleanLink = normalizeWorkUrl(activeTask.workLink || activeTask.assigneeLink || '');
    const cleanNotes = activeTask.submissionNotes || activeTask.assigneeNotes || '';
    const now = Date.now();
    
    await updateDoc(doc(db, 'tasks', activeTask.id), { 
      status: 'Done',
      submittedLate,
      workLink: cleanLink,
      assigneeLink: cleanLink,
      submissionNotes: cleanNotes,
      assigneeNotes: cleanNotes,
      completedAt: now,
      submittedAt: now,
      reopenReason: '',
    });
    
    sendNotification({
      title: 'Work Submitted',
      body: `${userData?.name || 'A teammate'} completed: ${getTaskDisplayTitle(activeTask)}`,
      module: 'evoboard',
      targetUid: 'admin', 
      type: submittedLate ? 'warning' : 'success'
    });
    
    logActivity({
      action: 'SUBMIT_TASK',
      module: 'evoboard',
      detail: `Submitted work for "${getTaskDisplayTitle(activeTask)}"`,
      targetId: activeTask.id
    });
    
    setActiveTask({...activeTask, status: 'Done', workLink: cleanLink, assigneeLink: cleanLink, submissionNotes: cleanNotes, assigneeNotes: cleanNotes, reopenReason: ''});
  };

  const sendReminder = (taskOrUid) => {
    if (typeof taskOrUid === 'string') {
      const targetUser = users.find(u => u.id === taskOrUid);
      sendNotification({
        title: 'Task Update Reminder',
        body: 'Please review and update your active EvoBoard tasks.',
        module: 'evoboard',
        targetUid: taskOrUid,
        type: 'reminder',
      });
      showMobileToast(`Reminder sent to ${targetUser?.name?.split(' ')[0] || 'member'}`);
      return;
    }
    const task = taskOrUid;
    if (!task || !task.assigneeId) return;
    const assignee = getAssignee(task);
    sendNotification({
      title: 'Task Reminder',
      body: `Please update task: ${getTaskDisplayTitle(task)}.`,
      module: 'evoboard',
      targetUid: task.assigneeId,
      type: 'reminder',
      actionUrl: task.id,
      reminderFor: task.id
    });
    showMobileToast(`Reminder sent to ${assignee?.name?.split(' ')[0] || 'assignee'}`);
  };

  // ── MOBILE RENDER (Tasks Only) ──────────────────────────────
  if (['Clients Pace', 'Pipeline', 'Roadmaps', 'Idea Vault'].includes(activeEngineTab)) {
    const tabMap = {
      'Clients Pace': 'clients',
      Pipeline: 'pipeline',
      Roadmaps: 'roadmaps',
      'Idea Vault': 'ideas',
    };
    return (
      <div className={isMobile ? 'mob-page' : ''} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', background: isMobile ? '#F2F2F7' : 'transparent', paddingBottom: isMobile ? '84px' : '20px' }}>
        {renderSectionSwitcher()}
        <DeliveryHub embedded initialTab={tabMap[activeEngineTab]} />
      </div>
    );
  }

  if (isMobile && activeEngineTab === 'Tasks') {
    const openDetail = (task) => {
      setMobileDetail(task);
      setMobileNotes(task.submissionNotes || task.assigneeNotes || '');
      setMobileLink(task.workLink || task.assigneeLink || '');
      setRedoReason('');
      window.history.pushState({ modal: 'mobileDetail' }, '', window.location.hash || window.location.pathname);
    };

    const handleMobileSubmit = async () => {
      if (!mobileDetail) return;
      const today = new Date().toISOString().split('T')[0];
      const submittedLate = Boolean(mobileDetail.dueDate && today > mobileDetail.dueDate);
      const cleanLink = normalizeWorkUrl(mobileLink);
      const now = Date.now();
      await updateDoc(doc(db, 'tasks', mobileDetail.id), {
        status: 'Done',
        submittedLate,
        workLink: cleanLink,
        assigneeLink: cleanLink,
        submissionNotes: mobileNotes,
        assigneeNotes: mobileNotes,
        completedAt: now,
        submittedAt: now,
        reopenReason: '',
      });
      
      sendNotification({
        title: 'Work Submitted',
        body: `${userData?.name || 'A teammate'} completed: ${getTaskDisplayTitle(mobileDetail)}`,
        module: 'evoboard',
        targetUid: 'admin', 
        type: submittedLate ? 'warning' : 'success'
      });
      
      logActivity({ action: 'SUBMIT_TASK', module: 'evoboard', detail: `Submitted: ${getTaskDisplayTitle(mobileDetail)}` });
      showMobileToast('Work submitted & marked Done!');
      setMobileDetail(null);
    };

    const handleReturnForRedo = async () => {
      if (!mobileDetail) return;
      const reason = redoReason.trim() || 'Please check instructions and update work';
      await updateDoc(doc(db, 'tasks', mobileDetail.id), {
        status: 'Pending',
        reopenReason: reason,
        reopenedAt: Date.now(),
        reopenedBy: userData?.name || 'Admin',
      });
      if (mobileDetail.assigneeId) {
        sendNotification({
          title: 'Work Returned for Redo',
          body: `"${getTaskDisplayTitle(mobileDetail)}" needs redo: ${reason}`,
          module: 'myday',
          targetUid: mobileDetail.assigneeId,
          type: 'warning',
        });
      }
      logActivity({ action: 'REOPEN_TASK', module: 'evoboard', detail: `Returned "${getTaskDisplayTitle(mobileDetail)}" for redo: ${reason}` });
      showMobileToast('Sent back to teammate\'s My Day!');
      setRedoReason('');
      setMobileDetail(null);
    };

    const handleDeleteSingleTask = async () => {
      if (!mobileDetail) return;
      if (!(await confirm(`Delete "${getTaskDisplayTitle(mobileDetail)}"?`))) return;
      await deleteDoc(doc(db, 'tasks', mobileDetail.id));
      logActivity({ action: 'DELETE_TASK', module: 'evoboard', detail: `Deleted task: ${getTaskDisplayTitle(mobileDetail)}` });
      showMobileToast('Task deleted');
      setMobileDetail(null);
    };

    const tabs = [
      { key:'Assigned',   label:'Active',       count: tabCounts.Assigned },
      { key:'Monthly',    label:'Step-by-Step', count: monthlyActiveCount },
      ...(canSeeAllTasks ? [{ key:'Unassigned', label:'Unassigned', count: tabCounts.Unassigned }] : []),
      { key:'Missed',     label:'Late',         count: tabCounts.Missed },
      { key:'Done',       label:'Done',         count: tabCounts.Done },
      { key:'Total',      label:'All',          count: tabCounts.Total },
    ];

    const pillClass = (s) => (s==='Done'||s==='Completed'||s==='Late Submit')?'mob-pill--green':s==='Missed'?'mob-pill--red':s==='In Progress'?'mob-pill--blue':'mob-pill--orange';
    const prioClass = (p) => p==='High'?'mob-pill--red':p==='Medium'?'mob-pill--orange':'mob-pill--green';

    const activeFilterCount = [filterClient, filterUser, filterPriority].filter(Boolean).length;
    const handleQuickComplete = async (e, task) => {
      e.stopPropagation();
      const currentlyDone = isDoneTask(task);
      const nextStatus = currentlyDone ? 'Pending' : 'Done';
      const now = Date.now();
      await updateDoc(doc(db, 'tasks', task.id), {
        status: nextStatus,
        ...(nextStatus === 'Done' ? { submittedAt: now, completedAt: now, reopenReason: '' } : {})
      });
      if (window.navigator?.vibrate) window.navigator.vibrate(25);
      showMobileToast(nextStatus === 'Done' ? 'Marked Done' : 'Reopened task');
    };

    const totalTracked = tabCounts.Assigned + tabCounts.Done + tabCounts.Missed;
    const doneRatio = totalTracked > 0 ? Math.round((tabCounts.Done / totalTracked) * 100) : 0;
    const doneW = totalTracked > 0 ? (tabCounts.Done / totalTracked) * 100 : 0;
    const activeW = totalTracked > 0 ? (tabCounts.Assigned / totalTracked) * 100 : 0;
    const missedW = totalTracked > 0 ? (tabCounts.Missed / totalTracked) * 100 : 0;

    return (
      <div className="mob-page" style={{ paddingBottom: 0, display:'flex', flexDirection:'column', flex: 1, minHeight: 0 }}>

        {/* ── Single Compact 42px Toolbar (Tasks start immediately!) ── */}
        {renderSectionSwitcher(
          <>
            <button
              type="button"
              onClick={() => setShowBoardHealth((v) => !v)}
              title="Board Health & Nova Triage"
              style={{
                height: 36,
                padding: '0 9px',
                borderRadius: 11,
                border: showBoardHealth ? '1px solid #0066CC' : '1px solid rgba(15,23,42,0.08)',
                background: showBoardHealth ? '#EFF6FF' : '#FFFFFF',
                color: tabCounts.Missed > 0 ? '#DC2626' : '#059669',
                fontSize: 12,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <Sparkles size={12} color="#7C3AED" />
              {doneRatio}%
            </button>
            <button
              type="button"
              onClick={() => setShowMobileSearch((v) => !v)}
              aria-label="Toggle search"
              style={{
                width: 36,
                height: 36,
                borderRadius: 11,
                border: showMobileSearch || searchQuery ? '1px solid #0066CC' : '1px solid rgba(15,23,42,0.08)',
                background: showMobileSearch || searchQuery ? '#EFF6FF' : '#FFFFFF',
                color: showMobileSearch || searchQuery ? '#0066CC' : '#334155',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Search size={15} />
            </button>
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen(true)}
              aria-label="Filter tasks"
              style={{
                position: 'relative',
                width: 36,
                height: 36,
                borderRadius: 11,
                background: activeFilterCount > 0 ? '#0066CC' : '#FFFFFF',
                color: activeFilterCount > 0 ? '#FFFFFF' : '#334155',
                border: '1px solid rgba(15,23,42,0.08)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Filter size={15} />
              {activeFilterCount > 0 && (
                <span style={{ position: 'absolute', top: -4, right: -4, minWidth: 15, height: 15, borderRadius: 8, background: '#FF6820', color: '#fff', fontSize: 9.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px' }}>
                  {activeFilterCount}
                </span>
              )}
            </button>
          </>
        )}

        {/* ── Collapsible Board Health + Nova Triage (Zero wasted space by default!) ── */}
        {showBoardHealth && (
          <div className="eb-telemetry" style={{ marginTop: 2, marginBottom: 6 }}>
            <div className="eb-telemetry__top">
              <div>
                <span className="eb-telemetry__title">Board Health</span>
                <span className="eb-telemetry__pct">{doneRatio}% Clear</span>
              </div>
              <button
                type="button"
                className="eb-nova-triage-btn"
                onClick={() => window.dispatchEvent(new CustomEvent('open-nova', {
                  detail: { prompt: `Review my ${tabCounts.Assigned} active and ${tabCounts.Missed} missed EvoBoard tasks and prioritize what I should tackle first today.` }
                }))}
              >
                <Sparkles size={12} />
                <span>Nova Triage</span>
              </button>
            </div>
            <div className="eb-telemetry__bar">
              <div style={{ width: `${doneW}%`, background: '#10B981' }} />
              <div style={{ width: `${activeW}%`, background: '#0066CC' }} />
              <div style={{ width: `${missedW}%`, background: '#EF4444' }} />
            </div>
            <div className="eb-telemetry__grid">
              <button type="button" className="eb-telemetry__kpi" onClick={() => { setActiveStatusTab('Assigned'); setCurrentPage(1); }}>
                <span className="eb-telemetry__val" style={{ color: '#0066CC' }}>{tabCounts.Assigned}</span>
                <span className="eb-telemetry__lbl">Active</span>
              </button>
              <button type="button" className="eb-telemetry__kpi" onClick={() => { setActiveStatusTab('Missed'); setCurrentPage(1); }}>
                <span className="eb-telemetry__val" style={{ color: tabCounts.Missed > 0 ? '#DC2626' : '#64748B' }}>{tabCounts.Missed}</span>
                <span className="eb-telemetry__lbl">Missed</span>
              </button>
              <button type="button" className="eb-telemetry__kpi" onClick={() => { setActiveStatusTab('Done'); setCurrentPage(1); }}>
                <span className="eb-telemetry__val" style={{ color: '#059669' }}>{tabCounts.Done}</span>
                <span className="eb-telemetry__lbl">Done</span>
              </button>
            </div>
          </div>
        )}

        {/* ── Collapsible Search & Select Row (Only visible when searching) ── */}
        {(showMobileSearch || searchQuery || selectedTaskIds.length > 0) && (
          <div className="evo-mob-search-row" style={{ paddingTop: 0, paddingBottom: 6 }}>
            <div className="evo-mob-search-box">
              <Search size={15} color="#94A3B8" />
              <input type="text" placeholder="Search tasks, clients…"
                value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} style={{ border: 'none', background: '#E2E8F0', color: '#475569', width: 20, height: 20, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer', flexShrink: 0 }}>
                  <X size={12} />
                </button>
              )}
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (selectedTaskIds.length > 0) setSelectedTaskIds([]);
                  else if (paginatedTasks.length > 0) setSelectedTaskIds([paginatedTasks[0].id]);
                }}
                style={{
                  padding: '0 10px', minHeight: 38, borderRadius: 11, border: '1px solid rgba(15,23,42,0.07)',
                  background: selectedTaskIds.length > 0 ? '#0066CC' : '#FFFFFF',
                  color: selectedTaskIds.length > 0 ? '#FFFFFF' : '#0F172A',
                  fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0
                }}
              >
                {selectedTaskIds.length > 0 ? `Done (${selectedTaskIds.length})` : 'Select'}
              </button>
            )}
          </div>
        )}

        {/* ── EvoBoard Unread Notifications Strip ──────────────── */}
        {evoUnreadAlerts.length > 0 && (
          <div style={{ margin: '0 12px 6px', padding: '8px 11px', borderRadius: 12, background: '#FFF7ED', border: '1px solid rgba(255,104,32,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                🔔 {evoUnreadAlerts[0].title}: {evoUnreadAlerts[0].body}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              {(evoUnreadAlerts[0].actionUrl || evoUnreadAlerts[0].reminderFor) && (
                <button
                  type="button"
                  onClick={() => {
                    const al = evoUnreadAlerts[0];
                    if (markAsRead) markAsRead(al.id);
                    openTaskById(al.actionUrl || al.reminderFor, tasks);
                  }}
                  style={{ border: 'none', borderRadius: 8, padding: '5px 8px', background: '#0066CC', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  View
                </button>
              )}
              {markModuleAsRead && (
                <button
                  type="button"
                  onClick={() => markModuleAsRead('evoboard')}
                  style={{ border: 'none', borderRadius: 8, padding: '5px 8px', background: 'rgba(15,23,42,0.08)', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Horizontal Scrollable Status Rail (Fused Monthly + Individual Tasks!) ── */}
        <div className="evo-filter-rail" style={{ paddingTop: 2, paddingBottom: 6 }}>
          {tabs.map(t => (
            <button key={t.key}
              type="button"
              className={`evo-filter-pill ${activeStatusTab === t.key ? 'active' : ''}`}
              onClick={() => { setActiveStatusTab(t.key); setCurrentPage(1); }}>
              <span>{t.label}</span>
              {t.count > 0 && <span style={{ opacity: 0.85, fontSize: 11.5 }}>{t.count}</span>}
            </button>
          ))}
        </div>

        {/* Fused Monthly Stage Deliverables vs Regular Task List */}
        {activeStatusTab === 'Monthly' ? (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: 88 }}>
            <DeliveryHub embedded initialTab="today" />
          </div>
        ) : (
        <>
        {activeFilterCount > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 6px', fontSize: 12, color: '#475569' }}>
            <span style={{ fontWeight: 600 }}>{activeFilterCount} active filter{activeFilterCount > 1 ? 's' : ''}</span>
            <button type="button" onClick={() => { setFilterClient(''); setFilterUser(''); setFilterPriority(''); }} style={{ border: 'none', background: 'rgba(0,102,204,0.1)', color: '#0066CC', borderRadius: 999, padding: '3px 10px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
              Clear filters
            </button>
          </div>
        )}

        {/* ── Task List ─────────────────────────────── */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {paginatedTasks.length === 0 ? (
            <div className="mob-empty" style={{ paddingTop: 36 }}>
              <div className="mob-empty__icon"><CheckSquare size={34} color="#8E8E93" /></div>
              <p className="mob-empty__title">No tasks in {activeStatusTab === 'Assigned' ? 'Active' : activeStatusTab}</p>
              <p className="mob-empty__sub">Switch status tabs above or tap below to view all tasks.</p>
              {activeStatusTab !== 'Total' && (
                <button type="button" onClick={() => setActiveStatusTab('Total')} style={{ marginTop: 10, padding: '9px 18px', borderRadius: 999, border: 'none', background: '#0066CC', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  Show All Tasks ({tabCounts.Total})
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="eb-task-list">
                {paginatedTasks.map((task) => {
                  const assignee = getAssignee(task);
                  const title    = getTaskDisplayTitle(task);
                  const isDone   = isDoneTask(task);
                  const submittedLink = getTaskLink(task);
                  const todayStr = new Date().toISOString().split('T')[0];
                  const isMissed = !isDone && Boolean((task.dueDate && todayStr > task.dueDate) || task.status === 'Missed');
                  const urgency  = getDueUrgency(task.dueDate, isDone);
                  const checklistTotal = Array.isArray(task.checklist) ? task.checklist.length : 0;
                  const checklistDone = checklistTotal > 0 ? task.checklist.filter(c => c.isDone).length : 0;
                  const accentColor = isDone ? '#10B981' : (isMissed || task.priority === 'High') ? '#EF4444' : task.priority === 'Medium' ? '#F59E0B' : '#0066CC';
                  return (
                    <div key={task.id} id={`task-row-${task.id}`} className={`eb-task-card ${blinkingTaskId === task.id ? 'blink-highlight' : ''} ${selectedTaskIds.includes(task.id) ? 'selected' : ''}`}
                      onTouchStart={(e) => {
                        const touch = e.touches[0];
                        window.longPressStartX = touch.clientX;
                        window.longPressStartY = touch.clientY;
                        window.longPressTimer = setTimeout(() => {
                          if (isAdmin) {
                            if (!selectedTaskIds.includes(task.id)) {
                              setSelectedTaskIds(prev => [...prev, task.id]);
                            }
                            if (window.navigator.vibrate) window.navigator.vibrate(50);
                          }
                        }, 500);
                      }}
                      onTouchMove={(e) => {
                        const touch = e.touches[0];
                        const dx = Math.abs(touch.clientX - window.longPressStartX);
                        const dy = Math.abs(touch.clientY - window.longPressStartY);
                        if (dx > 10 || dy > 10) {
                          clearTimeout(window.longPressTimer);
                        }
                      }}
                      onTouchEnd={() => clearTimeout(window.longPressTimer)}
                      onClick={(e) => {
                        if (selectedTaskIds.length > 0 && isAdmin) {
                          e.preventDefault();
                          if (selectedTaskIds.includes(task.id)) {
                            setSelectedTaskIds(selectedTaskIds.filter(id => id !== task.id));
                          } else {
                            setSelectedTaskIds([...selectedTaskIds, task.id]);
                          }
                        } else {
                          openDetail(task);
                        }
                      }}>
                      <div className="eb-card__micro">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: task.clientId ? '#0066CC' : '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span style={{ width: 6, height: 6, borderRadius: 3, background: accentColor, flexShrink: 0 }} />
                          {task.clientId ? getClientName(task) : 'Internal Workspace'}
                        </span>
                        <span className={`mob-pill ${pillClass(task.status)}`} style={{ fontSize: 10, padding: '2px 7px', flexShrink: 0 }}>
                          {task.status || 'To Do'}
                        </span>
                      </div>
                      <div className="eb-task-card__top">
                        {selectedTaskIds.length > 0 && isAdmin ? (
                          <input type="checkbox" checked={selectedTaskIds.includes(task.id)} readOnly
                            style={{ width: 22, height: 22, flexShrink: 0, pointerEvents: 'none' }} />
                        ) : (
                          <div
                            className="eb-task-card__check"
                            onClick={(e) => handleQuickComplete(e, task)}
                            style={{
                              border: `1.75px solid ${isDone ? '#10B981' : isMissed ? '#EF4444' : '#CBD5E1'}`,
                              background: isDone ? '#10B981' : isMissed ? 'rgba(239,68,68,0.1)' : '#F8FAFC',
                            }}
                          >
                            {isDone && <CheckCircle size={13} color="white" />}
                            {isMissed && <AlertCircle size={12} color="#EF4444" />}
                          </div>
                        )}
                        <div className={`eb-task-card__title${isDone ? ' done' : ''}`}>{title}</div>
                      </div>

                      <div className="eb-task-card__meta">
                        {assignee && (
                          <span className="eb-tag eb-tag--user" onClick={(e) => { if (isAdmin) { e.stopPropagation(); setEditingField({ id: task.id, field: 'assigneeId', value: task.assigneeId || '' }); } }}>
                            <span className="eb-avatar-dot">{assignee.name.charAt(0).toUpperCase()}</span>
                            {assignee.name.split(' ')[0]}
                          </span>
                        )}
                        {urgency && (
                          <span className={`eb-tag ${urgency.cls}`} onClick={(e) => { if (isAdmin) { e.stopPropagation(); setEditingField({ id: task.id, field: 'dueDate', value: task.dueDate || '' }); } }}>
                            <Clock size={10} /> {urgency.label}
                          </span>
                        )}
                        {task.priority && !isDone && (
                          <span className="eb-tag" onClick={(e) => { if (isAdmin) { e.stopPropagation(); setEditingField({ id: task.id, field: 'priority', value: task.priority || '' }); } }} style={{ background: task.priority === 'High' ? 'rgba(239,68,68,0.1)' : task.priority === 'Medium' ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.1)', color: task.priority === 'High' ? '#DC2626' : task.priority === 'Medium' ? '#D97706' : '#059669' }}>
                            {task.priority}
                          </span>
                        )}
                        {checklistTotal > 0 && (
                          <span className="eb-tag eb-tag--checklist">✓ {checklistDone}/{checklistTotal}</span>
                        )}
                        {task.reopenReason && !isDone && (
                          <span className="eb-tag" style={{ background: '#FFFBEB', color: '#B45309', fontWeight: 700 }}>
                            ↺ Redo Requested
                          </span>
                        )}
                      </div>

                      <div className="eb-task-card__actions">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {submittedLink && (
                            <button
                              type="button"
                              className="eb-act-btn"
                              onClick={(e) => { e.stopPropagation(); openWorkLink(submittedLink); }}
                              style={{ background: '#EFF6FF', color: '#0066CC', border: '1px solid #BFDBFE', fontWeight: 700 }}
                            >
                              <ExternalLink size={11} /> Work Link
                            </button>
                          )}
                          {!isDone && canSeeAllTasks && task.assigneeId && task.assigneeId !== currentUser?.uid && (
                            <button type="button" className="eb-act-btn eb-act-btn--remind" onClick={(e) => { e.stopPropagation(); sendReminder(task); }}>
                              <Bell size={11} /> Remind
                            </button>
                          )}
                          {!isDone && (
                            <button type="button" className="eb-act-btn eb-act-btn--done" onClick={(e) => { e.stopPropagation(); openDetail(task); }}>
                              <CheckCircle size={11} /> Submit
                            </button>
                          )}
                          <button type="button" className="eb-act-btn" onClick={(e) => { e.stopPropagation(); setAuditTask(task); }}>
                            <Clock size={11} /> Info
                          </button>
                        </div>
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: '#94A3B8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          Open <ChevronRight size={13} />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Mobile Pagination — only show when more than 1 page (no empty footer card!) */}
              {filteredAndSortedTasks.length > itemsPerPage && (
                <div style={{ padding: '0 14px 16px' }}>
                  <Pagination currentPage={currentPage} totalItems={filteredAndSortedTasks.length} itemsPerPage={itemsPerPage} onPageChange={setCurrentPage} onItemsPerPageChange={setItemsPerPage} />
                </div>
              )}
            </>
          )}
        </div>
        </>
        )}

        {/* ── Assignment & Audit Info Bottom Sheet ───────────── */}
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
                  const audit = getAssignmentAudit(auditTask);
                  return (
                    <div className="mob-form-group" style={{ marginBottom: 14 }}>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned To</span><span style={{ fontWeight: 700, color: '#0F172A' }}>{audit.assignedTo}</span></div>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned By</span><span style={{ fontWeight: 700, color: '#0066CC' }}>{audit.assignedBy}</span></div>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned / Created</span><span style={{ fontWeight: 600, color: '#334155', fontSize: 13 }}>{audit.assignedWhen}</span></div>
                      <div className="mob-form-row" style={{ borderBottom: 'none' }}><span className="mob-form-label">Last Updated</span><span style={{ fontWeight: 600, color: '#334155', fontSize: 13 }}>{audit.updatedWhen}</span></div>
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

        {mobileToast && <div className="eb-toast">{mobileToast}</div>}

        {/* Mobile modal moved to end of file to prevent duplicates */}

        {/* ── Mobile Bulk Action Bar ────────────── */}
        {selectedTaskIds.length > 0 && isAdmin && createPortal(
          <div style={{ position: 'fixed', bottom: 0, left: 0, width: '100%', background: '#fff', borderTop: '1px solid #E3E3E8', boxShadow: '0 -4px 12px rgba(0,0,0,0.08)', zIndex: 900, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: '#007AFF', fontSize: 15 }}>{selectedTaskIds.length} Tasks Selected</span>
              <button onClick={() => setSelectedTaskIds([])} style={{ background: 'none', border: 'none', color: '#8E8E93', fontSize: 15, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
            </div>
            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: '4px' }}>
              <select value={bulkAssignUser} onChange={e => setBulkAssignUser(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 14, outline: 'none', flexShrink: 0 }}>
                <option value="">Assign To...</option>
                <option value="UNASSIGN">Unassign</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <select value={bulkAssignPriority} onChange={e => setBulkAssignPriority(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 14, outline: 'none', flexShrink: 0 }}>
                <option value="">Priority...</option>
                <option value="High">🔴 High</option>
                <option value="Medium">🟡 Medium</option>
                <option value="Low">🟢 Low</option>
              </select>
              <select value={bulkAssignStatus} onChange={e => setBulkAssignStatus(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 14, outline: 'none', flexShrink: 0 }}>
                <option value="">Status...</option>
                <option value="To Do">To Do</option>
                <option value="Pending">Pending</option>
                <option value="Done">Done</option>
              </select>
              <input type="date" value={bulkAssignDueDate} onChange={e => setBulkAssignDueDate(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 14, outline: 'none', flexShrink: 0 }} />
              <button onClick={async () => {
                await handleBulkDelete();
              }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #FF3B30', background: 'rgba(255,59,48,0.1)', color: '#FF3B30', fontSize: 14, fontWeight: 600, flexShrink: 0, display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Trash2 size={14} /> Delete
              </button>
            </div>
            <button onClick={async () => {
              await handleBulkAssign();
            }} disabled={loading || (!bulkAssignUser && !bulkAssignPriority && !bulkAssignStatus && !bulkAssignDueDate)} style={{ background: '#007AFF', color: 'white', border: 'none', padding: '12px', borderRadius: '10px', fontWeight: 600, fontSize: 16, width: '100%', opacity: (loading || (!bulkAssignUser && !bulkAssignPriority && !bulkAssignStatus && !bulkAssignDueDate)) ? 0.5 : 1 }}>
              Apply Changes
            </button>
          </div>,
          document.body
        )}

        {/* ── Mobile Quick Edit Sheet ────────────── */}
        {editingField.id && isMobile && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setEditingField({ id: null, field: null, value: '' })} style={{position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 1001, background: 'rgba(0,0,0,0.4)'}} />
            <div className="mob-sheet" style={{position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 1002}}>
              <div className="mob-sheet__nav" style={{ position: 'sticky', top: 0, background: '#fff', zIndex: 10 }}>
                <button className="mob-sheet__cancel" onClick={() => setEditingField({ id: null, field: null, value: '' })}>Cancel</button>
                <span className="mob-sheet__title">Quick Edit</span>
                <button className="mob-sheet__confirm" onClick={handleInlineSave}>Save</button>
              </div>
              <div className="mob-sheet__body" style={{ padding: '16px' }}>
                {editingField.field === 'priority' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {['High', 'Medium', 'Low', 'None'].map(p => (
                      <button key={p} onClick={() => setEditingField({...editingField, value: p === 'None' ? '' : p})} style={{ padding: '14px', borderRadius: 12, border: '1px solid #E3E3E8', background: editingField.value === p || (p === 'None' && !editingField.value) ? '#007AFF' : '#F2F2F7', color: editingField.value === p || (p === 'None' && !editingField.value) ? 'white' : '#000', fontSize: 16, fontWeight: 500, cursor: 'pointer' }}>
                        {p} Priority
                      </button>
                    ))}
                  </div>
                )}
                {editingField.field === 'dueDate' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <input type="date" value={editingField.value} onChange={e => setEditingField({...editingField, value: e.target.value})} style={{ padding: '16px', borderRadius: 12, border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 18, outline: 'none' }} />
                    <button onClick={() => setEditingField({...editingField, value: ''})} style={{ padding: '12px', color: '#FF3B30', background: 'rgba(255,59,48,0.1)', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>Clear Date</button>
                  </div>
                )}
                {editingField.field === 'assigneeId' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <select value={editingField.value} onChange={e => setEditingField({...editingField, value: e.target.value})} style={{ padding: '16px', borderRadius: 12, border: '1px solid #E3E3E8', background: '#F2F2F7', fontSize: 16, outline: 'none' }}>
                      <option value="">Unassigned</option>
                      {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            </div>
          </>, document.body
        )}

        {/* ── Floating "+ Give Work" Thumb Button ─────────── */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('open-give-work'))}
          style={{
            position: 'fixed',
            right: '14px',
            bottom: 'calc(76px + env(safe-area-inset-bottom))',
            height: '44px',
            padding: '0 16px',
            borderRadius: '999px',
            border: 'none',
            background: 'linear-gradient(135deg, #0066CC, #0052A3)',
            color: '#FFFFFF',
            fontSize: '13.5px',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            boxShadow: '0 8px 22px rgba(0,102,204,0.34)',
            zIndex: 850,
            cursor: 'pointer',
          }}
        >
          <Plus size={17} /> Give Work
        </button>

        {/* ── Task Detail Bottom Sheet ────────────── */}
        {mobileDetail && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setMobileDetail(null)} style={{position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 10064}} />
            <div className="mob-sheet" style={{position: 'fixed', bottom: 0, left: 0, width: '100%', maxHeight: '86dvh', zIndex: 10065}}>
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => setMobileDetail(null)}>Cancel</button>
                <span className="mob-sheet__title">Task Detail</span>
                <div style={{ minWidth:60 }} />
              </div>
              <div className="mob-sheet__body">
                {/* Title + badges */}
                <div style={{ padding:'16px 16px 0' }}>
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:8 }}>
                    {mobileDetail.priority && (
                      <span className={`mob-pill ${prioClass(mobileDetail.priority)}`}>{mobileDetail.priority}</span>
                    )}
                    <span className={`mob-pill ${pillClass(mobileDetail.status)}`}>{mobileDetail.status || 'To Do'}</span>
                    {(() => {
                      const u = getDueUrgency(mobileDetail.dueDate, mobileDetail.status === 'Done');
                      return u ? <span className={`eb-tag ${u.cls}`} style={{ fontSize: 12, padding: '4px 10px' }}><Clock size={11} /> {u.label} ({mobileDetail.dueDate})</span> : null;
                    })()}
                  </div>
                  {/* Quick Status Switcher */}
                  <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                    {['To Do', 'In Progress', 'Done'].map(st => {
                      const active = (mobileDetail.status || 'To Do') === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), { status: st });
                            setMobileDetail({ ...mobileDetail, status: st });
                            showMobileToast(`Status updated to ${st}`);
                          }}
                          style={{
                            flex: 1, padding: '7px 8px', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                            border: active ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.08)',
                            background: active ? 'rgba(0,102,204,0.1)' : '#F8FAFC',
                            color: active ? '#0066CC' : '#475569'
                          }}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                  {isAdmin ? (
                    <input 
                      value={mobileDetail.customName ?? mobileDetail.taskName ?? getTaskDisplayTitle(mobileDetail)}
                      onChange={e => setMobileDetail({...mobileDetail, customName: e.target.value})}
                      onBlur={async e => {
                        const val = e.target.value.trim();
                        if (val) {
                          if (mobileDetail.type === 'service_task' || mobileDetail.type === 'workflow_task') {
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), { customName: val });
                          } else {
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), { taskName: val });
                          }
                        }
                      }}
                      style={{ margin:'0 0 4px', fontSize:22, fontWeight:700, color:'#000', letterSpacing:'-0.02em', lineHeight:1.2, width: '100%', border: 'none', background: 'transparent', outline: 'none', padding: 0 }}
                      placeholder="Task Name"
                    />
                  ) : (
                    <h2 style={{ margin:'0 0 4px', fontSize:22, fontWeight:700, color:'#000', letterSpacing:'-0.02em', lineHeight:1.2 }}>
                      {getTaskDisplayTitle(mobileDetail)}
                    </h2>
                  )}
                  <div style={{ margin:'0 0 12px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    {mobileDetail.clientId && (
                      <span style={{ color: '#007AFF', fontSize: 13, fontWeight: 600 }}>{getClientName(mobileDetail)}</span>
                    )}
                    {getAssignee(mobileDetail) && (
                      <span style={{ fontSize: 13, color: '#8E8E93' }}>• {getAssignee(mobileDetail).name}</span>
                    )}
                  </div>
                  {(() => {
                    const audit = getAssignmentAudit(mobileDetail);
                    return (
                      <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 12, background: '#F8FAFC', border: '1px solid rgba(15,23,42,0.06)', fontSize: 12, color: '#334155', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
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

                {/* Description */}
                {mobileDetail.description && (
                  <>
                    <p className="mob-sec-hdr" style={{ paddingTop:0 }}>Instructions</p>
                    <div className="mob-group" style={{ marginBottom:0 }}>
                      <div style={{ padding:'14px 16px', fontSize:15, lineHeight:1.5, color:'#000' }}>
                        {mobileDetail.description}
                      </div>
                    </div>
                  </>
                )}

                {/* Mobile Checklist */}
                {(mobileDetail.checklist?.length > 0 || isAdmin || mobileDetail.assigneeId === currentUser?.uid) && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: 16 }}>
                      <p className="mob-sec-hdr" style={{ paddingTop: mobileDetail.description ? 12 : 0 }}>Checklist</p>
                      {mobileDetail.checklist?.length > 0 && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#059669' }}>
                          {mobileDetail.checklist.filter(c => c.isDone).length}/{mobileDetail.checklist.length} done
                        </span>
                      )}
                    </div>
                    {mobileDetail.checklist?.length > 0 && (
                      <div style={{ margin: '0 16px 8px', height: 5, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.round((mobileDetail.checklist.filter(c => c.isDone).length / mobileDetail.checklist.length) * 100)}%`, height: '100%', background: '#10B981', transition: 'width 0.2s ease' }} />
                      </div>
                    )}
                    <div className="mob-group" style={{ marginBottom: 0 }}>
                      {(mobileDetail.checklist || []).map((item, idx) => (
                        <div key={idx} className="mob-form-row" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <input type="checkbox" checked={item.isDone} onChange={async () => {
                            const newChecklist = [...(mobileDetail.checklist || [])];
                            newChecklist[idx].isDone = !newChecklist[idx].isDone;
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), { checklist: newChecklist });
                            setMobileDetail({...mobileDetail, checklist: newChecklist});
                          }} style={{ width: 22, height: 22, cursor: 'pointer' }} />
                          <span style={{ flex: 1, fontSize: 16, color: item.isDone ? '#8E8E93' : '#000', textDecoration: item.isDone ? 'line-through' : 'none' }}>
                            {item.text}
                          </span>
                          {isAdmin && (
                            <button onClick={async () => {
                              const newChecklist = mobileDetail.checklist.filter((_, i) => i !== idx);
                              await updateDoc(doc(db, 'tasks', mobileDetail.id), { checklist: newChecklist });
                              setMobileDetail({...mobileDetail, checklist: newChecklist});
                            }} style={{ background: 'none', border: 'none', color: '#FF3B30', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <X size={18} />
                            </button>
                          )}
                        </div>
                      ))}
                      {(isAdmin || mobileDetail.assigneeId === currentUser?.uid) && (
                        <div className="mob-form-row" style={{ padding: '8px 16px', borderBottom: 'none', display: 'flex', gap: '8px' }}>
                          <input type="text" placeholder="Add checklist item..." value={taskChecklistForm} onChange={e => setTaskChecklistForm(e.target.value)} onKeyDown={async e => {
                            if (e.key === 'Enter' && taskChecklistForm.trim()) {
                              const newChecklist = [...(mobileDetail.checklist || []), { text: taskChecklistForm, isDone: false }];
                              await updateDoc(doc(db, 'tasks', mobileDetail.id), { checklist: newChecklist });
                              setMobileDetail({...mobileDetail, checklist: newChecklist});
                              setTaskChecklistForm('');
                            }
                          }} style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 16 }} />
                          <button onClick={async () => {
                            if (!taskChecklistForm.trim()) return;
                            const newChecklist = [...(mobileDetail.checklist || []), { text: taskChecklistForm, isDone: false }];
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), { checklist: newChecklist });
                            setMobileDetail({...mobileDetail, checklist: newChecklist});
                            setTaskChecklistForm('');
                          }} style={{ background: '#007AFF', color: 'white', border: 'none', borderRadius: 8, padding: '6px 12px', fontWeight: 600, fontSize: 14 }}>Add</button>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Submitted Drive / Work Link (1-tap open, zero copy-paste needed!) */}
                {getTaskLink(mobileDetail) && (
                  <div style={{ padding: '14px 16px 0' }}>
                    <button
                      type="button"
                      onClick={() => openWorkLink(getTaskLink(mobileDetail))}
                      style={{ width: '100%', padding: '12px 14px', borderRadius: 12, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Link2 size={15} /> Open Submitted Drive / Work Link</span>
                      <ExternalLink size={15} />
                    </button>
                  </div>
                )}

                {getTaskSubmittedNotes(mobileDetail) && isDoneTask(mobileDetail) && (
                  <>
                    <p className="mob-sec-hdr">Submitted Notes</p>
                    <div className="mob-group" style={{ marginBottom: 0 }}>
                      <div style={{ padding: '12px 16px', fontSize: 14.5, lineHeight: 1.5, color: '#0F172A' }}>
                        {getTaskSubmittedNotes(mobileDetail)}
                      </div>
                    </div>
                  </>
                )}

                {/* Returned for Redo Warning */}
                {mobileDetail.reopenReason && !isDoneTask(mobileDetail) && (
                  <div style={{ margin: '12px 16px 0', padding: '10px 12px', borderRadius: 12, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#B45309', fontSize: 13, fontWeight: 700 }}>
                    ↺ Returned for Redo: {mobileDetail.reopenReason}
                  </div>
                )}

                {/* Notes + Drive Link for submitting work (always works even when overdue!) */}
                {!isDoneTask(mobileDetail) && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px 6px' }}>
                      <p className="mob-sec-hdr" style={{ padding: 0, margin: 0 }}>Google Drive / Work Link</p>
                      <button
                        type="button"
                        onClick={() => openWorkLink('https://drive.google.com')}
                        style={{ background: '#EFF6FF', color: '#0066CC', border: 'none', borderRadius: 8, padding: '5px 10px', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                      >
                        <ExternalLink size={12} /> Open Drive
                      </button>
                    </div>
                    <div className="mob-form-group" style={{ marginBottom: 6 }}>
                      <div className="mob-form-row" style={{ padding:'11px 14px' }}>
                        <input className="mob-form-input" type="url" placeholder="Paste Google Drive or deliverable link…"
                          value={mobileLink} onChange={e => setMobileLink(e.target.value)}
                          style={{ border:'none', outline:'none', background:'transparent', fontSize:15, flex:1 }} />
                      </div>
                    </div>
                    {mobileLink.trim() && (
                      <div style={{ padding: '0 16px 6px' }}>
                        <button
                          type="button"
                          onClick={() => openWorkLink(mobileLink)}
                          style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Link2 size={13} /> Test Click Link</span>
                          <ExternalLink size={13} />
                        </button>
                      </div>
                    )}
                    <p className="mob-sec-hdr">Completion Notes</p>
                    <div className="mob-form-group" style={{ padding: '8px' }}>
                      <AutoGrowTextarea
                        minHeight={64}
                        maxHeight={160}
                        placeholder="Add short note about your completed work…"
                        value={mobileNotes}
                        onChange={e => setMobileNotes(e.target.value)}
                        style={{ border: 'none', padding: '6px 8px', fontSize: '14.5px' }}
                      />
                    </div>
                  </>
                )}

                {/* Admin Assign / Reassign */}
                {canSeeAllTasks && (
                  <>
                    <p className="mob-sec-hdr">Assigned Teammate</p>
                    <div className="mob-form-group" style={{ marginBottom:0 }}>
                      <div className="mob-form-row">
                        <span className="mob-form-label">Team Member</span>
                        <select className="mob-form-select"
                          value={mobileDetail.assigneeId || ''}
                          onChange={async e => {
                            const val = e.target.value;
                            await updateDoc(doc(db, 'tasks', mobileDetail.id), {
                              assigneeId: val || null,
                              status: isDoneTask(mobileDetail) ? mobileDetail.status : (val ? 'Pending' : 'To Do'),
                            });
                            setMobileDetail({ ...mobileDetail, assigneeId: val || null });
                            showMobileToast('Assignee updated');
                          }}>
                          <option value="">— Unassigned —</option>
                          {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {/* Admin Return for Redo + Remind + Delete */}
                {canSeeAllTasks && (
                  <>
                    <p className="mob-sec-hdr" style={{ paddingTop: 14 }}>Return for Redo / Admin Actions</p>
                    <div style={{ margin: '0 16px', background: '#FFFFFF', borderRadius: 14, padding: 12, border: '1px solid rgba(15,23,42,0.07)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <AutoGrowTextarea
                        minHeight={44}
                        maxHeight={110}
                        value={redoReason}
                        onChange={(e) => setRedoReason(e.target.value)}
                        placeholder="Need revision or client change? Write reason to return for redo..."
                        style={{ fontSize: '13px', padding: '8px 10px', borderRadius: 10, border: '1px solid #E2E8F0', background: '#F8FAFC' }}
                      />
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={handleReturnForRedo}
                          style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: 'none', background: '#FFFBEB', color: '#B45309', fontSize: 12.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
                        >
                          <RotateCcw size={14} /> Return for Redo
                        </button>
                        {!isDoneTask(mobileDetail) && mobileDetail.assigneeId && mobileDetail.assigneeId !== currentUser?.uid && (
                          <button
                            type="button"
                            onClick={() => { sendReminder(mobileDetail); setMobileDetail(null); }}
                            style={{ padding: '10px 12px', borderRadius: 10, border: 'none', background: '#F3E5F5', color: '#7B1FA2', fontSize: 12.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                          >
                            <Bell size={14} /> Remind
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={handleDeleteSingleTask}
                            style={{ padding: '10px 12px', borderRadius: 10, border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: 12.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}

                <div className="mob-spacer-lg" />
              </div>

              {/* Sheet Footer */}
              <div className="mob-sheet__footer" style={{ position: 'sticky', bottom: 0, background: '#fff', borderTop: '1px solid #E3E3E8', zIndex: 10, paddingBottom: 'calc(14px + env(safe-area-inset-bottom))' }}>
                {!isDoneTask(mobileDetail) && (mobileDetail.assigneeId === currentUser?.uid || canSeeAllTasks) ? (
                  <button className="mob-btn mob-btn--green" onClick={handleMobileSubmit}>
                    <CheckCircle size={20} /> Submit Work &amp; Mark Done
                  </button>
                ) : (
                  <button className="mob-btn mob-btn--ghost" onClick={() => setMobileDetail(null)}>
                    Close
                  </button>
                )}
              </div>
            </div>
          </>,
          document.body
        )}

        {/* ── Create Task Bottom Sheet (Admin) ─────── */}
        {isAdmin && mobileCreateOpen && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setMobileCreateOpen(false)} style={{position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 999}} />
            <div className="mob-sheet" style={{position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 1000}}>
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => setMobileCreateOpen(false)}>Cancel</button>
                <span className="mob-sheet__title">New Task</span>
                <button className="mob-sheet__confirm" onClick={async e => { await handleCreateTask(e); setMobileCreateOpen(false); }}>Create</button>
              </div>
              <div className="mob-sheet__body">
                <p className="mob-sec-hdr" style={{ paddingTop:12 }}>Task Info</p>
                <div className="mob-form-group">
                  <div className="mob-form-row" style={{ padding:'12px 16px' }}>
                    <input className="mob-form-input" placeholder="Task name *" required
                      value={newTaskForm.taskName} onChange={e => setNewTaskForm({...newTaskForm, taskName:e.target.value})}
                      style={{ border:'none', outline:'none', background:'transparent', fontSize:17, flex:1 }} />
                  </div>
                  <div className="mob-form-row">
                    <span className="mob-form-label">Assign to</span>
                    <select className="mob-form-select" value={newTaskForm.assigneeId}
                      onChange={e => setNewTaskForm({...newTaskForm, assigneeId:e.target.value})}>
                      <option value="">Unassigned</option>
                      {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                  <div className="mob-form-row">
                    <span className="mob-form-label">Priority</span>
                    <select className="mob-form-select" value={newTaskForm.priority}
                      onChange={e => setNewTaskForm({...newTaskForm, priority:e.target.value})}>
                      <option value="">None</option>
                      <option value="High">🔴 High</option>
                      <option value="Medium">🟡 Medium</option>
                      <option value="Low">🟢 Low</option>
                    </select>
                  </div>
                  <div className="mob-form-row">
                    <span className="mob-form-label">Due Date</span>
                    <input type="date" className="mob-form-select"
                      value={newTaskForm.dueDate} onChange={e => setNewTaskForm({...newTaskForm, dueDate:e.target.value})} />
                  </div>
                  <div className="mob-form-row" style={{ borderBottom:'none' }}>
                    <span className="mob-form-label">Client</span>
                    <select className="mob-form-select" value={newTaskForm.clientId}
                      onChange={e => setNewTaskForm({...newTaskForm, clientId:e.target.value})}>
                      <option value="">Internal / No Client</option>
                      {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="mob-spacer-lg" />
              </div>
              <div className="mob-sheet__footer" style={{ position: 'sticky', bottom: 0, background: '#fff', borderTop: '1px solid #E3E3E8', zIndex: 10 }}>
                <button className="mob-btn mob-btn--blue"
                  disabled={!newTaskForm.taskName}
                  onClick={async e => { await handleCreateTask(e); setMobileCreateOpen(false); }}>
                  <Plus size={20} /> Create Task
                </button>
              </div>
            </div>
          </>,
          document.body
        )}

        {/* ── Mobile Menu & Filters Bottom Sheet ───────────── */}
        {isMobileFilterOpen && createPortal(
          <>
            <div className="mob-overlay" onClick={() => setIsMobileFilterOpen(false)} style={{position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 9998}} />
            <div className="mob-sheet" style={{position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 9999}}>
              <div className="mob-sheet__nav">
                <button className="mob-sheet__cancel" onClick={() => {
                  setFilterClient(''); setFilterUser(''); setFilterPriority('');
                }}>Clear</button>
                <span className="mob-sheet__title">Menu & Filters</span>
                <button className="mob-sheet__confirm" onClick={() => setIsMobileFilterOpen(false)}>Done</button>
              </div>
              <div className="mob-sheet__body" style={{ padding: '16px', paddingBottom: '300px' }}>
                
                <p className="mob-sec-hdr" style={{ paddingTop: 0 }}>Views</p>
                <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '16px', scrollbarWidth: 'none' }}>
                  <button onClick={() => { setActiveEngineTab('Tasks'); setIsMobileFilterOpen(false); }} style={{ padding: '10px 20px', borderRadius: '12px', border: 'none', background: activeEngineTab === 'Tasks' ? '#007AFF' : '#E3E3E8', color: activeEngineTab === 'Tasks' ? 'white' : '#3C3C43', fontWeight: 600, flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><ListTodo size={16}/> Tasks</button>
                  <button onClick={() => { setActiveEngineTab('Team Status'); setIsMobileFilterOpen(false); }} style={{ padding: '10px 20px', borderRadius: '12px', border: 'none', background: activeEngineTab === 'Team Status' ? '#007AFF' : '#E3E3E8', color: activeEngineTab === 'Team Status' ? 'white' : '#3C3C43', fontWeight: 600, flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><UsersIcon size={16}/> Team Status</button>
                  <button onClick={() => { setActiveEngineTab('Client Services'); setIsMobileFilterOpen(false); }} style={{ padding: '10px 20px', borderRadius: '12px', border: 'none', background: activeEngineTab === 'Client Services' ? '#007AFF' : '#E3E3E8', color: activeEngineTab === 'Client Services' ? 'white' : '#3C3C43', fontWeight: 600, flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><Briefcase size={16}/> Services</button>
                </div>

                <p className="mob-sec-hdr">Filters</p>
                <div className="mob-form-group">
                  <div className="mob-form-row">
                    <span className="mob-form-label">Client</span>
                    <select className="mob-form-select" value={filterClient} onChange={e => setFilterClient(e.target.value)}>
                      <option value="">All Clients</option>
                      {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="mob-form-row">
                    <span className="mob-form-label">Assignee</span>
                    <select className="mob-form-select" value={filterUser} onChange={e => setFilterUser(e.target.value)}>
                      <option value="">All Assignees</option>
                      {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                  <div className="mob-form-row" style={{ borderBottom: 'none' }}>
                    <span className="mob-form-label">Priority</span>
                    <select className="mob-form-select" value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
                      <option value="">All Priorities</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                </div>

              </div>
            </div>
          </>,
          document.body
        )}


      </div>
    );
  }


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* HEADER & VIEW TOGGLE (Desktop Only) */}
      {!isMobile && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '26px', fontWeight: 800, margin: 0, color: 'var(--color-ocean-blue)', letterSpacing: '-0.5px' }}>EvoBoard Engine</h2>
            <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0 0', fontSize: '14px' }}>Advanced Task & Team Operations Center.</p>
          </div>
          <div style={{ display: 'flex', gap: '12px' }}>
             <div style={{ display: 'flex', background: 'var(--bg-matte)', borderRadius: '12px', padding: '4px', boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.05)' }}>
                <button onClick={() => setActiveEngineTab('Tasks')} style={{ background: activeEngineTab === 'Tasks' ? 'white' : 'transparent', color: activeEngineTab === 'Tasks' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Tasks' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><ListTodo size={16}/> Tasks</button>
                <button onClick={() => setActiveEngineTab('Team Status')} style={{ background: activeEngineTab === 'Team Status' ? 'white' : 'transparent', color: activeEngineTab === 'Team Status' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Team Status' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><UsersIcon size={16}/> Team Status</button>
                <button onClick={() => setActiveEngineTab('Client Services')} style={{ background: activeEngineTab === 'Client Services' ? 'white' : 'transparent', color: activeEngineTab === 'Client Services' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Client Services' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><Briefcase size={16}/> Services</button>
             </div>
             <button onClick={() => window.dispatchEvent(new CustomEvent('open-give-work'))} style={{ background: 'var(--color-ocean-blue)', color: 'white', border: 'none', padding: '10px 24px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 15px rgba(0,102,204,0.3)', transition: 'transform 0.1s' }} onMouseDown={e=>e.currentTarget.style.transform='scale(0.95)'} onMouseUp={e=>e.currentTarget.style.transform='scale(1)'}><Plus size={18}/> Give Work</button>
          </div>
        </div>
      )}

      {activeEngineTab === 'Tasks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* SEARCH & FILTERS */}
          <div className="matte-3d" style={{ padding: '16px 20px', borderRadius: '16px', display: 'flex', gap: '16px', alignItems: 'center', background: 'white', flexWrap: 'wrap', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-matte)', padding: '10px 16px', borderRadius: '12px', flex: 1, minWidth: '250px' }}>
              <Search size={18} color="var(--text-secondary)" style={{ marginRight: '10px' }} />
              <input type="text" placeholder="Search thousands of tasks by name..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '14px', width: '100%', fontWeight: 500 }} />
            </div>
            <div style={{ width: '1px', height: '30px', background: 'var(--glass-border)' }}></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)', fontWeight: 600 }}><Filter size={16}/></div>
            <select value={filterClient} onChange={(e) => setFilterClient(e.target.value)} className="matte-3d-inset" style={{ padding: '10px 16px', border: 'none', borderRadius: '10px', fontSize: '13px', outline: 'none', fontWeight: 500, color: 'var(--text-primary)' }}>
              <option value="">All Clients</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={filterUser} onChange={(e) => setFilterUser(e.target.value)} className="matte-3d-inset" style={{ padding: '10px 16px', border: 'none', borderRadius: '10px', fontSize: '13px', outline: 'none', fontWeight: 500, color: 'var(--text-primary)' }}>
              <option value="">All Assignees</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <select value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} className="matte-3d-inset" style={{ padding: '10px 16px', border: 'none', borderRadius: '10px', fontSize: '13px', outline: 'none', fontWeight: 500, color: 'var(--text-primary)' }}>
              <option value="">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {/* STATUS TABS */}
          <div style={{ display: 'flex', gap: '12px', overflowX: 'auto', paddingBottom: '4px', flexShrink: 0 }}>
            {['Total', 'Unassigned', 'Assigned', 'Done', 'Missed'].map(tab => (
              <button key={tab} onClick={() => setActiveStatusTab(tab)} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: activeStatusTab === tab ? 'var(--color-ocean-blue)' : 'white', color: activeStatusTab === tab ? 'white' : 'var(--text-secondary)', border: `1px solid ${activeStatusTab === tab ? 'transparent' : 'var(--glass-border)'}`, padding: '10px 24px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: activeStatusTab === tab ? '0 4px 12px rgba(0,102,204,0.2)' : 'none', transition: 'all 0.2s' }}>
                {tab}
                <span style={{ background: activeStatusTab === tab ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.05)', color: activeStatusTab === tab ? 'white' : 'var(--text-primary)', padding: '2px 8px', borderRadius: '20px', fontSize: '11px', fontWeight: 800 }}>
                  {tabCounts[tab]}
                </span>
              </button>
            ))}
          </div>

          {/* MULTI-SELECT ACTION BAR */}
          {selectedTaskIds.length > 0 && (
            <div style={{ padding: '12px 20px', background: 'var(--color-ocean-blue)', color: 'white', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', animation: 'slideDown 0.3s ease', marginBottom: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontWeight: 700, fontSize: '15px' }}>{selectedTaskIds.length} Tasks Selected</span>
                <button onClick={() => setSelectedTaskIds([])} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: '50%', width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e=>e.currentTarget.style.background='rgba(255,255,255,0.3)'} onMouseOut={e=>e.currentTarget.style.background='rgba(255,255,255,0.2)'} title="Clear Selection"><X size={16}/></button>
              </div>
              <div style={{ width: '1px', height: '24px', background: 'rgba(255,255,255,0.3)' }}></div>
              <div style={{ display: 'flex', gap: '12px', flex: 1, flexWrap: 'wrap' }}>
                <select value={bulkAssignUser} onChange={e => setBulkAssignUser(e.target.value)} style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'rgba(255,255,255,0.15)', color: 'white', outline: 'none', fontSize: '13px', fontWeight: 500 }}>
                  <option value="" style={{color: 'black'}}>Assign to...</option>
                  <option value="UNASSIGN" style={{color: 'black', fontStyle: 'italic'}}>-- Unassign --</option>
                  {users.map(u => <option key={u.id} value={u.id} style={{color: 'black'}}>{u.name}</option>)}
                </select>
                <select value={bulkAssignPriority} onChange={e => setBulkAssignPriority(e.target.value)} style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'rgba(255,255,255,0.15)', color: 'white', outline: 'none', fontSize: '13px', fontWeight: 500 }}>
                  <option value="" style={{color: 'black'}}>Set Priority...</option>
                  <option value="High" style={{color: 'black'}}>High</option>
                  <option value="Medium" style={{color: 'black'}}>Medium</option>
                  <option value="Low" style={{color: 'black'}}>Low</option>
                </select>
                <select value={bulkAssignStatus} onChange={e => setBulkAssignStatus(e.target.value)} style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'rgba(255,255,255,0.15)', color: 'white', outline: 'none', fontSize: '13px', fontWeight: 500 }}>
                  <option value="" style={{color: 'black'}}>Set Status...</option>
                  <option value="To Do" style={{color: 'black'}}>To Do</option>
                  <option value="Pending" style={{color: 'black'}}>Pending</option>
                  <option value="In Progress" style={{color: 'black'}}>In Progress</option>
                  <option value="Done" style={{color: 'black'}}>Done</option>
                </select>
                <input type="date" value={bulkAssignDueDate} onChange={e => setBulkAssignDueDate(e.target.value)} style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'rgba(255,255,255,0.15)', color: 'white', outline: 'none', fontSize: '13px', fontWeight: 500 }} />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={handleBulkAssign} disabled={loading} style={{ background: 'white', color: 'var(--color-ocean-blue)', border: 'none', padding: '10px 24px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>Apply Actions</button>
                <button onClick={handleBulkDelete} disabled={loading} style={{ background: '#ef4444', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 12px rgba(239,68,68,0.3)', display: 'flex', alignItems: 'center', gap: '6px' }}><Trash2 size={16}/> Delete</button>
              </div>
            </div>
          )}

          {/* ADVANCED DATA TABLE */}
          <div className="matte-3d-inset" style={{ borderRadius: '24px', background: 'white', border: '1px solid var(--glass-border)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
              <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 10, boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                <tr>
                  <th style={{ padding: '10px 14px', textAlign: 'left', borderBottom: '1px solid var(--glass-border)', width: '40px' }}>
                    <input type="checkbox" checked={selectedTaskIds.length === filteredAndSortedTasks.length && filteredAndSortedTasks.length > 0} onChange={toggleSelectAll} style={{ width: '16px', height: '16px', cursor: 'pointer' }}/>
                  </th>
                  <th style={{ padding: '10px 14px', textAlign: 'left', borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', width: '50px' }}>#</th>
                  {[
                    { key: 'taskName', label: 'TASK DETAILS' },
                    { key: 'clientId', label: 'CLIENT' },
                    { key: 'assigneeId', label: 'ASSIGNEE & STATUS' },
                    { key: 'priority', label: 'PRIORITY' },
                    { key: 'dueDate', label: 'DUE DATE' },
                  ].map(col => (
                    <th key={col.key} onClick={() => handleSort(col.key)} style={{ padding: '10px 14px', textAlign: 'left', borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', cursor: 'pointer', userSelect: 'none' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {col.label}
                        {sortConfig.key === col.key && (sortConfig.direction === 'asc' ? <ArrowUp size={14}/> : <ArrowDown size={14}/>)}
                      </div>
                    </th>
                  ))}
                  <th style={{ padding: '10px 14px', textAlign: 'right', borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {paginatedTasks.map((task, idx) => {
                  const assignee = getAssignee(task);
                  return (
                    <tr key={task.id} id={`task-row-${task.id}`} className={blinkingTaskId === task.id ? 'blink-highlight' : ''} style={{ borderBottom: '1px solid var(--glass-border)', background: selectedTaskIds.includes(task.id) ? 'rgba(0,102,204,0.03)' : (task.status === 'Done' ? '#fafafa' : 'transparent'), transition: 'background 0.2s' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <input type="checkbox" checked={selectedTaskIds.includes(task.id)} onClick={(e) => toggleSelect(task.id, idx, e)} onChange={() => {}} style={{ width: '16px', height: '16px', cursor: 'pointer' }}/>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)' }}>{(currentPage - 1) * itemsPerPage + idx + 1}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span style={{ color: getStatusColor(task.status), fontSize: '16px', textShadow: `0 0 8px ${getStatusColor(task.status)}60` }}>●</span>
                          {editingField.id === task.id && editingField.field === 'title' ? (
                            <input 
                              type="text" 
                              autoFocus 
                              value={editingField.value} 
                              onChange={e => setEditingField({ ...editingField, value: e.target.value })}
                              onBlur={handleInlineSave}
                              onKeyDown={handleInlineKeyDown}
                              style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--color-ocean-blue)', outline: 'none', width: '250px', fontSize: '14px', fontWeight: 600, background: 'white' }}
                            />
                          ) : (
                            <span onClick={() => setEditingField({ id: task.id, field: 'title', value: getTaskDisplayTitle(task) })} style={{ fontWeight: 700, fontSize: '14px', textDecoration: task.status === 'Done' ? 'line-through' : 'none', color: task.status === 'Done' ? 'var(--text-secondary)' : 'var(--text-primary)', cursor: 'text', transition: 'color 0.2s', borderBottom: '1px dashed transparent' }} onMouseOver={e=>e.currentTarget.style.borderBottom='1px dashed var(--glass-border)'} onMouseOut={e=>e.currentTarget.style.borderBottom='1px dashed transparent'} title="Click to edit name">
                              {getTaskDisplayTitle(task)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        <span style={{ background: 'rgba(0,0,0,0.04)', padding: '4px 10px', borderRadius: '8px' }}>{getClientName(task)}</span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {/* Inline Re-assign */}
                          <select value={task.assigneeId || ''} onChange={(e) => handleInlineReassign(task, e.target.value)} style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--glass-border)', fontSize: '12px', background: 'transparent', fontWeight: 600, outline: 'none', width: '140px', color: 'var(--text-primary)' }}>
                            <option value="">Unassigned</option>
                            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                          </select>
                          <select value={task.status} onChange={(e) => updateTaskStatus(task, e.target.value)} style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--glass-border)', fontSize: '12px', background: 'transparent', color: getStatusColor(task.status), fontWeight: 700, outline: 'none', width: '140px' }}>
                             <option value="To Do">To Do</option>
                             <option value="Pending">Pending</option>
                             <option value="In Progress">In Progress</option>
                             <option value="Done">Done</option>
                             <option value="Late Submit">Late Submit</option>
                             <option value="Missed">Missed</option>
                          </select>
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '12px' }}>
                        {editingField.id === task.id && editingField.field === 'priority' ? (
                          <select 
                            autoFocus 
                            value={editingField.value} 
                            onChange={e => setEditingField({ ...editingField, value: e.target.value })}
                            onBlur={handleInlineSave}
                            onKeyDown={handleInlineKeyDown}
                            style={{ padding: '4px', borderRadius: '6px', border: '1px solid var(--color-ocean-blue)', outline: 'none', fontSize: '12px' }}
                          >
                            <option value="">None</option>
                            <option value="High">High</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                          </select>
                        ) : (
                          <span onClick={() => setEditingField({ id: task.id, field: 'priority', value: task.priority || '' })} style={{ padding: '4px 10px', borderRadius: '8px', background: task.priority === 'High' ? 'rgba(239,68,68,0.1)' : task.priority === 'Medium' ? 'rgba(245,158,11,0.1)' : task.priority ? 'rgba(16,185,129,0.1)' : 'transparent', color: task.priority === 'High' ? '#ef4444' : task.priority === 'Medium' ? '#f59e0b' : task.priority ? '#10b981' : 'var(--text-secondary)', fontWeight: 700, display: 'inline-block', cursor: 'pointer', border: '1px dashed transparent', minWidth: '40px', textAlign: 'center' }} onMouseOver={e=>e.currentTarget.style.border='1px dashed var(--glass-border)'} onMouseOut={e=>e.currentTarget.style.border='1px dashed transparent'} title="Click to edit priority">
                            {task.priority || '-'}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {editingField.id === task.id && editingField.field === 'dueDate' ? (
                          <input 
                            type="date"
                            autoFocus 
                            value={editingField.value} 
                            onChange={e => setEditingField({ ...editingField, value: e.target.value })}
                            onBlur={handleInlineSave}
                            onKeyDown={handleInlineKeyDown}
                            style={{ padding: '4px', borderRadius: '6px', border: '1px solid var(--color-ocean-blue)', outline: 'none', fontSize: '12px' }}
                          />
                        ) : (
                          <div onClick={() => setEditingField({ id: task.id, field: 'dueDate', value: task.dueDate || '' })} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', padding: '4px 8px', border: '1px dashed transparent', borderRadius: '6px', transition: 'all 0.2s' }} onMouseOver={e=>e.currentTarget.style.border='1px dashed var(--glass-border)'} onMouseOut={e=>e.currentTarget.style.border='1px dashed transparent'} title="Click to edit due date">
                            {task.dueDate ? <><Calendar size={12} color="var(--text-secondary)"/>{task.dueDate}</> : <span style={{color:'var(--color-ocean-blue)', fontWeight: 600, background: 'rgba(11,87,208,0.05)', padding: '4px 8px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '4px'}}><Calendar size={12}/> Set Date</span>}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center' }}>
                          {isAdmin && task.assigneeId && task.assigneeId !== currentUser?.uid && task.status !== 'Done' && (
                            <button onClick={(e) => { e.stopPropagation(); sendNotification({ title: 'Task Reminder', body: `Reminder for task: ${getTaskDisplayTitle(task)}`, module: 'evoboard', targetUid: task.assigneeId, type: 'reminder', reminderFor: task.id }); }} style={{ padding: '5px 10px', fontSize: '12px', background: 'rgba(123, 31, 162, 0.08)', border: '1px solid rgba(123, 31, 162, 0.2)', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, color: '#7b1fa2', transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: '4px' }} title="Send Reminder"><Clock size={12}/> Remind</button>
                          )}
                          <button id={`open-task-${task.id}`} onClick={() => { setActiveTask(task); setIsTaskModalOpen(true); }} style={{ padding: '6px 12px', fontSize: '12px', background: 'var(--bg-matte)', border: '1px solid var(--glass-border)', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, color: 'var(--color-ocean-blue)', transition: 'all 0.2s' }} onMouseOver={e=>e.currentTarget.style.background='rgba(0,102,204,0.1)'} onMouseOut={e=>e.currentTarget.style.background='var(--bg-matte)'}>Open</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredAndSortedTasks.length === 0 && (
                  <tr>
                    <td colSpan="8" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      <CheckCircle size={48} color="var(--glass-border)" style={{ marginBottom: '16px' }} />
                      <div style={{ fontSize: '16px', fontWeight: 600 }}>No tasks found matching your filters.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* PAGINATION CONTROLS */}
          {filteredAndSortedTasks.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalItems={filteredAndSortedTasks.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
            />
          )}
        </div>
      )}

      {/* TEAM STATUS VIEW */}
      {/* On mobile when viewing Team Status or Client Services, keep the clean section switcher visible */}
      {isMobile && renderSectionSwitcher()}

      {activeEngineTab === 'Team Status' && (() => {
        const paginatedUsers = users.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {isMobile ? (
              <div className="mob-page" style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingBottom: 120 }}>
                <div className="evo-seg-bar" style={{ marginTop: 6, marginBottom: 4 }}>
                  {['Tasks', 'Team Status', 'Client Services'].map(v => (
                    <button
                      key={v}
                      type="button"
                      className={`evo-seg-btn ${activeEngineTab === v ? 'active' : ''}`}
                      onClick={() => { setActiveEngineTab(v); setCurrentPage(1); }}
                    >
                      {v === 'Team Status' ? 'Team' : v === 'Client Services' ? 'Services' : 'Tasks'}
                    </button>
                  ))}
                </div>
                <div className="evo-mob-search-row" style={{ paddingTop: 0, paddingBottom: 2 }}>
                  <div className="evo-mob-search-box">
                    <Search size={16} color="#94A3B8" />
                    <input type="text" placeholder="Search team members…" value={teamSearch} onChange={e => setTeamSearch(e.target.value)} />
                    {teamSearch && (
                      <button type="button" onClick={() => setTeamSearch('')} style={{ border: 'none', background: '#E2E8F0', color: '#475569', width: 20, height: 20, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0 16px' }}>
                {users.filter(u => !teamSearch || (u.name || '').toLowerCase().includes(teamSearch.toLowerCase())).length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No team members found.</div>
                ) : (
                  users.filter(u => !teamSearch || (u.name || '').toLowerCase().includes(teamSearch.toLowerCase())).map(user => {
                    const userTasks = tasks.filter(t => t.assigneeId === user.id);
                    const pending = userTasks.filter(t => ['To Do', 'Pending', 'In Progress'].includes(t.status)).length;
                    const done = userTasks.filter(t => t.status === 'Done').length;
                    const missed = userTasks.filter(t => ['Missed', 'Late Submit'].includes(t.status)).length;
                    const total = pending + done + missed;
                    const donePct = total > 0 ? Math.round((done / total) * 100) : 0;
                    return (
                      <div key={user.id} className="evo-mob-card" onClick={() => { setFilterUser(user.id); setActiveStatusTab('Assigned'); setActiveEngineTab('Tasks'); }} style={{ display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: 'var(--color-deep-orange)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, overflow: 'hidden', flexShrink: 0 }}>
                              {user.avatar ? <img src={user.avatar} style={{width:'100%', height:'100%', objectFit:'cover'}} alt=""/> : user.name.charAt(0)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '15px', color: '#0F172A' }}>{user.name}</div>
                              <div style={{ color: '#64748B', fontSize: '12.5px', fontWeight: 500 }}>{user.role || 'Team Member'} · {donePct}% rate</div>
                            </div>
                          </div>
                          <button type="button" onClick={(e) => { e.stopPropagation(); sendReminder(user.id); }} style={{ padding: '6px 12px', background: 'rgba(0,102,204,0.09)', border: 'none', color: '#0066CC', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', flexShrink: 0 }}>
                            <Bell size={13}/> Remind
                          </button>
                        </div>
                        <div style={{ height: 5, borderRadius: 999, background: '#F1F5F9', overflow: 'hidden' }}>
                          <div style={{ width: `${donePct}%`, height: '100%', background: '#10B981' }} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', background: '#F8FAFC', padding: '10px', borderRadius: '12px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>ACTIVE</span>
                            <span style={{ fontWeight: 800, color: '#D97706', fontSize: '15px' }}>{pending}</span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', borderLeft: '1px solid #E2E8F0', borderRight: '1px solid #E2E8F0' }}>
                            <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>DONE</span>
                            <span style={{ fontWeight: 800, color: '#059669', fontSize: '15px' }}>{done}</span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>MISSED</span>
                            <span style={{ fontWeight: 800, color: '#DC2626', fontSize: '15px' }}>{missed}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                </div>
                {/* ── Assignment & Audit Info Bottom Sheet ───────────── */}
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
                  const audit = getAssignmentAudit(auditTask);
                  return (
                    <div className="mob-form-group" style={{ marginBottom: 14 }}>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned To</span><span style={{ fontWeight: 700, color: '#0F172A' }}>{audit.assignedTo}</span></div>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned By</span><span style={{ fontWeight: 700, color: '#0066CC' }}>{audit.assignedBy}</span></div>
                      <div className="mob-form-row"><span className="mob-form-label">Assigned / Created</span><span style={{ fontWeight: 600, color: '#334155', fontSize: 13 }}>{audit.assignedWhen}</span></div>
                      <div className="mob-form-row" style={{ borderBottom: 'none' }}><span className="mob-form-label">Last Updated</span><span style={{ fontWeight: 600, color: '#334155', fontSize: 13 }}>{audit.updatedWhen}</span></div>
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

        {mobileToast && <div className="eb-toast">{mobileToast}</div>}
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="evo-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th>Pending</th>
                      <th>Done</th>
                      <th>Missed</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedUsers.length === 0 ? (
                      <tr><td colSpan="6" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No team members found.</td></tr>
                    ) : (
                      paginatedUsers.map(user => {
                        const userTasks = tasks.filter(t => t.assigneeId === user.id);
                        const pending = userTasks.filter(t => ['To Do', 'Pending', 'In Progress'].includes(t.status)).length;
                        const done = userTasks.filter(t => t.status === 'Done').length;
                        const missed = userTasks.filter(t => ['Missed', 'Late Submit'].includes(t.status)).length;
                        return (
                          <tr key={user.id}>
                            <td data-label="Member">
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: 'var(--color-deep-orange)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, overflow: 'hidden' }}>
                                  {user.avatar ? <img src={user.avatar} style={{width:'100%', height:'100%', objectFit:'cover'}} alt=""/> : user.name.charAt(0)}
                                </div>
                                <span style={{ fontWeight: 700 }}>{user.name}</span>
                              </div>
                            </td>
                            <td data-label="Role" style={{ color: 'var(--text-secondary)' }}>{user.role || 'Team Member'}</td>
                            <td data-label="Pending"><span style={{ fontWeight: 800, color: '#f59e0b' }}>{pending}</span></td>
                            <td data-label="Done"><span style={{ fontWeight: 800, color: '#10b981' }}>{done}</span></td>
                            <td data-label="Missed"><span style={{ fontWeight: 800, color: '#ef4444' }}>{missed}</span></td>
                            <td data-label="Action">
                              <button onClick={() => sendReminder(user.id)} style={{ padding: '6px 12px', background: 'transparent', border: '1px solid var(--color-ocean-blue)', color: 'var(--color-ocean-blue)', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', transition: 'all 0.2s' }} onMouseOver={e=>{e.currentTarget.style.background='var(--color-ocean-blue)';e.currentTarget.style.color='white';}} onMouseOut={e=>{e.currentTarget.style.background='transparent';e.currentTarget.style.color='var(--color-ocean-blue)';}}>
                                <Bell size={14}/> Reminder
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {users.length > 0 && (
              <Pagination currentPage={currentPage} totalItems={users.length} itemsPerPage={itemsPerPage} onPageChange={setCurrentPage} onItemsPerPageChange={setItemsPerPage} />
            )}
          </div>
        );
      })()}

      {/* SERVICES BOARD VIEW */}
      {activeEngineTab === 'Client Services' && (() => {
        const activeClients = clients.filter(c => c.status === 'Active');
        const paginatedClients = activeClients.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {isMobile ? (
              <div className="mob-page" style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingBottom: 120 }}>
                <div className="evo-seg-bar" style={{ marginTop: 6, marginBottom: 4 }}>
                  {['Tasks', 'Team Status', 'Client Services'].map(v => (
                    <button
                      key={v}
                      type="button"
                      className={`evo-seg-btn ${activeEngineTab === v ? 'active' : ''}`}
                      onClick={() => { setActiveEngineTab(v); setCurrentPage(1); }}
                    >
                      {v === 'Team Status' ? 'Team' : v === 'Client Services' ? 'Services' : 'Tasks'}
                    </button>
                  ))}
                </div>
                <div className="evo-mob-search-row" style={{ paddingTop: 0, paddingBottom: 2 }}>
                  <div className="evo-mob-search-box">
                    <Search size={16} color="#94A3B8" />
                    <input type="text" placeholder="Search clients or services…" value={serviceSearch} onChange={e => setServiceSearch(e.target.value)} />
                    {serviceSearch && (
                      <button type="button" onClick={() => setServiceSearch('')} style={{ border: 'none', background: '#E2E8F0', color: '#475569', width: 20, height: 20, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0 16px' }}>
                {activeClients.filter(c => !serviceSearch || (c.name || '').toLowerCase().includes(serviceSearch.toLowerCase())).length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No active clients found.</div>
                ) : (
                  activeClients.filter(c => !serviceSearch || (c.name || '').toLowerCase().includes(serviceSearch.toLowerCase())).map(client => {
                    const clientSvcs = allServices.filter(s => s.clientId === client.id).sort((a,b) => a.prioritySeq - b.prioritySeq);
                    return (
                      <div key={client.id} className="evo-mob-card" onClick={() => { setFilterClient(client.id); setActiveStatusTab('Assigned'); setActiveEngineTab('Tasks'); }} style={{ display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ fontWeight: 800, fontSize: '15.5px', color: '#0F172A' }}>{client.name}</div>
                          <span className="eb-tag eb-tag--client">{clientSvcs.length} services</span>
                        </div>
                        <div>
                          {clientSvcs.length === 0 ? (
                            <span style={{ color: '#94A3B8', fontSize: '13px' }}>No services assigned</span>
                          ) : (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                              {clientSvcs.map(svc => (
                                <div key={svc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', background: '#F8FAFC', padding: '7px 10px', borderRadius: '10px', border: '1px solid rgba(15,23,42,0.06)' }}>
                                  <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0066CC', background: 'rgba(0,102,204,0.1)', padding: '2px 6px', borderRadius: '5px' }}>#{svc.prioritySeq}</span>
                                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#1E293B' }}>{svc.name}</span>
                                  <span style={{ fontSize: '11.5px', color: '#EA580C', fontWeight: 800 }}>×{svc.quantity}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                </div>
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="evo-table">
                  <thead>
                    <tr>
                      <th>Client Name</th>
                      <th>Services / Packages</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedClients.length === 0 ? (
                      <tr><td colSpan="2" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No active clients found.</td></tr>
                    ) : (
                      paginatedClients.map(client => {
                        const clientSvcs = allServices.filter(s => s.clientId === client.id).sort((a,b) => a.prioritySeq - b.prioritySeq);
                        return (
                          <tr key={client.id}>
                            <td data-label="Client Name" style={{ fontWeight: 700, fontSize: '15px', color: 'var(--color-ocean-blue)', verticalAlign: 'top', width: '250px' }}>
                              {client.name}
                            </td>
                            <td data-label="Services / Packages">
                              {clientSvcs.length === 0 ? (
                                <span style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>No services assigned</span>
                              ) : (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                  {clientSvcs.map(svc => (
                                    <div key={svc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'var(--bg-matte)', padding: '6px 12px', borderRadius: '10px', border: '1px solid var(--glass-border)' }}>
                                      <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--color-ocean-blue)', background: 'rgba(0,102,204,0.1)', padding: '2px 6px', borderRadius: '4px' }}>#{svc.prioritySeq}</span>
                                      <span style={{ fontSize: '13px', fontWeight: 600 }}>{svc.name}</span>
                                      <span style={{ fontSize: '12px', color: 'var(--color-deep-orange)', fontWeight: 700 }}>x{svc.quantity}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {activeClients.length > 0 && (
              <Pagination currentPage={currentPage} totalItems={activeClients.length} itemsPerPage={itemsPerPage} onPageChange={setCurrentPage} onItemsPerPageChange={setItemsPerPage} />
            )}
          </div>
        );
      })()}

      {/* EXPANDED TASK DETAIL SIDE DRAWER */}
      <SideDrawer 
        isOpen={isTaskModalOpen && activeTask}
        onClose={() => { setIsTaskModalOpen(false); setActiveTask(null); }}
        title={<div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}><span style={{ color: getStatusColor(activeTask?.status), fontSize: '20px' }}>●</span> {activeTask ? getTaskDisplayTitle(activeTask) : ''}</div>}
        width="800px"
      >
        {activeTask && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div style={{ display: 'flex', gap: '16px', fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              <span style={{ background: 'var(--bg-matte)', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)' }}>Client: {getClientName(activeTask)}</span>
              {activeTask.priority && <span style={{ background: 'var(--bg-matte)', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--glass-border)' }}>Priority: {activeTask.priority}</span>}
              {activeTask.dueDate && <span style={{ background: 'rgba(239,68,68,0.1)', padding: '6px 12px', borderRadius: '8px', color: '#ef4444' }}>Due: {activeTask.dueDate}</span>}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px' }}>
              {/* Left Column: Details & Checklist */}
              <div style={{ flex: 1, minWidth: '350px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <h3 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Task Description</h3>
                  <textarea 
                    value={activeTask.description || ''} 
                    onChange={(e) => { setActiveTask({...activeTask, description: e.target.value}); updateDoc(doc(db, 'tasks', activeTask.id), { description: e.target.value })}} 
                    placeholder="Add detailed task instructions, brief, or notes here..." 
                    style={{ width: '100%', minHeight: '150px', padding: '16px', border: '1px solid var(--glass-border)', borderRadius: '16px', outline: 'none', resize: 'vertical', fontSize: '14px', lineHeight: '1.6', background: 'var(--bg-matte)', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <h3 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sub-tasks & Checklist</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                    {(activeTask.checklist || []).map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: item.isDone ? 'rgba(16,185,129,0.05)' : 'white', border: '1px solid var(--glass-border)', padding: '10px 16px', borderRadius: '12px' }}>
                        <input type="checkbox" checked={item.isDone} onChange={async () => {
                          const newChecklist = [...(activeTask.checklist || [])];
                          newChecklist[idx].isDone = !newChecklist[idx].isDone;
                          await updateDoc(doc(db, 'tasks', activeTask.id), { checklist: newChecklist });
                          setActiveTask({...activeTask, checklist: newChecklist});
                        }} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                        <span style={{ flex: 1, fontSize: '14px', textDecoration: item.isDone ? 'line-through' : 'none', color: item.isDone ? 'var(--text-secondary)' : 'var(--text-primary)', fontWeight: 500 }}>{item.text}</span>
                        <button onClick={async () => {
                          const newChecklist = activeTask.checklist.filter((_, i) => i !== idx);
                          await updateDoc(doc(db, 'tasks', activeTask.id), { checklist: newChecklist });
                          setActiveTask({...activeTask, checklist: newChecklist});
                        }} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}><X size={16}/></button>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    if (!taskChecklistForm.trim()) return;
                    const newChecklist = [...(activeTask.checklist || []), { text: taskChecklistForm, isDone: false }];
                    await updateDoc(doc(db, 'tasks', activeTask.id), { checklist: newChecklist });
                    setActiveTask({...activeTask, checklist: newChecklist});
                    setTaskChecklistForm('');
                  }} style={{ display: 'flex', gap: '8px' }}>
                    <input type="text" value={taskChecklistForm} onChange={e => setTaskChecklistForm(e.target.value)} placeholder="Add a checklist item..." style={{ flex: 1, padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--glass-border)', outline: 'none', background: 'var(--bg-matte)', fontSize: '14px' }} />
                    <button type="submit" style={{ padding: '0 20px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Add</button>
                  </form>
                </div>
              </div>

              {/* Right Column: Work Submission & Controls */}
              <div style={{ flex: 1, minWidth: '300px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ background: 'white', padding: '20px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
                  <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Task Controls</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '12px', fontWeight: 600, color: 'gray', display: 'block', marginBottom: '8px' }}>Assignee</label>
                      <select value={activeTask.assigneeId || ''} onChange={(e) => handleInlineReassign(activeTask, e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-matte)', fontSize: '14px', fontWeight: 600, outline: 'none' }}>
                        <option value="">Unassigned</option>
                        {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: '12px', fontWeight: 600, color: 'gray', display: 'block', marginBottom: '8px' }}>Status</label>
                      <select value={activeTask.status} onChange={(e) => updateTaskStatus(activeTask, e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-matte)', fontSize: '14px', fontWeight: 700, color: getStatusColor(activeTask.status), outline: 'none' }}>
                        <option value="To Do">To Do</option>
                        <option value="Pending">Pending</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Done">Done</option>
                        <option value="Late Submit">Late Submit</option>
                        <option value="Missed">Missed</option>
                      </select>
                    </div>
                    {isAdmin && activeTask.assigneeId && activeTask.status !== 'Done' && (
                      <div style={{ padding: '16px', background: 'rgba(123,31,162,0.05)', borderRadius: '12px', border: '1px solid rgba(123,31,162,0.1)' }}>
                        <label style={{ fontSize: '12px', fontWeight: 700, color: '#7b1fa2', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                          <Bell size={14} /> Scheduled Reminder
                        </label>
                        <input 
                          type="datetime-local" 
                          value={activeTask.reminderDateTime || ''}
                          onChange={async (e) => {
                            const val = e.target.value;
                            await updateDoc(doc(db, 'tasks', activeTask.id), { reminderDateTime: val, reminderSent: false });
                            setActiveTask({...activeTask, reminderDateTime: val, reminderSent: false});
                          }}
                          style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(123,31,162,0.2)', background: 'white', fontSize: '13px', outline: 'none', marginBottom: '12px', color: 'var(--text-primary)' }}
                        />
                        <button 
                          onClick={() => sendReminder(activeTask)}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px', background: '#7b1fa2', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13px', transition: 'all 0.2s', boxShadow: '0 2px 8px rgba(123,31,162,0.2)' }}
                          onMouseOver={e => e.currentTarget.style.transform = 'translateY(-1px)'}
                          onMouseOut={e => e.currentTarget.style.transform = 'none'}
                        >
                          <Bell size={14} /> Send Instant Ping
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ background: 'white', padding: '20px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
                  <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Work Submission</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <textarea 
                      placeholder="Final remarks or notes on completed work..." 
                      value={activeTask.assigneeNotes || ''} 
                      onChange={e => setActiveTask({...activeTask, assigneeNotes: e.target.value})}
                      style={{ width: '100%', minHeight: '100px', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-matte)', outline: 'none', resize: 'vertical', fontSize: '13px', boxSizing: 'border-box' }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-matte)', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--glass-border)' }}>
                      <Link2 size={16} color="gray" style={{ marginRight: '8px' }} />
                      <input 
                        type="url" 
                        placeholder="Link to delivery (Drive, Figma, etc)" 
                        value={activeTask.assigneeLink || ''} 
                        onChange={e => setActiveTask({...activeTask, assigneeLink: e.target.value})}
                        style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px' }}
                      />
                    </div>
                    {['Done', 'Late Submit'].includes(activeTask.status) ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '16px', background: 'rgba(16,185,129,0.1)', color: '#10b981', borderRadius: '10px', fontWeight: 700, justifyContent: 'center' }}>
                        <CheckCircle size={20}/> Work Submitted
                      </div>
                    ) : (
                      <button onClick={handleSubmitWork} style={{ padding: '16px', background: '#10b981', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '15px', boxShadow: '0 4px 12px rgba(16,185,129,0.3)' }}>
                        <Send size={18}/> Submit Final Work
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </SideDrawer>

      {/* CREATE STANDALONE TASK MODAL */}
      {isCreateTaskModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div className="matte-3d" style={{ width: '500px', background: 'white', padding: '32px', borderRadius: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ margin: 0, fontSize: '22px', fontWeight: 800 }}>Create New Task</h3>
              <button onClick={() => setIsCreateTaskModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={24}/></button>
            </div>
            <form onSubmit={handleCreateTask} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <label style={{fontSize:'13px', fontWeight: 600, color:'var(--text-secondary)', marginBottom: '8px', display: 'block'}}>Task Title *</label>
                <input type="text" required value={newTaskForm.taskName} onChange={e => setNewTaskForm({...newTaskForm, taskName: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '14px', border: '1px solid var(--glass-border)', borderRadius: '12px', outline: 'none', fontSize: '15px' }} />
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                <div>
                  <label style={{fontSize:'13px', fontWeight: 600, color:'var(--text-secondary)', marginBottom: '8px', display: 'block'}}>Client (Optional)</label>
                  <select value={newTaskForm.clientId} onChange={e => setNewTaskForm({...newTaskForm, clientId: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '14px', border: '1px solid var(--glass-border)', borderRadius: '12px', outline: 'none', fontSize: '14px' }}>
                    <option value="">-- Internal Task --</option>
                    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{fontSize:'13px', fontWeight: 600, color:'var(--text-secondary)', marginBottom: '8px', display: 'block'}}>Assignee</label>
                  <select value={newTaskForm.assigneeId} onChange={e => setNewTaskForm({...newTaskForm, assigneeId: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '14px', border: '1px solid var(--glass-border)', borderRadius: '12px', outline: 'none', fontSize: '14px' }}>
                    <option value="">-- Unassigned --</option>
                    {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{fontSize:'13px', fontWeight: 600, color:'var(--text-secondary)', marginBottom: '8px', display: 'block'}}>Priority</label>
                  <select value={newTaskForm.priority} onChange={e => setNewTaskForm({...newTaskForm, priority: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '14px', border: '1px solid var(--glass-border)', borderRadius: '12px', outline: 'none', fontSize: '14px' }}>
                    <option value="">-- Select --</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
                <div>
                  <label style={{fontSize:'13px', fontWeight: 600, color:'var(--text-secondary)', marginBottom: '8px', display: 'block'}}>Due Date</label>
                  <input type="date" value={newTaskForm.dueDate} onChange={e => setNewTaskForm({...newTaskForm, dueDate: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '14px', border: '1px solid var(--glass-border)', borderRadius: '12px', outline: 'none', fontSize: '14px' }} />
                </div>
              </div>

              <button type="submit" disabled={loading} style={{ padding: '16px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer', fontSize: '15px', marginTop: '10px', boxShadow: '0 4px 15px rgba(0,102,204,0.3)' }}>
                Create Task
              </button>
            </form>
          </div>
        </div>
      )}




    </div>
  );
};

export default EvoBoard;
