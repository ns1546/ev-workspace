import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, onSnapshot, doc, updateDoc, deleteDoc, writeBatch, addDoc, query, where } from 'firebase/firestore';
import { CheckSquare, Clock, AlertCircle, CheckCircle, Users as UsersIcon, Filter, Search, Edit, ListTodo, Plus, X, Calendar, LayoutGrid, List, Briefcase, ArrowUp, ArrowDown, Send, Bell, Link2, Trash2, ChevronRight, ChevronLeft, ChevronDown, Menu, Sparkles, Layers, Lightbulb, Flag, ExternalLink, RotateCcw, RefreshCw, SlidersHorizontal } from 'lucide-react';
import DeliveryHub from './DeliveryHub';
import UnifiedWorkStream from '../delivery/UnifiedWorkStream';
import { formatCycle } from '../delivery/engine';
import { DEFAULT_OFF_CONFIG, normalizeWorkUrl } from '../delivery/templates';
import { generateMonthlyCycle, loadDeliveryConfig } from '../delivery/deliveryActions';
import { canEditPage } from '../utils/permissions';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { useIsMobile } from '../hooks/useIsMobile';
import Pagination from './Pagination';
import SideDrawer from './SideDrawer';
import MobileBottomSheet from './MobileBottomSheet';
import HangingActionMenu from './ui/HangingActionMenu';
import '../index.css';
import { useConfirm } from '../contexts/ConfirmContext';

