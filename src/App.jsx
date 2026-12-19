import React, { useState, useTransition, useEffect, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import LumaSpin from './components/ui/LumaSpin';
import EvoriseMark from './components/ui/EvoriseMark';
import { 
  LayoutDashboard, 
  Users, 
  Briefcase, 
  CheckSquare, 
  Calendar, 
  MessageSquare,
  Building2,
  Settings,
  Bell,
  Search,
  Menu,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Lock,
  FileText,
  MessageCircle,
  Mail,
  Activity,
  Trophy,
  AlertOctagon,
  Target,
  UserX,
  Video,
  BarChart2,
  Database,
  Archive,
  AlignJustify,
  Plus,
  X,
  MoreHorizontal,
  Home,
  Layers,
  Sliders,
  AlarmClock,
  Notebook,
  Zap,
  Settings2,
  Shield,
  Laptop
} from 'lucide-react';
import DeviceSyncHub, { DeviceSyncListener } from './components/DeviceSyncHub';
import { initMobileTouchGestures } from './utils/mobileTouchGestures';
import { hasPageAccess, canEditPage } from './utils/permissions';
import { isNativeKotlinApp, openNativePowerLab } from './utils/nativeAlertBridge';
import './index.css';
import './mobile-app.css';
import './styles/design-tokens.css';
import useIsMobile from './hooks/useIsMobile';
import { useAuth } from './contexts/AuthContext';
import { useNotifications } from './contexts/NotificationContext';
import { useSettings } from './contexts/SettingsContext';

import Dashboard from './components/Dashboard';
import GlobalToastOverlay from './components/GlobalToastOverlay';
import ErrorLogsPage, { GlobalErrorBoundary } from './components/ErrorLogsPage';
import GlobalCallOverlay from './components/GlobalCallOverlay';
import UserProfileModal from './components/UserProfileModal';
import GlobalCommandPalette from './components/GlobalCommandPalette';
import UnifiedCreateWorkModal from './components/UnifiedCreateWorkModal';
import MobileBottomSheet from './components/MobileBottomSheet';
import UndoToast from './components/ui/UndoToast';
import { MotionPage } from './components/ui/PageTransition';
import { useLongPressManager } from './hooks/useLongPress';
import ServiceStageManagerModal from './delivery/ServiceStageManager';
import NovaAssistant from './components/NovaAssistant';
import GlobalDataInspector from './components/GlobalDataInspector';
import TaskReminderService from './components/TaskReminderService';
import DynamicIsland from './components/DynamicIsland';
import GlobalHotkeys from './components/GlobalHotkeys';
import InstallAppPrompt from './components/InstallAppPrompt';
import AppUpdatePrompt from './components/AppUpdatePrompt';
import DeliverySyncService from './delivery/DeliverySyncService';
import { APP_VERSION } from './utils/appVersion';
import ControlCenter from './components/ControlCenter';

// Code-split secondary workspace pages so initial mobile startup JS & RAM drop dramatically
const EvoBoard = lazy(() => import('./components/EvoBoard'));
const WhatsApp = lazy(() => import('./components/WhatsApp'));
const Mailbox = lazy(() => import('./components/Mailbox'));
const TeamDirectory = lazy(() => import('./components/TeamDirectory'));
const CalendarView = lazy(() => import('./components/CalendarView'));
const InstantWork = lazy(() => import('./components/InstantWork'));
const SystemSettings = lazy(() => import('./components/SystemSettings'));
const ClientManagement = lazy(() => import('./components/ClientManagement'));
const EvoNotes = lazy(() => import('./components/EvoNotes'));
const NotificationCenter = lazy(() => import('./components/NotificationCenter'));
const SessionLogs = lazy(() => import('./components/SessionLogs'));
const PerformancePage = lazy(() => import('./components/PerformancePage'));
const ReportsPage = lazy(() => import('./components/ReportsPage'));
const NoticeBoard = lazy(() => import('./components/NoticeBoard'));
const MyDay = lazy(() => import('./components/MyDay'));
const Meetings = lazy(() => import('./components/Meetings'));
const WebRTCCallRoom = lazy(() => import('./components/WebRTCCallRoom'));
const DatabaseView = lazy(() => import('./components/DatabaseView'));
const AdvancedAnalytics = lazy(() => import('./components/AdvancedAnalytics'));
const ArchiveTrash = lazy(() => import('./components/ArchiveTrash'));
const LinkHub = lazy(() => import('./components/LinkHub'));
const WorkAlarms = lazy(() => import('./components/WorkAlarms'));
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Keyboard } from '@capacitor/keyboard';
import { App as CapacitorApp } from '@capacitor/app';

const TAB_ORDER = {
  dashboard: 0,
  evoboard: 1,
  whatsapp: 2,
  mailbox: 2,
  myday: 3,
  clients: 4,
  calendar: 5,
  reports: 6,
};

const App = () => {
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isControlCenterOpen, setIsControlCenterOpen] = useState(false);
  const [activeMenu, _setActiveMenu] = useState('dashboard');
  const [navDirection, setNavDirection] = useState(0);
  const mainScrollRef = React.useRef(null);

  const setActiveMenu = React.useCallback((menu) => {
    _setActiveMenu((prev) => {
      if (prev === menu) return prev;
      const prevIdx = TAB_ORDER[prev] ?? 4;
      const nextIdx = TAB_ORDER[menu] ?? 4;
      setNavDirection(nextIdx === prevIdx ? 0 : nextIdx > prevIdx ? 1 : -1);
      window.history.pushState({ menu }, '', `#${menu}`);
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = 0;
      }
      return menu;
    });
  }, []);

  React.useEffect(() => {
    // Initial history state
    window.history.replaceState({ menu: activeMenu }, '', `#${activeMenu}`);

    const handlePopState = (event) => {
      // If inside an EvoBoard sub-view (e.g. Team Load, Roadmaps, etc.), return to All Work instead of Home!
      if (activeMenu === 'evoboard' && typeof window.__evoBoardCanGoBack === 'function' && window.__evoBoardCanGoBack()) {
        window.history.pushState({ menu: 'evoboard' }, '', '#evoboard');
        window.dispatchEvent(new CustomEvent('evoboard-back'));
        return;
      }

      // First, dispatch a global event to close any open modals (if they are listening)
      window.dispatchEvent(new CustomEvent('close-modals'));

      // Then restore the active menu immediately (no startTransition stall!)
      if (event.state && event.state.menu) {
        setNavDirection(-1);
        _setActiveMenu(event.state.menu);
        if (mainScrollRef.current) {
          mainScrollRef.current.scrollTop = 0;
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeMenu]);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isCompactView, setIsCompactView] = useState(() => localStorage.getItem('compactView') === 'true');
  const [activeWebRTCCall, setActiveWebRTCCall] = useState(null); // { roomId, type }
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isTasksMenuOpen, setIsTasksMenuOpen] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const { currentUser, userData, logout, systemLocked, lockSystem, unlockSystem, permissionDenied, forceUnlock, isUnlocking } = useAuth();
  const { unreadCount, badges, setIsDrawerOpen, markModuleAsRead } = useNotifications();
  const { settings } = useSettings();
  const isMobile = useIsMobile();
  const navLongPress = useLongPressManager({ delay: 380 });

  // Detect Android/iOS soft keyboard opening so the bottom nav auto-hides cleanly (never stuck above keyboard!)
  React.useEffect(() => {
    if (!isMobile) { setIsKeyboardOpen(false); return; }
    let baseHeight = window.innerHeight;
    const checkViewport = () => {
      const vh = window.visualViewport?.height || window.innerHeight;
      if (vh > baseHeight) baseHeight = vh;
      const activeTag = document.activeElement?.tagName;
      const isTextFocused = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      setIsKeyboardOpen(isTextFocused && (baseHeight - vh > 120 || activeMenu === 'whatsapp'));
    };
    const onFocusIn = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (activeMenu === 'whatsapp') setIsKeyboardOpen(true);
        setTimeout(checkViewport, 120);
      }
    };
    const onFocusOut = () => {
      setTimeout(() => {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') setIsKeyboardOpen(false);
      }, 120);
    };
    window.visualViewport?.addEventListener('resize', checkViewport);
    window.addEventListener('resize', checkViewport);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      window.visualViewport?.removeEventListener('resize', checkViewport);
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, [isMobile, activeMenu]);

  React.useEffect(() => {
    const onNavBack = () => setActiveMenu('dashboard');
    window.addEventListener('evorise-nav-back', onNavBack);
    return () => window.removeEventListener('evorise-nav-back', onNavBack);
  }, []);

  React.useEffect(() => {
    const handleIncomingReminder = (e) => {
      if (settings?.general?.autoNavigateOnReminder) {
        setActiveMenu('evoboard');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('focus-task', { detail: { taskId: e.detail.taskId } }));
        }, 300);
      }
    };
    window.addEventListener('incoming-reminder', handleIncomingReminder);
    return () => window.removeEventListener('incoming-reminder', handleIncomingReminder);
  }, [settings?.general?.autoNavigateOnReminder]);

  React.useEffect(() => {
    const hasGreeted = sessionStorage.getItem('novaGreeted');
    if (!hasGreeted && userData?.name) {
      sessionStorage.setItem('novaGreeted', 'true');
      setTimeout(() => {
        const hour = new Date().getHours();
        let greeting = 'Good evening';
        if (hour < 12) greeting = 'Good morning';
        else if (hour < 18) greeting = 'Good afternoon';
        
        window.dispatchEvent(new CustomEvent('TRIGGER_DYNAMIC_ISLAND', {
          detail: {
            type: 'nova-announcement',
            data: {
              title: 'Nova',
              body: `${greeting}, ${userData.name.split(' ')[0]}. Welcome back to the Workspace.`
            }
          }
        }));
      }, 2000);
    }
  }, [userData]);

  const pageTitles = {
    dashboard: 'Dashboard', myday: 'My Day', evonotes: 'Evo Notes',
    clients: 'Clients & Services', evoboard: 'Tasks', instant: 'Instant Timers',
    team: 'Team Directory', calendar: 'Calendar', meetings: 'Meetings',
    whatsapp: 'WhatsApp Chat', mailbox: 'Evorise Mail',
    notifications: 'Notifications', sessionlogs: 'System Audits',
    noticeboard: 'Notice Board', performance: 'Performance',
    reports: 'Reports', analytics: 'Analytics', database: 'Database',
    archive: 'Archive', errorlogs: 'Error Logs', settings: 'Settings',
    linkhub: 'Link Hub', alarms: 'Work Alarms',
  };
  // Pages that need full-height zero-padding on mobile
  const fullHeightPages = ['whatsapp', 'evonotes', 'myday', 'noticeboard', 'meetings', 'performance', 'alarms'];

  const userRole = userData?.role || 'Employee';
  const isAdmin = userRole === 'Admin' || userRole === 'Administrator' || userRole === 'Partner';
  const isFullHeight = isMobile && fullHeightPages.includes(activeMenu);

  // Auto-clear notification badges when navigating to a non-task module
  React.useEffect(() => {
    if (!activeMenu || !markModuleAsRead) return;
    const taskModules = ['evoboard', 'instant', 'notifications'];
    if (!taskModules.includes(activeMenu) && badges[activeMenu] > 0) {
       markModuleAsRead(activeMenu);
    }
  }, [activeMenu, markModuleAsRead, badges]);

  React.useEffect(() => {
    const handleStartCall = (e) => {
      setActiveWebRTCCall(e.detail);
    };
    window.addEventListener('START_NATIVE_CALL', handleStartCall);
    return () => window.removeEventListener('START_NATIVE_CALL', handleStartCall);
  }, []);

  // Initialize Native Device Features (Capacitor)
  React.useEffect(() => {
    const initNativeFeatures = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          // Make status bar dark (white text) to match our #070d1a theme
          await StatusBar.setStyle({ style: Style.Dark });
          
          // Android specific: prevent keyboard from pushing the entire UI off-screen
          if (Capacitor.getPlatform() === 'android') {
             await Keyboard.setResizeMode({ mode: 'none' });
          }

          // Handle Android hardware back button
          CapacitorApp.addListener('backButton', ({ canGoBack }) => {
            if (typeof window.__evoBoardCanGoBack === 'function' && window.__evoBoardCanGoBack()) {
              window.dispatchEvent(new CustomEvent('evoboard-back'));
              return;
            }
            if (!canGoBack) CapacitorApp.exitApp();
            else window.history.back();
          });
        } catch (e) {
          console.warn('Native init error:', e);
        }
      }
    };
    initNativeFeatures();
    
    return () => {
      if (Capacitor.isNativePlatform()) {
        CapacitorApp.removeAllListeners();
      }
    };
  }, []);

  React.useEffect(() => {
    const VALID_MENUS = new Set([
      'dashboard', 'linkhub', 'myday', 'evonotes', 'clients', 'evoboard',
      'meetings', 'whatsapp', 'mailbox', 'team', 'calendar', 'instant',
      'settings', 'notifications', 'sessionlogs', 'noticeboard', 'performance',
      'reports', 'analytics', 'database', 'archive', 'errorlogs', 'alarms', 'devicesync', 'delivery'
    ]);
    const normalizeMenuKey = (raw) => {
      if (!raw || typeof raw !== 'string') return 'dashboard';
      const k = raw.trim().toLowerCase();
      const map = {
        chat: 'whatsapp',
        messages: 'whatsapp',
        alarm: 'alarms',
        alerts: 'notifications',
        tasks: 'evoboard',
        instant_work: 'instant',
        mail: 'mailbox',
        notes: 'evonotes',
        notices: 'noticeboard',
        home: 'dashboard',
        delivery: 'evoboard',
        delivery_hub: 'evoboard',
        roadmap: 'evoboard',
        roadmaps: 'evoboard',
        ideas: 'evoboard',
      };
      const resolved = map[k] || k;
      return VALID_MENUS.has(resolved) ? resolved : 'dashboard';
    };

    const handleNavigate = (e) => {
      if (e.detail?.menu) {
        setActiveMenu(normalizeMenuKey(e.detail.menu));
      }
    };
    window.addEventListener('navigate', handleNavigate);
    const handleNativeAction = (e) => {
      const { menu, taskId } = e.detail || {};
      const resolvedMenu = menu ? normalizeMenuKey(menu) : null;
      if (resolvedMenu) setActiveMenu(resolvedMenu);
      if (taskId) {
        window.__pendingOpenTaskId = taskId;
        if (!resolvedMenu) setActiveMenu('evoboard');
        setTimeout(() => window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId } })), 200);
        setTimeout(() => window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId } })), 600);
      }
    };
    window.addEventListener('evorise-native-action', handleNativeAction);
    const unbindTouch = initMobileTouchGestures();
    return () => {
      window.removeEventListener('navigate', handleNavigate);
      window.removeEventListener('evorise-native-action', handleNativeAction);
      unbindTouch();
    };
  }, []);

  React.useEffect(() => {
    if (isMobile && isMobileMoreOpen && activeMenu) {
      setTimeout(() => {
        const el = document.getElementById(`more-${activeMenu}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
    }
  }, [isMobile, isMobileMoreOpen, activeMenu]);

  React.useEffect(() => {
    localStorage.setItem('compactView', isCompactView);
    if (isCompactView) document.body.classList.add('compact-view');
    else document.body.classList.remove('compact-view');
  }, [isCompactView]);

  if (userData?.status === 'Resigned') {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center', background: 'var(--bg-matte)' }}>
        <div className="glass-panel" style={{ width: '400px', padding: '40px', borderRadius: '24px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center', animation: 'float-in 0.5s ease-out forwards', borderTop: '8px solid #ef4444' }}>
          <div style={{ width: '80px', height: '80px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444', marginBottom: '10px' }}>
             <UserX size={40} />
          </div>
          <h2 style={{ margin: 0, fontSize: '24px', color: 'var(--text-primary)' }}>Account Suspended</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.6' }}>
            Your employee account has been marked as resigned or suspended. You no longer have access to the Evorise Workspace.
          </p>
          <button 
             onClick={logout}
             style={{ padding: '14px 24px', background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', marginTop: '10px', width: '100%', boxShadow: '0 10px 20px rgba(239, 68, 68, 0.3)' }}
          >
             Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (systemLocked) {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center', background: 'radial-gradient(ellipse 90% 60% at 50% 34%, #10192A 0%, #0A0F1A 55%, #070B13 100%)', padding: '20px', position: 'relative', overflow: 'hidden' }}>
        <div
          aria-hidden="true"
          style={{ position: 'absolute', width: 460, height: 320, borderRadius: '50%', background: 'radial-gradient(circle, rgba(56, 184, 204, 0.08) 0%, transparent 70%)', top: 'calc(50% - 220px)', left: '50%', transform: 'translateX(-50%)', filter: 'blur(44px)', pointerEvents: 'none' }}
        />
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          style={{
            width: 'min(92vw, 396px)',
            padding: '36px 28px 28px',
            borderRadius: '28px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            alignItems: 'center',
            background: 'rgba(13, 19, 32, 0.72)',
            border: '1px solid rgba(255,255,255,0.09)',
            backdropFilter: 'blur(26px)',
            WebkitBackdropFilter: 'blur(26px)',
            boxShadow: '0 32px 84px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.12)',
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, opacity: 0.9 }}>
            <EvoriseMark size={18} theme="dark" />
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.02em', color: 'rgba(203, 213, 225, 0.72)' }}>Evorise Security</span>
          </div>

          <div
            style={{
              width: 88,
              height: 88,
              borderRadius: 24,
              background: 'linear-gradient(180deg, rgba(255,255,255,0.055) 0%, rgba(255,255,255,0.015) 100%)',
              border: '1px solid rgba(255,255,255,0.1)',
              boxShadow: '0 16px 38px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AnimatePresence mode="wait">
              {isUnlocking ? (
                <motion.div
                  key="unlock-spin"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ duration: 0.22 }}
                >
                  <LumaSpin size={48} stroke={2.8} duration={2.2} variant="dark" />
                </motion.div>
              ) : (
                <motion.div
                  key="unlock-icon"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ duration: 0.22 }}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Lock size={28} strokeWidth={1.7} color="rgba(241, 245, 249, 0.92)" />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 700, color: '#F8FAFC', letterSpacing: '-0.02em' }}>Workspace Locked</h2>
          
          {permissionDenied ? (
            <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '14px', borderRadius: '14px', border: '1px solid rgba(248, 113, 113, 0.22)' }}>
              <p style={{ margin: 0, color: '#FCA5A5', fontSize: '13px', lineHeight: '1.5', fontWeight: 600 }}>
                Location Access Blocked
              </p>
              <p style={{ margin: '6px 0 0 0', color: 'rgba(203,213,225,0.68)', fontSize: '12.5px', lineHeight: '1.55' }}>
                Enable Location access for Evorise Workspace in device settings, then tap Unlock.
              </p>
            </div>
          ) : (
            <p style={{ margin: 0, color: 'rgba(203,213,225,0.6)', fontSize: '13px', lineHeight: '1.6', fontWeight: 500 }}>
              {isUnlocking ? 'Verifying device location securely...' : 'Verify your location to resume your encrypted workspace session.'}
            </p>
          )}

          <motion.button
             whileTap={{ scale: 0.97 }}
             onClick={unlockSystem}
             disabled={isUnlocking}
             style={{ padding: '13.5px 24px', background: 'linear-gradient(135deg, rgba(241,245,249,0.96), rgba(203,213,225,0.92))', color: '#0F172A', border: 'none', borderRadius: '13px', fontWeight: 700, fontSize: '14px', cursor: isUnlocking ? 'wait' : 'pointer', marginTop: '4px', width: '100%', boxShadow: '0 10px 28px rgba(0,0,0,0.3)', opacity: isUnlocking ? 0.72 : 1 }}
          >
             {isUnlocking ? "Verifying Location..." : permissionDenied ? "Enabled — Unlock Now" : "Verify & Unlock"}
          </motion.button>

          <button 
             onClick={logout}
             style={{ background: 'transparent', border: 'none', color: 'rgba(203,213,225,0.5)', cursor: 'pointer', fontSize: '13px', marginTop: '0', fontWeight: 600 }}
          >
             Sign Out
          </button>
        </motion.div>
      </div>
    );
  }


  const mobileNavNavigate = (menu) => {
    setActiveMenu(menu);
    setIsMobileMoreOpen(false);
    setIsTasksMenuOpen(false);
  };

  return (
    <div className="app-container">
      {/* Sidebar with Glassmorphism */}
      <nav className="sidebar glass-panel" style={{ 
        display: isMobile ? 'none' : 'flex',
        width: isSidebarCollapsed ? '72px' : '258px', 
        minWidth: isSidebarCollapsed ? '72px' : '258px',
        transition: 'all 0.3s cubic-bezier(0.22,1,0.36,1)',
        padding: isSidebarCollapsed ? '16px 8px' : '16px 11px'
      }}>
        {/* Real Image Logo Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingBottom: '16px', borderBottom: '1px solid rgba(0, 80, 180, 0.10)', flexShrink: 0, gap: '10px', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img 
              src="/ev_logo.png" 
              alt="Evorise Logo" 
              style={{ width: '38px', height: '38px', objectFit: 'contain', flexShrink: 0 }}
            />
            {!isSidebarCollapsed && (
              <div style={{ display: 'flex', flexDirection: 'column', whiteSpace: 'nowrap' }}>
                <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 900, letterSpacing: '-0.5px', background: 'linear-gradient(135deg, var(--teal) 0%, var(--blue) 50%, var(--orange) 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>EVORISE</h1>
                <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--text-secondary)', letterSpacing: '1.2px', textTransform: 'uppercase', marginTop: '-2px' }}>Workspace</span>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Nav Items */}
        <div className="sidebar-nav-scroll">
          {!isSidebarCollapsed && <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-hint)', padding: '6px 10px 3px', textTransform: 'uppercase', letterSpacing: '0.10em' }}>Workspace</div>}
          {hasPageAccess(userData, 'dashboard') && <MenuButton icon={<LayoutDashboard size={18} />} label="Dashboard" isActive={activeMenu === 'dashboard'} onClick={() => setActiveMenu('dashboard')} badge={badges['dashboard'] > 0 ? badges['dashboard'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'linkhub') && <MenuButton icon={<Notebook size={18} />} label="Link Hub" isActive={activeMenu === 'linkhub'} onClick={() => setActiveMenu('linkhub')} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'myday') && <MenuButton icon={<Target size={18} />} label="My Day" isActive={activeMenu === 'myday'} onClick={() => setActiveMenu('myday')} badge={badges['myday'] > 0 ? badges['myday'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'evonotes') && <MenuButton icon={<FileText size={18} />} label="Evo Notes" isActive={activeMenu === 'evonotes'} onClick={() => setActiveMenu('evonotes')} badge={badges['evonotes'] > 0 ? badges['evonotes'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'clients') && <MenuButton icon={<Building2 size={18} />} label="Clients & Services" isActive={activeMenu === 'clients'} onClick={() => setActiveMenu('clients')} badge={badges['clients'] > 0 ? badges['clients'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'evoboard') && <MenuButton icon={<Briefcase size={18} />} label="Evo Board" isActive={activeMenu === 'evoboard'} onClick={() => setActiveMenu('evoboard')} badge={badges['evoboard'] > 0 ? badges['evoboard'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'instant') && <MenuButton icon={<CheckSquare size={18} />} label="Instant Work" isActive={activeMenu === 'instant'} onClick={() => setActiveMenu('instant')} badge={badges['instant'] > 0 ? badges['instant'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'devicesync') && <MenuButton icon={<Laptop size={18} />} label="PC & Mobile Link" isActive={activeMenu === 'devicesync'} onClick={() => setActiveMenu('devicesync')} isCollapsed={isSidebarCollapsed} />}
          
          <div style={{ height: '1px', background: 'var(--border-light)', margin: '6px 6px' }}/>
          {!isSidebarCollapsed && <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-hint)', padding: '6px 10px 3px', textTransform: 'uppercase', letterSpacing: '0.10em' }}>Communication</div>}
          {hasPageAccess(userData, 'team') && <MenuButton icon={<Users size={18} />} label="Team Directory" isActive={activeMenu === 'team'} onClick={() => setActiveMenu('team')} badge={badges['team'] > 0 ? badges['team'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'calendar') && <MenuButton icon={<Calendar size={18} />} label="Calendar" isActive={activeMenu === 'calendar'} onClick={() => setActiveMenu('calendar')} badge={badges['calendar'] > 0 ? badges['calendar'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'meetings') && <MenuButton icon={<Video size={18} />} label="Meetings" isActive={activeMenu === 'meetings'} onClick={() => setActiveMenu('meetings')} badge={badges['meetings'] > 0 ? badges['meetings'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'whatsapp') && <MenuButton icon={<MessageCircle size={18} />} label="WhatsApp Chat" isActive={activeMenu === 'whatsapp'} onClick={() => setActiveMenu('whatsapp')} badge={badges['whatsapp'] > 0 ? badges['whatsapp'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'mailbox') && <MenuButton icon={<Mail size={18} />} label="Evorise Mail" isActive={activeMenu === 'mailbox'} onClick={() => setActiveMenu('mailbox')} badge={badges['mailbox'] > 0 ? badges['mailbox'] : null} isCollapsed={isSidebarCollapsed} />}
          
          <div style={{ height: '1px', background: 'var(--border-light)', margin: '6px 6px' }}/>
          {!isSidebarCollapsed && <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-hint)', padding: '6px 10px 3px', textTransform: 'uppercase', letterSpacing: '0.10em' }}>Tracking</div>}
          {hasPageAccess(userData, 'notifications') && (
            <MenuButton
              icon={<Bell size={18} />}
              label="Notifications"
              isActive={activeMenu === 'notifications'}
              onClick={() => setActiveMenu('notifications')}
              badge={unreadCount > 0 ? unreadCount : null}
              isCollapsed={isSidebarCollapsed}
            />
          )}
          {hasPageAccess(userData, 'sessionlogs') && <MenuButton icon={<Activity size={18} />} label="System Audits" isActive={activeMenu === 'sessionlogs'} onClick={() => setActiveMenu('sessionlogs')} badge={badges['sessionlogs'] > 0 ? badges['sessionlogs'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'noticeboard') && <MenuButton icon={<AlertOctagon size={18} />} label="Notice Board" isActive={activeMenu === 'noticeboard'} onClick={() => setActiveMenu('noticeboard')} badge={badges['noticeboard'] > 0 ? badges['noticeboard'] : null} isCollapsed={isSidebarCollapsed} />}
          {hasPageAccess(userData, 'performance') && <MenuButton icon={<Trophy size={18} />} label="Performance Logs" isActive={activeMenu === 'performance'} onClick={() => setActiveMenu('performance')} badge={badges['performance'] > 0 ? badges['performance'] : null} isCollapsed={isSidebarCollapsed} />}
          
          {(hasPageAccess(userData, 'reports') || hasPageAccess(userData, 'analytics') || hasPageAccess(userData, 'database') || hasPageAccess(userData, 'archive') || hasPageAccess(userData, 'errorlogs')) && (
            <>
              <div style={{ height: '1px', background: 'var(--border-light)', margin: '6px 6px' }}/>
              {!isSidebarCollapsed && <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-hint)', padding: '6px 10px 3px', textTransform: 'uppercase', letterSpacing: '0.10em' }}>Data & Analytics</div>}
              {hasPageAccess(userData, 'reports') && <MenuButton icon={<BarChart2 size={18} />} label="Reports" isActive={activeMenu === 'reports'} onClick={() => setActiveMenu('reports')} badge={badges['reports'] > 0 ? badges['reports'] : null} isCollapsed={isSidebarCollapsed} />}
              {hasPageAccess(userData, 'analytics') && <MenuButton icon={<Activity size={18} />} label="Deep Analytics" isActive={activeMenu === 'analytics'} onClick={() => setActiveMenu('analytics')} badge={badges['analytics'] > 0 ? badges['analytics'] : null} isCollapsed={isSidebarCollapsed} />}
              {hasPageAccess(userData, 'database') && <MenuButton icon={<Database size={18} />} label="Database" isActive={activeMenu === 'database'} onClick={() => setActiveMenu('database')} badge={badges['database'] > 0 ? badges['database'] : null} isCollapsed={isSidebarCollapsed} />}
              {hasPageAccess(userData, 'archive') && <MenuButton icon={<Archive size={18} />} label="Data Archive" isActive={activeMenu === 'archive'} onClick={() => setActiveMenu('archive')} badge={badges['archive'] > 0 ? badges['archive'] : null} isCollapsed={isSidebarCollapsed} />}
              {hasPageAccess(userData, 'errorlogs') && <MenuButton icon={<AlertOctagon size={18} />} label="Error Logs" isActive={activeMenu === 'errorlogs'} onClick={() => setActiveMenu('errorlogs')} badge={badges['errorlogs'] > 0 ? badges['errorlogs'] : null} isCollapsed={isSidebarCollapsed} />}
            </>
          )}

          <div style={{ height: '1px', background: 'var(--border-light)', margin: '6px 6px' }}/>
          {hasPageAccess(userData, 'settings') && <MenuButton icon={<Settings size={17} />} label="Settings" isActive={activeMenu === 'settings'} onClick={() => setActiveMenu('settings')} isCollapsed={isSidebarCollapsed} />}
        </div>

        {/* Pinned Profile Footer */}
        <div className="sidebar-footer">
          <div 
            onClick={() => setIsProfileModalOpen(true)}
            style={{ padding: '10px 11px', borderRadius: '13px', background: 'rgba(232,67,10,0.06)', border: '1px solid rgba(232,67,10,0.15)', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', transition: 'background 0.2s' }}
            onMouseOver={(e) => e.currentTarget.style.background = 'rgba(232,67,10,0.11)'}
            onMouseOut={(e) => e.currentTarget.style.background = 'rgba(232,67,10,0.06)'}
          >
            <div style={{ width: '33px', height: '33px', borderRadius: '50%', background: 'var(--grad-orange)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: '13px', flexShrink: 0, overflow: 'hidden', boxShadow: '0 3px 10px rgba(232,67,10,0.28)' }}>
              {userData?.avatar ? (
                <img src={userData.avatar} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                (userData?.name || currentUser?.email || 'U').charAt(0).toUpperCase()
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h4 style={{ fontSize: '12.5px', margin: 0, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>{userData?.name || currentUser?.email?.split('@')[0] || 'User'}</h4>
              <p style={{ fontSize: '11px', color: 'var(--text-tertiary)', margin: 0 }}>{userData?.role || 'Employee'}</p>
            </div>
            {!isSidebarCollapsed && (
              <button 
                onClick={(e) => { e.stopPropagation(); logout(); }}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--orange)', display: 'flex', alignItems: 'center', flexShrink: 0, padding: '4px' }}
                title="Logout"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Main Content Area — flex column for both PC and Mobile */}
      <div className="main-col" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: isMobile ? '0' : '20px', minWidth: 0 }}>
        
        {/* Mobile App Bar — Upgraded Professional Workspace Header */}
        {isMobile && activeMenu !== 'whatsapp' && (() => {
          const isRootTab = ['dashboard', 'evoboard', 'instant', 'myday', 'whatsapp'].includes(activeMenu);
          const headerSub = activeMenu === 'dashboard'
            ? (unreadCount > 0 ? `${unreadCount} unread alert${unreadCount > 1 ? 's' : ''}` : 'Evorise Workspace')
            : activeMenu === 'notifications'
              ? (isNativeKotlinApp() ? 'Alert Shield Active' : 'Notification Center')
              : (userData?.role || 'Workspace');
          return (
            <header className="mobile-app-bar">
              <div className="mobile-app-bar__left">
                {isRootTab ? (
                  <div
                    className="mobile-app-bar__avatar"
                    onClick={() => setIsProfileModalOpen(true)}
                  >
                    {userData?.avatar
                      ? <img src={userData.avatar} alt="Profile" />
                      : (userData?.name || currentUser?.email || 'U').charAt(0).toUpperCase()
                    }
                    <span className="mobile-app-bar__online-dot" />
                  </div>
                ) : (
                  <button
                    className="mobile-app-bar__back"
                    onClick={() => {
                      if (activeMenu === 'evoboard' && typeof window.__evoBoardCanGoBack === 'function' && window.__evoBoardCanGoBack()) {
                        window.dispatchEvent(new CustomEvent('evoboard-back'));
                        return;
                      }
                      if (window.history.length > 1) {
                        window.history.back();
                      } else {
                        mobileNavNavigate('dashboard');
                      }
                    }}
                    aria-label="Back"
                  >
                    <ChevronLeft size={18} />
                    <span>Back</span>
                  </button>
                )}
              </div>
              <div className="mobile-app-bar__center">
                <span className="mobile-app-bar__title">
                  {pageTitles[activeMenu] || activeMenu}
                </span>
                <span className="mobile-app-bar__subtitle">{headerSub}</span>
              </div>
              <div className="mobile-app-bar__actions">
                <button
                  className="mobile-icon-btn"
                  onClick={() => window.dispatchEvent(new CustomEvent('open-command-palette', { detail: { mode: 'search' } }))}
                  aria-label="Search"
                >
                  <Search size={18} />
                </button>
                <button
                  className="mobile-icon-btn mobile-icon-btn--accent"
                  onClick={() => {
                    const contextFabMap = {
                      clients: 'mobile-fab-clients',
                      noticeboard: 'mobile-fab-noticeboard',
                      evonotes: 'mobile-fab-evonotes',
                      meetings: 'mobile-fab-meetings',
                      linkhub: 'mobile-fab-linkhub',
                      mailbox: 'mobile-fab-mailbox',
                      calendar: 'mobile-fab-calendar',
                      team: isAdmin ? 'mobile-fab-team' : null,
                      instant: isAdmin ? 'mobile-fab-instant' : null,
                      alarms: 'mobile-fab-alarms',
                    };
                    if (contextFabMap[activeMenu]) {
                      window.dispatchEvent(new CustomEvent(contextFabMap[activeMenu]));
                    } else {
                      window.dispatchEvent(new CustomEvent('open-give-work'));
                    }
                  }}
                  aria-label="Quick Create"
                >
                  <Plus size={19} strokeWidth={2.5} />
                </button>
                <button
                  className="mobile-icon-btn"
                  onClick={() => setActiveMenu('notifications')}
                  aria-label="Notifications"
                >
                  <Bell size={18} color={unreadCount > 0 ? 'var(--orange)' : '#0F172A'} className={unreadCount > 0 ? 'island-bell-ring' : ''} />
                  {unreadCount > 0 && (
                    <span className="mobile-icon-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
                  )}
                </button>
              </div>
            </header>
          );
        })()}

        {/* PC Top Navigation */}
        <header className="top-nav glass-panel" style={{ display: isMobile ? 'none' : 'flex', overflow: 'visible', zIndex: 100 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
            <div 
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} 
              style={{ cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.03)' }}
            >
              <Menu size={20} color="var(--text-tertiary)" />
            </div>
            <h2 style={{ fontSize: '18px', margin: 0, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.025em' }}>
              {activeMenu.charAt(0).toUpperCase() + activeMenu.slice(1)}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button 
               onClick={() => setIsCompactView(!isCompactView)}
               style={{ background: 'rgba(255,255,255,0.60)', border: '1px solid var(--border-strong)', padding: '7px 13px', borderRadius: '10px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '12.5px', transition: 'all 0.2s', backdropFilter: 'blur(10px)' }}
               onMouseOver={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.88)'}
               onMouseOut={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.60)'}
            >
               <AlignJustify size={14} /> {isCompactView ? "Cozy View" : "Compact View"}
            </button>
            <button 
               onClick={lockSystem}
               style={{ background: 'rgba(255,255,255,0.60)', border: '1px solid var(--border-strong)', padding: '7px 13px', borderRadius: '10px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '12.5px', transition: 'all 0.2s', backdropFilter: 'blur(10px)' }}
               onMouseOver={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.88)'}
               onMouseOut={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.60)'}
            >
               <Lock size={14} /> Lock OS
            </button>
            <div 
              onClick={() => window.dispatchEvent(new CustomEvent('open-command-palette'))}
              style={{ display: 'flex', alignItems: 'center', background: 'rgba(210,222,238,0.45)', border: '1px solid rgba(180,200,225,0.42)', borderRadius: '11px', padding: '7px 13px', width: '270px', backdropFilter: 'blur(12px)', gap: '8px', cursor: 'pointer' }}
            >
              <Search size={15} color="var(--text-hint)" />
              <input 
                type="text" 
                placeholder="Search tasks, users, clients..."
                readOnly
                style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif', cursor: 'pointer', pointerEvents: 'none' }}
              />
            </div>
          <div style={{ position: 'relative', cursor: 'pointer' }} onClick={() => setActiveMenu('notifications')}>
              <div className="matte-3d" style={{ width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '12px' }}>
                <Bell size={20} color={unreadCount > 0 ? "var(--orange)" : "var(--text-primary)"} className={unreadCount > 0 ? "island-bell-ring" : ""} />
              </div>
              {unreadCount > 0 && (
                <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '18px', height: '18px', background: 'var(--color-deep-orange)', borderRadius: '9px', border: '2px solid var(--bg-matte)', fontSize: '10px', fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px' }}>{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
            </div>
            
            {/* Control Center Toggle */}
            <div style={{ position: 'relative' }}>
              <div 
                className="matte-3d" 
                onClick={(e) => { e.stopPropagation(); setIsControlCenterOpen(!isControlCenterOpen); }}
                style={{ cursor: 'pointer', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '12px', background: isControlCenterOpen ? 'var(--blue)' : 'var(--bg-matte)', color: isControlCenterOpen ? 'white' : 'var(--text-primary)' }}
              >
                <Settings2 size={20} />
              </div>
              <ControlCenter isOpen={isControlCenterOpen} onClose={() => setIsControlCenterOpen(false)} logout={logout} />
            </div>
          </div>
        </header>

        {/* Dynamic Workspace Content */}
        <main ref={mainScrollRef} className={`main-content glass-panel ${isFullHeight ? 'full-height-mobile' : ''}`} style={{ flex: 1, overflowY: 'auto', position: 'relative', padding: isMobile ? (isFullHeight ? '0' : '16px') : '30px' }}>
          <GlobalErrorBoundary key={activeMenu}>
            {!hasPageAccess(userData, activeMenu) ? (
              <div style={{ padding: '40px 20px', textAlign: 'center', maxWidth: 420, margin: '40px auto', background: '#FFFFFF', borderRadius: 20, border: '1px solid rgba(15,23,42,0.08)', boxShadow: '0 4px 16px rgba(15,23,42,0.05)' }}>
                <Lock size={34} color="#EF4444" style={{ marginBottom: 12 }} />
                <h3 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: '#0F172A' }}>Access Restricted</h3>
                <p style={{ margin: '0 0 16px', fontSize: 13.5, color: '#64748B' }}>
                  You do not have permission to view this page. Contact an Admin to request access.
                </p>
                <button type="button" onClick={() => setActiveMenu('dashboard')} style={{ border: 'none', borderRadius: 12, padding: '10px 18px', background: '#0066CC', color: '#FFFFFF', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>
                  Back to Dashboard
                </button>
              </div>
            ) : (
              <MotionPage pageKey={activeMenu} direction={navDirection} fullHeight={isFullHeight || ['evoboard', 'clients', 'calendar'].includes(activeMenu)}>
                <Suspense
                  fallback={
                    <div style={{ flex: 1, minHeight: 240, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <LumaSpin size={38} stroke={2.6} duration={2.1} variant="light" />
                    </div>
                  }
                >
                  {activeMenu === 'dashboard' && <Dashboard />}
                  {activeMenu === 'linkhub' && <LinkHub />}
                  {activeMenu === 'myday' && <MyDay />}
                  {activeMenu === 'evonotes' && <EvoNotes />}
                  {activeMenu === 'clients' && <ClientManagement />}
                  {activeMenu === 'evoboard' && <EvoBoard />}
                  {activeMenu === 'meetings' && <Meetings />}
                  {activeMenu === 'whatsapp' && <WhatsApp />}
                  {activeMenu === 'mailbox' && <Mailbox />}
                  {activeMenu === 'team' && <TeamDirectory />}
                  {activeMenu === 'calendar' && <CalendarView />}
                  {activeMenu === 'instant' && <InstantWork />}
                  {activeMenu === 'settings' && <SystemSettings />}
                  {activeMenu === 'notifications' && <NotificationCenter />}
                  {activeMenu === 'sessionlogs' && <SessionLogs />}
                  {activeMenu === 'noticeboard' && <NoticeBoard />}
                  {activeMenu === 'performance' && <PerformancePage />}
                  {activeMenu === 'reports' && <ReportsPage />}
                  {activeMenu === 'analytics' && <AdvancedAnalytics />}
                  {activeMenu === 'database' && <DatabaseView />}
                  {activeMenu === 'archive' && <ArchiveTrash />}
                  {activeMenu === 'errorlogs' && <ErrorLogsPage />}
                  {activeMenu === 'alarms' && <WorkAlarms />}
                  {activeMenu === 'devicesync' && <DeviceSyncHub />}
                </Suspense>
              </MotionPage>
            )}
          </GlobalErrorBoundary>
        </main>
      </div>

      {/* ══ MOBILE FAB — context-aware primary action button ══ */}
      {isMobile && (
        ['evonotes', 'mailbox'].includes(activeMenu) ||
        (['clients', 'noticeboard', 'evoboard', 'team', 'instant'].includes(activeMenu) && canEditPage(userData, activeMenu))
      ) && (
        <button
          className="mobile-fab"
          aria-label="New item"
          onClick={() => {
            const eventMap = {
              evoboard:    'mobile-fab-evoboard',
              clients:     'mobile-fab-clients',
              evonotes:    'mobile-fab-evonotes',
              noticeboard: 'mobile-fab-noticeboard',
              mailbox:     'mobile-fab-mailbox',
              team:        'mobile-fab-team',
              instant:     'mobile-fab-instant',
            };
            window.dispatchEvent(new CustomEvent(eventMap[activeMenu]));
          }}
        >
          <Plus size={26} />
        </button>
      )}

      {/* ══════════════════════════════════════════════
           MOBILE BOTTOM NAVIGATION BAR (NATIVE STYLE — morphing spring pill + auto-hide on keyboard)
          ══════════════════════════════════════════════ */}
      {isMobile && !isKeyboardOpen && (
        <nav className="mobile-bottom-nav" role="navigation" aria-label="Main navigation">
          {/* Home (Long-press -> Nova 3D AI) */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            className={`mobile-nav-tab ${activeMenu === 'dashboard' ? 'active' : ''}`}
            {...navLongPress.bind(() => window.dispatchEvent(new CustomEvent('open-nova')))}
            onClick={navLongPress.guardClick(() => mobileNavNavigate('dashboard'))}
            aria-label="Dashboard"
          >
            <div className="mobile-nav-tab__icon-wrap" style={{ position: 'relative' }}>
              {activeMenu === 'dashboard' && !isMobileMoreOpen && (
                <motion.div
                  layoutId="evo-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{ position: 'absolute', inset: '-3px -12px', borderRadius: 14, background: 'rgba(0, 102, 204, 0.12)', zIndex: -1 }}
                />
              )}
              <Home size={22} strokeWidth={activeMenu === 'dashboard' ? 2.4 : 1.9} color={activeMenu === 'dashboard' ? 'var(--blue)' : '#64748B'} />
            </div>
            <span className="mobile-nav-tab__label" style={{ color: activeMenu === 'dashboard' ? 'var(--blue)' : '#64748B' }}>Home</span>
          </motion.button>

          {/* Tasks — Tap opens EvoBoard; Tap again OR Long-Press opens EvoBoard 7-Views & Quick Task Hub! */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            className={`mobile-nav-tab ${activeMenu === 'evoboard' ? 'active' : ''}`}
            {...navLongPress.bind(() => {
              if (activeMenu !== 'evoboard') mobileNavNavigate('evoboard');
              setTimeout(() => window.dispatchEvent(new CustomEvent('open-evoboard-hub')), 60);
            })}
            onClick={navLongPress.guardClick(() => {
              if (activeMenu === 'evoboard') {
                window.dispatchEvent(new CustomEvent('open-evoboard-hub'));
              } else {
                mobileNavNavigate('evoboard');
              }
            })}
            aria-label="Tasks"
          >
            <div className={`mobile-nav-tab__icon-wrap ${badges?.evoboard > 0 ? 'animate-icon-ring' : ''}`} style={{ position: 'relative' }}>
              {activeMenu === 'evoboard' && !isMobileMoreOpen && (
                <motion.div
                  layoutId="evo-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{ position: 'absolute', inset: '-3px -12px', borderRadius: 14, background: 'rgba(0, 102, 204, 0.12)', zIndex: -1 }}
                />
              )}
              <CheckSquare size={22} strokeWidth={activeMenu === 'evoboard' ? 2.4 : 1.9} color={activeMenu === 'evoboard' ? 'var(--blue)' : '#64748B'} />
              {badges?.evoboard > 0 && <span className="mobile-nav-badge" style={{ background: 'var(--color-deep-orange)' }}>{badges.evoboard > 9 ? '9+' : badges.evoboard}</span>}
            </div>
            <span className="mobile-nav-tab__label" style={{ color: activeMenu === 'evoboard' ? 'var(--blue)' : '#64748B' }}>Tasks</span>
          </motion.button>

          {/* Chat */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            className={`mobile-nav-tab ${activeMenu === 'whatsapp' || activeMenu === 'mailbox' ? 'active' : ''}`}
            onClick={() => mobileNavNavigate('whatsapp')}
            aria-label="Chat"
          >
            <div className={`mobile-nav-tab__icon-wrap ${badges?.whatsapp > 0 || badges?.mailbox > 0 ? 'animate-icon-ring' : ''}`} style={{ position: 'relative' }}>
              {(activeMenu === 'whatsapp' || activeMenu === 'mailbox') && !isMobileMoreOpen && (
                <motion.div
                  layoutId="evo-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{ position: 'absolute', inset: '-3px -12px', borderRadius: 14, background: 'rgba(0, 102, 204, 0.12)', zIndex: -1 }}
                />
              )}
              <MessageCircle size={22} strokeWidth={activeMenu === 'whatsapp' || activeMenu === 'mailbox' ? 2.4 : 1.9} color={activeMenu === 'whatsapp' || activeMenu === 'mailbox' ? 'var(--blue)' : '#64748B'} />
              {(badges?.whatsapp > 0 || badges?.mailbox > 0) && <span className="mobile-nav-badge">{(badges?.whatsapp || 0) + (badges?.mailbox || 0) > 9 ? '9+' : (badges?.whatsapp || 0) + (badges?.mailbox || 0)}</span>}
            </div>
            <span className="mobile-nav-tab__label" style={{ color: activeMenu === 'whatsapp' || activeMenu === 'mailbox' ? 'var(--blue)' : '#64748B' }}>Chat</span>
          </motion.button>

          {/* My Day (Long-press -> + Quick Task!) */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            className={`mobile-nav-tab ${activeMenu === 'myday' ? 'active' : ''}`}
            {...navLongPress.bind(() => window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } })))}
            onClick={navLongPress.guardClick(() => mobileNavNavigate('myday'))}
            aria-label="My Day"
          >
            <div className={`mobile-nav-tab__icon-wrap ${badges?.myday > 0 ? 'animate-icon-ring' : ''}`} style={{ position: 'relative' }}>
              {activeMenu === 'myday' && !isMobileMoreOpen && (
                <motion.div
                  layoutId="evo-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{ position: 'absolute', inset: '-3px -12px', borderRadius: 14, background: 'rgba(0, 102, 204, 0.12)', zIndex: -1 }}
                />
              )}
              <Target size={22} strokeWidth={activeMenu === 'myday' ? 2.4 : 1.9} color={activeMenu === 'myday' ? 'var(--blue)' : '#64748B'} />
              {badges?.myday > 0 && <span className="mobile-nav-badge">{badges.myday > 9 ? '9+' : badges.myday}</span>}
            </div>
            <span className="mobile-nav-tab__label" style={{ color: activeMenu === 'myday' ? 'var(--blue)' : '#64748B' }}>My Day</span>
          </motion.button>

          {/* More */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            className={`mobile-nav-tab ${isMobileMoreOpen ? 'active' : ''}`}
            onClick={() => setIsMobileMoreOpen(prev => !prev)}
            aria-label="More"
          >
            <div className="mobile-nav-tab__icon-wrap" style={{ position: 'relative' }}>
              {isMobileMoreOpen && (
                <motion.div
                  layoutId="evo-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{ position: 'absolute', inset: '-3px -12px', borderRadius: 14, background: 'rgba(0, 102, 204, 0.12)', zIndex: -1 }}
                />
              )}
              <MoreHorizontal size={22} strokeWidth={isMobileMoreOpen ? 2.4 : 1.9} color={isMobileMoreOpen ? 'var(--blue)' : '#64748B'} />
              {unreadCount > 0 && <span className="mobile-nav-badge" style={{ background: 'var(--color-deep-orange)' }}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
            </div>
            <span className="mobile-nav-tab__label" style={{ color: isMobileMoreOpen ? 'var(--blue)' : '#64748B' }}>More</span>
          </motion.button>
        </nav>
      )}

      {/* ══════════════════════════════════════════════
           MOBILE "MORE" SHEET — FAST 3-COL WORKSPACE HUB (Native Finger-Drag!)
          ══════════════════════════════════════════════ */}
      <MobileBottomSheet
        open={Boolean(isMobile && isMobileMoreOpen)}
        onClose={() => setIsMobileMoreOpen(false)}
        maxWidth="540px"
        maxHeight="88dvh"
        header={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '19px', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>Workspace Hub</div>
              <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{userData?.name || currentUser?.email} · {userData?.role || 'Member'}</div>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
              <button
                onClick={() => { setIsMobileMoreOpen(false); setIsControlCenterOpen(true); }}
                style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 11px', borderRadius: '12px', border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#0F172A', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                <Sliders size={14} /> Controls
              </button>
              {isNativeKotlinApp() && (
                <button
                  onClick={() => { setIsMobileMoreOpen(false); openNativePowerLab(); }}
                  style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 11px', borderRadius: '12px', border: 'none', background: 'linear-gradient(135deg, #0066CC, #004799)', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  <Shield size={14} /> Shield
                </button>
              )}
            </div>
          </div>
        }
      >
        <div style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom))' }}>

            {/* Fast 3-Column App Grid */}
            <div className="mobile-more-section-title">Quick Launch</div>
            <div className="mob-hub-grid">
              <button className="mob-hub-tile" onClick={() => { setIsMobileMoreOpen(false); window.dispatchEvent(new CustomEvent('open-give-work', { detail: { mode: 'single' } })); }}>
                <div className="mob-hub-tile__icon" style={{ background: 'linear-gradient(135deg, #059669, #10B981)', color: '#FFF' }}><Plus size={20} /></div>
                <span className="mob-hub-tile__label">Quick Task</span>
              </button>
              <button className="mob-hub-tile" onClick={() => { setIsMobileMoreOpen(false); window.dispatchEvent(new CustomEvent('open-nova')); }}>
                <div className="mob-hub-tile__icon" style={{ background: 'linear-gradient(135deg, #0066CC, #38BDF8)', color: '#FFF' }}><Zap size={20} /></div>
                <span className="mob-hub-tile__label">Nova 3D AI</span>
              </button>
              {hasPageAccess(userData, 'evoboard') && (
                <button className={`mob-hub-tile ${activeMenu === 'evoboard' ? 'active' : ''}`} onClick={() => mobileNavNavigate('evoboard')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(0,102,204,0.12)', color: '#0066CC' }}><Briefcase size={20} /></div>
                  {badges?.evoboard > 0 && <span className="mob-hub-tile__badge">{badges.evoboard > 9 ? '9+' : badges.evoboard}</span>}
                  <span className="mob-hub-tile__label">EvoBoard</span>
                </button>
              )}
              {hasPageAccess(userData, 'clients') && (
                <button className={`mob-hub-tile ${activeMenu === 'clients' ? 'active' : ''}`} onClick={() => mobileNavNavigate('clients')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(255,104,32,0.12)', color: '#FF6820' }}><Building2 size={20} /></div>
                  <span className="mob-hub-tile__label">Clients</span>
                </button>
              )}
              {hasPageAccess(userData, 'notifications') && (
                <button className={`mob-hub-tile ${activeMenu === 'notifications' ? 'active' : ''}`} onClick={() => mobileNavNavigate('notifications')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(255,59,48,0.12)', color: '#FF3B30' }}><Bell size={20} /></div>
                  {unreadCount > 0 && <span className="mob-hub-tile__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
                  <span className="mob-hub-tile__label">Alerts</span>
                </button>
              )}
              {hasPageAccess(userData, 'alarms') && (
                <button className={`mob-hub-tile ${activeMenu === 'alarms' ? 'active' : ''}`} onClick={() => mobileNavNavigate('alarms')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(255,104,32,0.14)', color: '#FF6820' }}><AlarmClock size={20} /></div>
                  <span className="mob-hub-tile__label">Alarms</span>
                </button>
              )}
              {hasPageAccess(userData, 'calendar') && (
                <button className={`mob-hub-tile ${activeMenu === 'calendar' ? 'active' : ''}`} onClick={() => mobileNavNavigate('calendar')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(0,122,255,0.12)', color: '#007AFF' }}><Calendar size={20} /></div>
                  <span className="mob-hub-tile__label">Calendar</span>
                </button>
              )}
              {hasPageAccess(userData, 'meetings') && (
                <button className={`mob-hub-tile ${activeMenu === 'meetings' ? 'active' : ''}`} onClick={() => mobileNavNavigate('meetings')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(139,92,246,0.12)', color: '#8B5CF6' }}><Video size={20} /></div>
                  <span className="mob-hub-tile__label">Meetings</span>
                </button>
              )}
              {hasPageAccess(userData, 'mailbox') && (
                <button className={`mob-hub-tile ${activeMenu === 'mailbox' ? 'active' : ''}`} onClick={() => mobileNavNavigate('mailbox')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(255,149,0,0.12)', color: '#FF9500' }}><Mail size={20} /></div>
                  <span className="mob-hub-tile__label">Mail</span>
                </button>
              )}
              {hasPageAccess(userData, 'noticeboard') && (
                <button className={`mob-hub-tile ${activeMenu === 'noticeboard' ? 'active' : ''}`} onClick={() => mobileNavNavigate('noticeboard')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(239,68,68,0.12)', color: '#EF4444' }}><AlertOctagon size={20} /></div>
                  <span className="mob-hub-tile__label">Notices</span>
                </button>
              )}
              {hasPageAccess(userData, 'evonotes') && (
                <button className={`mob-hub-tile ${activeMenu === 'evonotes' ? 'active' : ''}`} onClick={() => mobileNavNavigate('evonotes')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(245,158,11,0.12)', color: '#F59E0B' }}><FileText size={20} /></div>
                  <span className="mob-hub-tile__label">Evo Notes</span>
                </button>
              )}
              {hasPageAccess(userData, 'team') && (
                <button className={`mob-hub-tile ${activeMenu === 'team' ? 'active' : ''}`} onClick={() => mobileNavNavigate('team')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(52,199,89,0.12)', color: '#34C759' }}><Users size={20} /></div>
                  <span className="mob-hub-tile__label">Team</span>
                </button>
              )}
              {hasPageAccess(userData, 'linkhub') && (
                <button className={`mob-hub-tile ${activeMenu === 'linkhub' ? 'active' : ''}`} onClick={() => mobileNavNavigate('linkhub')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(0,150,136,0.12)', color: '#009688' }}><Notebook size={20} /></div>
                  <span className="mob-hub-tile__label">Link Hub</span>
                </button>
              )}
              {hasPageAccess(userData, 'instant') && (
                <button className={`mob-hub-tile ${activeMenu === 'instant' ? 'active' : ''}`} onClick={() => mobileNavNavigate('instant')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(255,104,32,0.12)', color: '#FF6820' }}><CheckSquare size={20} /></div>
                  <span className="mob-hub-tile__label">Instant</span>
                </button>
              )}
              {hasPageAccess(userData, 'devicesync') && (
                <button className={`mob-hub-tile ${activeMenu === 'devicesync' ? 'active' : ''}`} onClick={() => mobileNavNavigate('devicesync')}>
                  <div className="mob-hub-tile__icon" style={{ background: 'rgba(0,102,204,0.12)', color: '#0066CC' }}><Laptop size={20} /></div>
                  <span className="mob-hub-tile__label">PC Link</span>
                </button>
              )}
            </div>

            {/* Admin / Granted Analytics Section */}
            {(hasPageAccess(userData, 'performance') || hasPageAccess(userData, 'reports') || hasPageAccess(userData, 'analytics') || hasPageAccess(userData, 'sessionlogs') || hasPageAccess(userData, 'database') || hasPageAccess(userData, 'archive') || hasPageAccess(userData, 'errorlogs') || hasPageAccess(userData, 'settings')) && (
              <div className="mobile-more-section">
                <div className="mobile-more-section-title">Admin & Analytics</div>
                <div className="mob-more-group-card">
                  {hasPageAccess(userData, 'performance') && <MobileMoreItem id="more-performance" isActive={activeMenu === 'performance'} icon={<Trophy size={18} />} iconBg="rgba(245,158,11,0.12)" iconColor="#f59e0b" label="Performance Logs" onClick={() => mobileNavNavigate('performance')} />}
                  {hasPageAccess(userData, 'reports') && <MobileMoreItem id="more-reports" isActive={activeMenu === 'reports'} icon={<BarChart2 size={18} />} iconBg="rgba(0,96,223,0.12)" iconColor="var(--blue)" label="Reports" onClick={() => mobileNavNavigate('reports')} />}
                  {hasPageAccess(userData, 'analytics') && <MobileMoreItem id="more-analytics" isActive={activeMenu === 'analytics'} icon={<Activity size={18} />} iconBg="rgba(42,159,175,0.12)" iconColor="var(--teal)" label="Deep Analytics" onClick={() => mobileNavNavigate('analytics')} />}
                  {hasPageAccess(userData, 'sessionlogs') && <MobileMoreItem id="more-sessionlogs" isActive={activeMenu === 'sessionlogs'} icon={<Activity size={18} />} iconBg="rgba(42,159,175,0.12)" iconColor="var(--teal)" label="System Audits" onClick={() => mobileNavNavigate('sessionlogs')} />}
                  {hasPageAccess(userData, 'database') && <MobileMoreItem id="more-database" isActive={activeMenu === 'database'} icon={<Database size={18} />} iconBg="rgba(139,92,246,0.12)" iconColor="#8b5cf6" label="Database" onClick={() => mobileNavNavigate('database')} />}
                  {hasPageAccess(userData, 'archive') && <MobileMoreItem id="more-archive" isActive={activeMenu === 'archive'} icon={<Archive size={18} />} iconBg="rgba(100,100,100,0.12)" iconColor="var(--text-secondary)" label="Data Archive" onClick={() => mobileNavNavigate('archive')} />}
                  {hasPageAccess(userData, 'errorlogs') && <MobileMoreItem id="more-errorlogs" isActive={activeMenu === 'errorlogs'} icon={<AlertOctagon size={18} />} iconBg="rgba(200,32,32,0.12)" iconColor="var(--red)" label="Error Logs" onClick={() => mobileNavNavigate('errorlogs')} />}
                  {hasPageAccess(userData, 'settings') && <MobileMoreItem id="more-settings" isActive={activeMenu === 'settings'} icon={<Settings size={18} />} iconBg="rgba(0,96,223,0.10)" iconColor="var(--blue)" label="Settings" onClick={() => mobileNavNavigate('settings')} />}
                </div>
              </div>
            )}

            {/* Account */}
            <div className="mobile-more-section">
              <div className="mobile-more-section-title">Account</div>
              <div className="mob-more-group-card">
                <MobileMoreItem id="more-updates" isActive={false} icon={<Activity size={18} />} iconBg="rgba(0,122,255,0.12)" iconColor="#007AFF" label={`App Updates (v${APP_VERSION})`} onClick={() => { setIsMobileMoreOpen(false); window.dispatchEvent(new CustomEvent('evorise-open-update-modal')); }} />
                <MobileMoreItem id="more-lock" isActive={false} icon={<Lock size={18} />} iconBg="rgba(240,115,32,0.12)" iconColor="var(--orange)" label="Lock Workspace" onClick={() => { lockSystem(); setIsMobileMoreOpen(false); }} />
                <MobileMoreItem id="more-signout" isActive={false} icon={<LogOut size={18} />} iconBg="rgba(200,32,32,0.10)" iconColor="var(--red)" label="Sign Out" onClick={() => { logout(); setIsMobileMoreOpen(false); }} />
              </div>
            </div>

            <div style={{ height: '16px' }} />
        </div>
      </MobileBottomSheet>

      {/* ══════════════════════════════════════════════
           MOBILE "TASKS" MENU
          ══════════════════════════════════════════════ */}
      {isMobile && isTasksMenuOpen && createPortal(
        <>
          <div className="mobile-more-overlay" onClick={() => setIsTasksMenuOpen(false)} />
          <div className="mobile-more-sheet">
            <div className="mobile-more-sheet__handle" />
            <div className="mobile-more-sheet__header">Select Task Module</div>

            <div className="mobile-more-section">
              <div className="mob-more-group-card">
                {isAdmin && (
                  <MobileMoreItem 
                    id="tasks-evoboard" 
                    isActive={activeMenu === 'evoboard'} 
                    icon={<Briefcase size={18} />} 
                    iconBg="rgba(42,159,175,0.12)" 
                    iconColor="var(--teal)" 
                    label="EvoBoard" 
                    badge={badges?.evoboard > 0 ? badges.evoboard : null}
                    onClick={() => mobileNavNavigate('evoboard')} 
                  />
                )}
                <MobileMoreItem 
                  id="tasks-instant" 
                  isActive={activeMenu === 'instant'} 
                  icon={<CheckSquare size={18} />} 
                  iconBg="rgba(0,102,204,0.12)" 
                  iconColor="var(--color-ocean-blue)" 
                  label="Instant Work & Timers" 
                  badge={badges?.instant > 0 ? badges.instant : null}
                  onClick={() => mobileNavNavigate('instant')} 
                />
                <MobileMoreItem 
                  id="tasks-calendar" 
                  isActive={activeMenu === 'calendar'} 
                  icon={<Calendar size={18} />} 
                  iconBg="rgba(255,104,32,0.12)" 
                  iconColor="#FF6820" 
                  label="Deadlines & Calendar" 
                  onClick={() => mobileNavNavigate('calendar')} 
                />
                <MobileMoreItem 
                  id="tasks-alarms" 
                  isActive={activeMenu === 'alarms'} 
                  icon={<AlarmClock size={18} />} 
                  iconBg="rgba(255,59,48,0.12)" 
                  iconColor="#FF3B30" 
                  label="Work Alarms & Wake-Up" 
                  onClick={() => mobileNavNavigate('alarms')} 
                />
                <MobileMoreItem 
                  id="tasks-quick-create" 
                  isActive={false} 
                  icon={<Plus size={18} />} 
                  iconBg="rgba(52,199,89,0.12)" 
                  iconColor="#34C759" 
                  label="Quick Create Task" 
                  onClick={() => { setIsTasksMenuOpen(false); window.dispatchEvent(new CustomEvent('open-command-palette', { detail: { mode: 'create' } })); }} 
                />
              </div>
            </div>
            
            <div style={{ height: '20px' }} />
          </div>
        </>, document.body
      )}

      <GlobalToastOverlay />
      <UndoToast />
      {isMobile && (
        <ControlCenter isOpen={isControlCenterOpen} onClose={() => setIsControlCenterOpen(false)} logout={logout} />
      )}
      {isProfileModalOpen && (
        <UserProfileModal userData={userData} onClose={() => setIsProfileModalOpen(false)} />
      )}
      {!activeWebRTCCall && <GlobalCallOverlay />}
      {activeWebRTCCall && (
        <Suspense fallback={null}>
          <WebRTCCallRoom 
            roomId={activeWebRTCCall.roomId} 
            callType={activeWebRTCCall.type} 
            onLeave={() => setActiveWebRTCCall(null)} 
          />
        </Suspense>
      )}
      <GlobalCommandPalette />
      <UnifiedCreateWorkModal />
      <ServiceStageManagerModal />
      <NovaAssistant />
      <GlobalDataInspector />
      <TaskReminderService />
      <DeliverySyncService />
      <DynamicIsland />
      <DeviceSyncListener />
      <GlobalHotkeys />
      <InstallAppPrompt />
      <AppUpdatePrompt userData={userData} activeMenu={activeMenu} />
    </div>
  );
};

const MenuButton = ({ icon, label, isActive, onClick, badge, isCollapsed }) => {
  return (
    <button 
      className="menu-button"
      onClick={onClick}
      title={isCollapsed ? label : ""}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: isCollapsed ? 'center' : 'space-between',
        width: '100%',
        padding: isCollapsed ? 'var(--menu-padding-collapsed, 10px 0)' : 'var(--menu-padding, 9px 12px)',
        border: '1px solid transparent',
        borderRadius: '10px',
        background: isActive
          ? 'rgba(0, 96, 223, 0.10)'
          : 'transparent',
        color: isActive ? 'var(--blue)' : 'var(--text-secondary)',
        cursor: 'pointer',
        transition: 'all 0.18s ease',
        fontWeight: isActive ? 700 : 500,
        borderColor: isActive ? 'rgba(0, 96, 223, 0.18)' : 'transparent',
        textAlign: 'left',
        fontFamily: 'Inter, sans-serif'
      }}
      onMouseOver={(e) => {
        if (!isActive) {
          e.currentTarget.style.background = 'rgba(0,0,0,0.04)';
          e.currentTarget.style.color = 'var(--text-primary)';
        }
      }}
      onMouseOut={(e) => {
        if (!isActive) {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = 'var(--text-secondary)';
        }
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: isCollapsed ? 'center' : 'flex-start', width: isCollapsed ? '100%' : 'auto' }}>
        <span className={badge != null && Number(badge) > 0 ? "island-bell-ring" : ""} style={{
          color: (badge != null && Number(badge) > 0) ? 'var(--orange)' : (isActive ? 'var(--blue)' : 'var(--text-hint)'),
          display: 'flex',
          flexShrink: 0,
          transition: 'color 0.18s'
        }}>{icon}</span>
        {!isCollapsed && <span style={{ fontSize: '13px', letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>{label}</span>}
      </div>
      {!isCollapsed && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          {badge != null && (
            <span style={{
              minWidth: '18px', height: '18px',
              background: 'var(--grad-orange)',
              color: 'white', borderRadius: '9px',
              fontSize: '10px', fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '0 4px',
              boxShadow: '0 2px 6px var(--orange-glow)'
            }}>
              {badge > 99 ? '99+' : badge}
            </span>
          )}
          {isActive && <ChevronRight size={14} style={{ color: 'var(--blue)', opacity: 0.6 }} />}
        </div>
      )}
    </button>
  );
};

// ─── MobileMoreItem: used in the "More" bottom sheet ───────────────────────
const MobileMoreItem = ({ id, icon, iconBg, iconColor, label, badge, onClick, isActive }) => (
  <button id={id} className={`mobile-more-item ${isActive ? 'active' : ''}`} onClick={onClick} style={{ background: isActive ? 'rgba(0,122,255,0.08)' : 'transparent', position: 'relative' }}>
    {isActive && <div style={{ position: 'absolute', left: 0, top: '10%', bottom: '10%', width: '4px', background: '#007aff', borderRadius: '0 4px 4px 0' }} />}
    <div className="mobile-more-item__icon" style={{ background: iconBg, color: iconColor }}>
      {icon}
    </div>
    <span className="mobile-more-item__label" style={{ fontWeight: isActive ? 700 : 500, color: isActive ? 'var(--blue)' : 'inherit' }}>{label}</span>
    {badge != null && (
      <span className="mobile-more-item__badge">{badge > 99 ? '99+' : badge}</span>
    )}
    <ChevronRight size={16} className="mobile-more-item__chevron" style={{ color: isActive ? 'var(--blue)' : '#C6C6C8' }} />
  </button>
);

export default App;