const EvoBoard = () => {
  const { confirm } = useConfirm();
  const { currentUser, userData } = useAuth();
  const isAdmin = userData?.role === 'Admin' || userData?.role === 'Partner' || userData?.role === 'Administrator';
  const roleLower = (userData?.role || '').toLowerCase();
  const canSeeAllTasks = isAdmin || roleLower === 'manager' || roleLower === 'lead' || canEditPage(userData, 'evoboard');
  const canManageWork = isAdmin || canEditPage(userData, 'evoboard');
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
  const [activeStatusTab, setActiveStatusTab] = useState(() => (!canSeeAllTasks || (typeof window !== 'undefined' && window.innerWidth <= 900) ? 'Assigned' : 'Unassigned')); // Total, Unassigned, Assigned, Monthly, Done, Missed

  useEffect(() => {
    if (!canSeeAllTasks && activeStatusTab === 'Unassigned') {
      setActiveStatusTab('Assigned');
    }
  }, [canSeeAllTasks, activeStatusTab]);

  const EVO_SECTIONS = useMemo(() => {
    const all = [
      { key: 'Tasks', label: 'All Work', desc: 'Tasks, packages & extra work', icon: ListTodo, color: '#0066CC', bg: '#EFF6FF' },
      { key: 'Team Status', label: 'Team Load', desc: 'Who is busy & active load', icon: UsersIcon, color: '#059669', bg: '#ECFDF5', adminOnly: true },
      { key: 'Clients Pace', label: 'Clients Pace', desc: 'Monthly delivery progress', icon: Layers, color: '#7C3AED', bg: '#F5F3FF', adminOnly: true },
      { key: 'Pipeline', label: 'Stage Pipeline', desc: 'Track step-by-step stages', icon: LayoutGrid, color: '#2563EB', bg: '#EFF6FF' },
      { key: 'Roadmaps', label: 'Roadmaps', desc: 'Client plans & milestones', icon: Flag, color: '#0EA5E9', bg: '#F0F9FF' },
      { key: 'Idea Vault', label: 'Idea Vault', desc: 'Future ideas & briefs', icon: Lightbulb, color: '#D97706', bg: '#FFFBEB' },
      { key: 'Client Services', label: 'Client Services', desc: 'All package & extra services', icon: Briefcase, color: '#EA580C', bg: '#FFF7ED', adminOnly: true },
    ];
    return canSeeAllTasks ? all : all.filter((s) => !s.adminOnly);
  }, [canSeeAllTasks]);

  const currentSectionMeta = useMemo(
    () => EVO_SECTIONS.find((s) => s.key === activeEngineTab) || EVO_SECTIONS[0],
    [EVO_SECTIONS, activeEngineTab]
  );

  const renderSectionSwitcher = (rightControls = null) => {
    const ActiveIcon = currentSectionMeta.icon;
    return (
      <>
        <div
          style={{
            padding: isMobile ? '8px 12px 6px' : '0 0 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          {/* Single Sleek Section Switcher Pill -> Opens 7-Section Hub Sheet */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
            {activeEngineTab !== 'Tasks' && (
              <button
                type="button"
                onClick={() => {
                  setActiveEngineTab('Tasks');
                  setCurrentPage(1);
                }}
                aria-label="Back to All Work"
                style={{
                  height: 40,
                  padding: '0 10px',
                  borderRadius: '13px',
                  border: '1px solid rgba(15,23,42,0.08)',
                  background: '#FFFFFF',
                  color: '#0066CC',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  cursor: 'pointer',
                  flexShrink: 0,
                  boxShadow: '0 1px 3px rgba(15,23,42,0.05)',
                }}
              >
                <ChevronLeft size={16} />
                <span>Work</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSectionMenuOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '9px',
                padding: '6px 12px 6px 7px',
                borderRadius: '14px',
                border: '1px solid rgba(15,23,42,0.08)',
                background: '#FFFFFF',
                boxShadow: '0 1px 3px rgba(15,23,42,0.05)',
                cursor: 'pointer',
                minWidth: 0,
                maxWidth: '100%',
              }}
            >
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: '9px',
                background: currentSectionMeta.bg,
                color: currentSectionMeta.color,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ActiveIcon size={15} />
            </span>
            <div style={{ textAlign: 'left', minWidth: 0 }}>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 800,
                  color: '#0F172A',
                  lineHeight: 1.15,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {currentSectionMeta.label}
              </div>
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 600,
                  color: '#64748B',
                  lineHeight: 1.15,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Tap to switch view
              </div>
            </div>
            <ChevronDown size={15} color="#64748B" style={{ flexShrink: 0, marginLeft: '2px' }} />
          </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {rightControls || (
              <HangingActionMenu
                direction="down"
                align="right"
                size="md"
                accent="#0066CC"
                triggerLabel="Actions"
                triggerIcon={<SlidersHorizontal size={15} strokeWidth={2.3} />}
                ariaLabel="Task page actions"
                items={[
                  {
                    id: 'quick-work',
                    label: 'Quick Task',
                    icon: <Plus size={16} />,
                    color: '#0066CC',
                    onClick: () => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } })),
                  },
                  {
                    id: 'step-work',
                    label: 'Client Service Work',
                    icon: <Layers size={16} />,
                    color: '#7C3AED',
                    onClick: () => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'steps' } })),
                  },
                  activeEngineTab !== 'Tasks' && {
                    id: 'all-work',
                    label: 'All Work',
                    icon: <ListTodo size={16} />,
                    color: '#0EA5E9',
                    onClick: () => { setActiveEngineTab('Tasks'); setCurrentPage(1); },
                  },
                  canSeeAllTasks && {
                    id: 'sync-month',
                    label: syncingMonth ? 'Syncing…' : 'Sync Month',
                    icon: <RefreshCw size={15} className={syncingMonth ? 'spin' : ''} />,
                    color: '#10B981',
                    disabled: syncingMonth,
                    onClick: handleSyncMonthDeliverables,
                  },
                ]}
              />
            )}
          </div>
        </div>

        {/* 7-Section EvoBoard Hub Bottom Sheet (Native Finger-Drag to Close, No × Button) */}
        <MobileBottomSheet
          open={sectionMenuOpen}
          onClose={() => setSectionMenuOpen(false)}
          maxWidth="520px"
          header={
            <div>
              <div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>EvoBoard &amp; Tasks Hub</div>
              <div style={{ fontSize: '12px', color: '#64748B' }}>Create quick work or switch between all 7 views</div>
            </div>
          }
        >
          <div style={{ padding: '12px 14px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Quick Create Row: Quick Task + Step-by-Step Service */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setSectionMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } }));
                }}
                style={{
                  padding: '12px',
                  borderRadius: '14px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #0066CC, #0052A3)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0,102,204,0.22)',
                }}
              >
                <Plus size={15} /> Quick Task
              </button>
              <button
                type="button"
                onClick={() => {
                  setSectionMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'steps' } }));
                }}
                style={{
                  padding: '12px',
                  borderRadius: '14px',
                  border: '1px solid #DDD6FE',
                  background: '#F5F3FF',
                  color: '#6D28D9',
                  fontSize: '13px',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <Layers size={15} /> Step-by-Step
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px' }}>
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
                      setSectionMenuOpen(false);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '12px',
                      borderRadius: '16px',
                      border: active ? `1.5px solid ${sec.color}` : '1px solid rgba(15,23,42,0.06)',
                      background: '#FFFFFF',
                      boxShadow: active ? `0 4px 14px ${sec.color}22` : '0 1px 3px rgba(15,23,42,0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '11px',
                          background: sec.bg,
                          color: sec.color,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon size={17} />
                      </span>
                      {active && (
                        <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: sec.bg, color: sec.color }}>
                          Active
                        </span>
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>{sec.label}</div>
                      <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px', lineHeight: 1.3 }}>{sec.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </MobileBottomSheet>
      </>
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
  
  // Support native Back button inside EvoBoard sub-views (return to All Work instead of Home!)
  useEffect(() => {
    window.__evoBoardCanGoBack = () => Boolean(sectionMenuOpen || activeEngineTab !== 'Tasks');
    const handleEvoBack = () => {
      if (sectionMenuOpen) {
        setSectionMenuOpen(false);
        return;
      }
      if (activeEngineTab !== 'Tasks') {
        setActiveEngineTab('Tasks');
        setCurrentPage(1);
      }
    };
    window.addEventListener('evoboard-back', handleEvoBack);
    return () => {
      window.removeEventListener('evoboard-back', handleEvoBack);
      if (window.__evoBoardCanGoBack) delete window.__evoBoardCanGoBack;
    };
  }, [activeEngineTab, sectionMenuOpen]);
  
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

  // Mobile-specific state (must be at top level â€” React Rules of Hooks)
  const [mobileDetail, setMobileDetail] = useState(null);
  const [mobileNotes, setMobileNotes] = useState('');
  const [mobileLink, setMobileLink] = useState('');
  const [mobileCreateOpen, setMobileCreateOpen] = useState(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [mobileToast, setMobileToast] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [auditTask, setAuditTask] = useState(null);
  const [deliveryCycle, setDeliveryCycle] = useState(() => formatCycle(new Date()));
  const [deliverables, setDeliverables] = useState([]);
  const [offConfig, setOffConfig] = useState(DEFAULT_OFF_CONFIG);
  const [syncingMonth, setSyncingMonth] = useState(false);

  const isDoneTask = (t) => t?.status === 'Done' || t?.status === 'Completed' || t?.status === 'Late Submit';

  useEffect(() => {
    loadDeliveryConfig().then(setOffConfig).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsubDeliv = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', deliveryCycle)),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setDeliverables(list);
      },
      () => {}
    );
    return () => unsubDeliv();
  }, [currentUser?.uid, deliveryCycle]);

  const handleSyncMonthDeliverables = async () => {
    if (syncingMonth) return;
    setSyncingMonth(true);
    try {
      const added = await generateMonthlyCycle(deliveryCycle, { offConfig });
      showMobileToast(added > 0 ? `Synced ${added} monthly items` : 'All monthly packages up to date');
    } catch {
      showMobileToast('Sync failed');
    } finally {
      setSyncingMonth(false);
    }
  };

  const formatAuditTime = (val) => {
    if (!val) return 'Not recorded';
    const ms = typeof val === 'number' ? val : (val?.toDate ? val.toDate().getTime() : new Date(val).getTime());
    if (isNaN(ms)) return 'Not recorded';
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const getAssignmentAudit = (task) => {
    if (!task) return { assignedTo: 'Unassigned', assignedBy: 'Workspace Admin', assignedWhen: 'Not recorded', updatedWhen: 'â€”' };
    const assignee = getAssignee(task);
    const assignerUser = users.find(u => u.id === (task.assignedBy || task.createdBy));
    const assignedBy = task.assignedByName || task.createdByName || assignerUser?.name || 'Workspace Admin';
    const assignedWhen = formatAuditTime(task.assignedAt || task.createdAt);
    const updatedWhen = task.submittedAt || task.updatedAt ? formatAuditTime(task.submittedAt || task.updatedAt) : 'â€”';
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
    const hubHandler = () => setSectionMenuOpen(true);
    window.addEventListener('mobile-fab-evoboard', handler);
    window.addEventListener('open-evoboard-hub', hubHandler);
    return () => {
      window.removeEventListener('mobile-fab-evoboard', handler);
      window.removeEventListener('open-evoboard-hub', hubHandler);
    };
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

  // â”€â”€ MOBILE RENDER (Tasks Only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // Mobile Team Load View
  if (isMobile && activeEngineTab === 'Team Status') {
    const todayStr = new Date().toISOString().split('T')[0];
    const filteredUsers = users.filter((u) =>
      !teamSearch.trim() ||
      `${u.name || ''} ${u.role || ''} ${u.email || ''}`.toLowerCase().includes(teamSearch.trim().toLowerCase())
    );
    return (
      <div className="mob-page" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#F2F2F7' }}>
        {renderSectionSwitcher()}
        <div style={{ padding: '4px 12px 8px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#FFFFFF', borderRadius: '12px', padding: '0 12px', height: '38px', border: '1px solid rgba(15,23,42,0.07)' }}>
            <Search size={15} color="#94A3B8" />
            <input
              type="text"
              value={teamSearch}
              onChange={(e) => setTeamSearch(e.target.value)}
              placeholder="Search team member..."
              style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '13.5px' }}
            />
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '2px 12px 104px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filteredUsers.map((u) => {
            const activeRegular = tasks.filter((t) => t.type !== 'delivery_stage' && t.assigneeId === u.id && !isDoneTask(t));
            const activeStages = deliverables.filter((d) => {
              if (d.status === 'published' || d.status === 'skipped') return false;
              const st = (d.stages || []).find((s) => s.key === d.currentStage);
              return st && st.ownerId === u.id;
            });
            const lateRegular = activeRegular.filter((t) => t.dueDate && todayStr > t.dueDate).length;
            const lateStages = activeStages.filter((d) => {
              const st = (d.stages || []).find((s) => s.key === d.currentStage);
              return st?.dueDate && todayStr > st.dueDate;
            }).length;
            const totalActive = activeRegular.length + activeStages.length;
            const totalLate = lateRegular + lateStages;
            return (
              <div key={u.id} style={{ background: '#FFFFFF', borderRadius: '16px', padding: '13px 14px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 1px 4px rgba(15,23,42,0.04)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{ width: 38, height: 38, borderRadius: '12px', background: 'linear-gradient(135deg, #0066CC, #3B82F6)', color: '#FFFFFF', fontSize: '15px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {(u.name || u.email || '?').charAt(0).toUpperCase()}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name || u.email}</div>
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>{u.role || 'Team Member'}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                    <span style={{ padding: '4px 9px', borderRadius: '999px', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 800 }}>
                      {totalActive} Active
                    </span>
                    {totalLate > 0 && (
                      <span style={{ padding: '4px 9px', borderRadius: '999px', background: '#FEF2F2', color: '#DC2626', fontSize: '11.5px', fontWeight: 800 }}>
                        {totalLate} Late
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '7px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterUser(u.id);
                      setActiveEngineTab('Tasks');
                    }}
                    style={{ flex: 1, padding: '8px', borderRadius: '10px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    View Work ({totalActive})
                  </button>
                  {canSeeAllTasks && (
                    <button
                      type="button"
                      onClick={() => sendReminder(u.id)}
                      style={{ padding: '8px 12px', borderRadius: '10px', border: 'none', background: '#F5F3FF', color: '#7C3AED', fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                    >
                      <Bell size={13} /> Remind
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {mobileToast && <div className="eb-toast">{mobileToast}</div>}
      </div>
    );
  }

  // Mobile Client Services Directory View
  if (isMobile && activeEngineTab === 'Client Services') {
    const q = serviceSearch.trim().toLowerCase();
    const activeClients = clients.filter((c) => c.status !== 'Closed' && c.status !== 'Dead');
    const grouped = activeClients
      .map((c) => {
        const svcs = allServices.filter((s) => s.clientId === c.id && (!q || `${c.name} ${s.name}`.toLowerCase().includes(q)));
        return { client: c, services: svcs };
      })
      .filter((g) => g.services.length > 0);
    return (
      <div className="mob-page" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#F2F2F7' }}>
        {renderSectionSwitcher()}
        <div style={{ padding: '4px 12px 8px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#FFFFFF', borderRadius: '12px', padding: '0 12px', height: '38px', border: '1px solid rgba(15,23,42,0.07)' }}>
            <Search size={15} color="#94A3B8" />
            <input
              type="text"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              placeholder="Search client or service..."
              style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '13.5px' }}
            />
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '2px 12px 104px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {grouped.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '32px 16px', textAlign: 'center', color: '#64748B', fontSize: '13.5px' }}>
              No matching client services found.
            </div>
          ) : (
            grouped.map(({ client, services }) => (
              <div key={client.id} style={{ background: '#FFFFFF', borderRadius: '16px', padding: '13px 14px', border: '1px solid rgba(15,23,42,0.06)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0066CC' }}>{client.name}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {services.map((s) => (
                    <span
                      key={s.id}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '10px',
                        background: s.isAddOn ? '#FFF7ED' : '#F8FAFC',
                        border: s.isAddOn ? '1px solid #FDBA74' : '1px solid #E2E8F0',
                        color: s.isAddOn ? '#C2410C' : '#1E293B',
                        fontSize: '12px',
                        fontWeight: 700,
                      }}
                    >
                      {s.isAddOn ? '⚡ ' : '📦 '}{s.name} × {s.quantity}
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (isMobile && activeEngineTab === 'Tasks') {
    return (
      <div className="mob-page mob-page--flex-shell" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#F2F2F7' }}>
        {renderSectionSwitcher(
          <HangingActionMenu
            direction="down"
            align="right"
            size="md"
            accent="#0066CC"
            triggerLabel="Actions"
            triggerIcon={<SlidersHorizontal size={15} strokeWidth={2.3} />}
            ariaLabel="Work actions"
            items={[
              {
                id: 'quick-work',
                label: 'Quick Task',
                icon: <Plus size={16} />,
                color: '#0066CC',
                onClick: () => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } })),
              },
              {
                id: 'step-work',
                label: 'Client Service Work',
                icon: <Layers size={16} />,
                color: '#7C3AED',
                onClick: () => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'steps' } })),
              },
              {
                id: 'search',
                label: showMobileSearch ? 'Hide Search' : 'Search Work',
                icon: <Search size={16} />,
                color: '#0EA5E9',
                onClick: () => setShowMobileSearch((v) => !v),
              },
              {
                id: 'filters',
                label: 'Filter by Client / Team',
                icon: <Filter size={16} />,
                color: '#F59E0B',
                onClick: () => setIsMobileFilterOpen(true),
              },
              canSeeAllTasks && {
                id: 'sync-month',
                label: syncingMonth ? 'Syncing…' : 'Sync Month',
                icon: <RefreshCw size={15} className={syncingMonth ? 'spin' : ''} />,
                color: '#10B981',
                disabled: syncingMonth,
                onClick: handleSyncMonthDeliverables,
              },
            ]}
          />
        )}

        <UnifiedWorkStream
          tasks={tasks}
          deliverables={deliverables}
          users={users}
          clients={clients}
          currentUser={currentUser}
          userData={userData}
          isAdmin={isAdmin}
          canSeeAllTasks={canSeeAllTasks}
          cycle={deliveryCycle}
          setCycle={setDeliveryCycle}
          onSyncMonth={handleSyncMonthDeliverables}
          syncing={syncingMonth}
          offConfig={offConfig}
          sendNotification={sendNotification}
          logActivity={logActivity}
          confirm={confirm}
          onToast={showMobileToast}
          showSearch={showMobileSearch}
          showFilters={isMobileFilterOpen}
          onCloseFilters={() => setIsMobileFilterOpen(false)}
          initialUserFilter={filterUser}
        />

        {mobileToast && <div className="eb-toast">{mobileToast}</div>}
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
             {canSeeAllTasks && (
               <div style={{ display: 'flex', background: 'var(--bg-matte)', borderRadius: '12px', padding: '4px', boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.05)' }}>
                  <button onClick={() => setActiveEngineTab('Tasks')} style={{ background: activeEngineTab === 'Tasks' ? 'white' : 'transparent', color: activeEngineTab === 'Tasks' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Tasks' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><ListTodo size={16}/> Tasks</button>
                  <button onClick={() => setActiveEngineTab('Team Status')} style={{ background: activeEngineTab === 'Team Status' ? 'white' : 'transparent', color: activeEngineTab === 'Team Status' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Team Status' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><UsersIcon size={16}/> Team Status</button>
                  <button onClick={() => setActiveEngineTab('Client Services')} style={{ background: activeEngineTab === 'Client Services' ? 'white' : 'transparent', color: activeEngineTab === 'Client Services' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', border: 'none', padding: '8px 20px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, boxShadow: activeEngineTab === 'Client Services' ? '0 2px 8px rgba(0,102,204,0.15)' : 'none', transition: 'all 0.2s' }}><Briefcase size={16}/> Services</button>
               </div>
             )}
             {canManageWork && (
               <button onClick={() => window.dispatchEvent(new CustomEvent('open-give-work'))} style={{ background: 'var(--color-ocean-blue)', color: 'white', border: 'none', padding: '10px 24px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 15px rgba(0,102,204,0.3)', transition: 'transform 0.1s' }} onMouseDown={e=>e.currentTarget.style.transform='scale(0.95)'} onMouseUp={e=>e.currentTarget.style.transform='scale(1)'}><Plus size={18}/> Give Work</button>
             )}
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
            {canSeeAllTasks && (
              <select value={filterUser} onChange={(e) => setFilterUser(e.target.value)} className="matte-3d-inset" style={{ padding: '10px 16px', border: 'none', borderRadius: '10px', fontSize: '13px', outline: 'none', fontWeight: 500, color: 'var(--text-primary)' }}>
                <option value="">All Assignees</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            )}
            <select value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} className="matte-3d-inset" style={{ padding: '10px 16px', border: 'none', borderRadius: '10px', fontSize: '13px', outline: 'none', fontWeight: 500, color: 'var(--text-primary)' }}>
              <option value="">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {/* STATUS TABS */}
          <div style={{ display: 'flex', gap: '12px', overflowX: 'auto', paddingBottom: '4px', flexShrink: 0 }}>
            {(canSeeAllTasks ? ['Total', 'Unassigned', 'Assigned', 'Done', 'Missed'] : ['Total', 'Assigned', 'Done', 'Missed']).map(tab => (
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
                          <span style={{ width: 9, height: 9, borderRadius: '50%', background: getStatusColor(task.status), boxShadow: `0 0 8px ${getStatusColor(task.status)}60`, flexShrink: 0, display: 'inline-block' }} />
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
                    <input type="text" placeholder="Search team members..." value={teamSearch} onChange={e => setTeamSearch(e.target.value)} />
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
                              <div style={{ color: '#64748B', fontSize: '12.5px', fontWeight: 500 }}>{user.role || 'Team Member'} &middot; {donePct}% rate</div>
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
                {/* â”€â”€ Assignment & Audit Info Bottom Sheet â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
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
                    <input type="text" placeholder="Search clients or services..." value={serviceSearch} onChange={e => setServiceSearch(e.target.value)} />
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
                                  <span style={{ fontSize: '11.5px', color: '#EA580C', fontWeight: 800 }}>&times;{svc.quantity}</span>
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
        title={<div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}><span style={{ width: 11, height: 11, borderRadius: '50%', background: getStatusColor(activeTask?.status), flexShrink: 0, display: 'inline-block' }} /> {activeTask ? getTaskDisplayTitle(activeTask) : ''}</div>}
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
