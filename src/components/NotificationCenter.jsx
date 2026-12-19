import React, { useState } from 'react';
import { useNotifications } from '../contexts/NotificationContext';
import { useAuth } from '../contexts/AuthContext';
import { Bell, CheckCheck, Trash2, Clock, AlertTriangle, CheckCircle, Info, XCircle, Send, RefreshCw, Filter, BellOff, X, Shield, Volume2, Zap } from 'lucide-react';
import Pagination from './Pagination';
import MobileExpandableText from './MobileExpandableText';
import { useIsMobile } from '../hooks/useIsMobile';
import { isNativeKotlinApp, openNativePowerLab, getNativeShieldHealth } from '../utils/nativeAlertBridge';
import { isUserAdmin, canEditPage } from '../utils/permissions';

const TYPE_CONFIG = {
  info:     { color: '#0b57d0', bg: 'rgba(11,87,208,0.08)',   icon: <Info size={16}/>,          label: 'Info'    },
  success:  { color: '#137333', bg: 'rgba(19,115,51,0.08)',   icon: <CheckCircle size={16}/>,   label: 'Success' },
  warning:  { color: '#e37400', bg: 'rgba(227,116,0,0.08)',   icon: <AlertTriangle size={16}/>, label: 'Warning' },
  error:    { color: '#c5221f', bg: 'rgba(197,34,31,0.08)',   icon: <XCircle size={16}/>,       label: 'Error'   },
  reminder: { color: '#7b1fa2', bg: 'rgba(123,31,162,0.08)', icon: <Clock size={16}/>,          label: 'Reminder'},
  critical: { color: '#ff3b30', bg: 'rgba(255,59,48,0.12)',   icon: <Zap size={16}/>,           label: 'Critical Alarm' },
  'voice-announcement': { color: '#7c3aed', bg: 'rgba(124,58,237,0.10)', icon: <Volume2 size={16}/>, label: 'Voice TTS' },
};

const NotificationCenter = () => {
  const { currentUser, userData } = useAuth();
  const canBroadcast = isUserAdmin(userData) || canEditPage(userData, 'notifications');
  const isMobile = useIsMobile();
  const {
    notifications, unreadCount, badges,
    markAsRead, markAllAsRead,
    deleteNotification, deleteAllNotifications,
    sendNotification, sendReminder,
    popupsMuted, setPopupsMuted
  } = useNotifications();

  const [filter, setFilter] = useState('all');   // 'all' | 'unread' | 'info' | 'warning' | 'reminder'
  const [composeOpen, setComposeOpen] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', type: 'info', module: 'evoboard', targetUid: 'all', speakAloud: false, fullScreen: false, persistentEscalation: false });
  const [sending, setSending] = useState(false);
  const [pushTestStatus, setPushTestStatus] = useState('');
  const [pushTesting, setPushTesting] = useState(false);
  const nativeActive = isNativeKotlinApp();
  const shieldHealth = React.useMemo(() => (nativeActive ? getNativeShieldHealth() : null), [nativeActive, filter]);
  const pushDiag = React.useMemo(() => {
    if (!nativeActive || !window.EvoriseNative?.getPushDiagnosticsJson) return null;
    try {
      return JSON.parse(window.EvoriseNative.getPushDiagnosticsJson());
    } catch {
      return null;
    }
  }, [nativeActive, pushTestStatus]);

  const handleTestPushMyPhone = async () => {
    if (!currentUser?.uid || pushTesting) return;
    setPushTesting(true);
    setPushTestStatus('Syncing FCM token & testing push...');
    try {
      const nativeTok = window.EvoriseNative?.getFcmToken?.();
      const testNotifId = `test_${Date.now()}`;
      const { doc: fsDoc, setDoc: fsSetDoc, arrayUnion: fsArrayUnion, serverTimestamp: fsServerTimestamp } = await import('firebase/firestore');
      const { db: fsDb } = await import('../firebase');
      if (nativeTok) {
        await fsSetDoc(fsDoc(fsDb, 'users', currentUser.uid), {
          fcmTokens: fsArrayUnion(nativeTok),
          lastFcmTokenAt: Date.now(),
        }, { merge: true });
      } else {
        try { window.EvoriseNative?.retryFcmRegistration?.(); } catch { /* ignore */ }
      }
      // Write a real Firestore notification doc with shared ID so Live Shield delivers instantly even if GMS FCM is offline
      await fsSetDoc(fsDoc(fsDb, 'notifications', testNotifId), {
        title: 'Evorise Push Test',
        body: 'Real background push delivery is active on your phone!',
        type: 'reminder',
        module: 'notifications',
        targetUid: currentUser.uid,
        readBy: [],
        deletedBy: [],
        createdAt: fsServerTimestamp(),
      });
      const pushUrl = window.location.hostname === 'localhost' || window.location.protocol === 'file:'
        ? 'https://evorise-workspace.netlify.app/.netlify/functions/sendPush'
        : '/.netlify/functions/sendPush';
      const res = await fetch(pushUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Evorise Push Test',
          body: 'Real background push delivery is active on your phone!',
          targetUid: currentUser.uid,
          data: { type: 'reminder', module: 'notifications', id: testNotifId },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success && data.successCount > 0) {
        setPushTestStatus(`Dual-Channel Push Sent (Live Shield + Google FCM to ${data.successCount} device(s))`);
      } else if (data.message && data.message.includes('No tokens')) {
        setPushTestStatus('Sent via Live Shield (reopen app once for Google FCM)');
      } else {
        setPushTestStatus(data.error || data.message || `Server status ${res.status}`);
      }
    } catch (err) {
      setPushTestStatus(`Push test failed: ${err?.message || 'Network error'}`);
    } finally {
      setPushTesting(false);
    }
  };

  const filtered = notifications.filter(n => {
    if (filter === 'unread') return !n.readBy?.includes(currentUser?.uid);
    if (filter !== 'all') return n.type === filter;
    return true;
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const paginatedNotifications = React.useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [filtered, currentPage, itemsPerPage]);

  const handleSend = async (e) => {
    e.preventDefault();
    setSending(true);
    await sendNotification(form);
    setForm({ title: '', body: '', type: 'info', module: 'evoboard', targetUid: 'all', speakAloud: false, fullScreen: false, persistentEscalation: false });
    setComposeOpen(false);
    setSending(false);
  };

  const moduleLabels = {
    evoboard: 'Evo Board', mailbox: 'Mail', whatsapp: 'Chat',
    calendar: 'Calendar', clients: 'Clients', instant: 'Instant Work',
    team: 'Team', dashboard: 'Dashboard'
  };

  // ── MOBILE RENDER ───────────────────────────────────────────
  if (isMobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'transparent' }}>
        
        {/* ── Compact Utility Bar (No Double Header) ──────── */}
        <div style={{ padding: '0 0 12px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#64748B' }}>
            {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount > 1 ? 's' : ''}` : 'All alerts caught up'}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => setPopupsMuted(!popupsMuted)}
              style={{
                background: popupsMuted ? 'rgba(234,88,12,0.14)' : 'rgba(0,102,204,0.10)',
                color: popupsMuted ? '#EA580C' : '#0066CC',
                border: 'none',
                padding: '7px 10px',
                borderRadius: '10px',
                fontSize: '12px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {popupsMuted ? <BellOff size={13} /> : <Bell size={13} />}
              {popupsMuted ? 'Popups Off' : 'Popups On'}
            </button>
            {unreadCount > 0 && (
              <button onClick={markAllAsRead} style={{ background: 'rgba(19,115,51,0.12)', color: '#137333', border: 'none', padding: '7px 12px', borderRadius: '10px', fontSize: '12px', fontWeight: 700 }}>Read All</button>
            )}
            {notifications.length > 0 && (
              <button onClick={deleteAllNotifications} style={{ background: 'rgba(197,34,31,0.10)', color: '#c5221f', border: 'none', padding: '7px 12px', borderRadius: '10px', fontSize: '12px', fontWeight: 700 }}>Clear</button>
            )}
          </div>
        </div>

        {/* ── Native Alert Shield & Power Lab Upgrade Banner ──────── */}
        {nativeActive && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                padding: '10px 12px',
                border: '1px solid rgba(15,23,42,0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
                  Phone Push Status: {pushDiag?.nativeAuthReady && pushDiag?.hasFcmToken
                    ? 'Dual-Channel Ready (FCM + Live Shield)'
                    : pushDiag?.nativeAuthReady
                      ? 'Live Shield Ready'
                      : pushDiag?.hasFcmToken
                        ? 'FCM Ready'
                        : 'Connecting...'}
                </div>
                <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                  {pushTestStatus || (pushDiag?.fcmError ? `FCM note: ${pushDiag.fcmError}` : 'Tap Test Push to verify closed-app delivery')}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => {
                    try { window.EvoriseNative?.openOemAutostartSettings?.(); } catch { /* ignore */ }
                  }}
                  style={{
                    background: 'rgba(15,23,42,0.07)',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: 9,
                    padding: '7px 9px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Autostart
                </button>
                <button
                  type="button"
                  disabled={pushTesting}
                  onClick={handleTestPushMyPhone}
                  style={{
                    background: '#0066CC',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 9,
                    padding: '7px 11px',
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {pushTesting ? 'Testing...' : 'Test Push'}
                </button>
              </div>
            </div>
          </div>
        )}
        {nativeActive && (
          <div
            onClick={() => openNativePowerLab()}
            style={{
              marginBottom: '14px',
              padding: '12px 14px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #0066CC, #004499)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(0,102,204,0.24)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(255,255,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Shield size={20} color="#FFFFFF" />
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700 }}>
                  Alert Shield Active • {shieldHealth?.scorePercent ?? 100}% Ready
                </div>
                <div style={{ fontSize: '12px', opacity: 0.86 }}>
                  Tap to open Power Lab, Voice TTS, Alarms &amp; Rules
                </div>
              </div>
            </div>
            <span style={{ fontSize: '12px', fontWeight: 700, background: '#FF6820', padding: '5px 10px', borderRadius: '999px', flexShrink: 0 }}>
              Power Lab
            </span>
          </div>
        )}

        {/* ── Module Badge Summary ──────── */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', overflowX: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none', paddingBottom: '4px' }}>
          {Object.entries(badges).filter(([, count]) => count > 0).map(([mod, count]) => (
            <div key={mod} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'rgba(11,87,208,0.08)', borderRadius: '16px', border: '1px solid rgba(11,87,208,0.2)', flexShrink: 0 }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#0b57d0' }}>{moduleLabels[mod] || mod}</span>
              <span style={{ background: '#0b57d0', color: 'white', fontSize: '10px', fontWeight: 700, borderRadius: '10px', padding: '2px 6px' }}>{count}</span>
            </div>
          ))}
          {Object.keys(badges).filter(k => badges[k] > 0).length === 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'rgba(19,115,51,0.06)', borderRadius: '16px', border: '1px solid rgba(19,115,51,0.15)', flexShrink: 0 }}>
              <CheckCircle size={14} color="#137333"/>
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#137333' }}>No pending alerts</span>
            </div>
          )}
        </div>

        {/* ── Filter Segmented Control ──────── */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', overflowX: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none', paddingBottom: '4px' }}>
          {['all', 'unread', 'critical', 'warning', 'reminder', 'voice-announcement', 'info', 'success', 'error'].map(f => (
            <button key={f} onClick={() => setFilter(f)} style={{ padding: '8px 16px', borderRadius: '20px', border: filter === f ? '1px solid #000' : '1px solid #D1D1D6', cursor: 'pointer', fontWeight: 600, fontSize: '14px', background: filter === f ? '#000000' : '#FFFFFF', color: filter === f ? '#FFFFFF' : '#000000', transition: 'all 0.15s', textTransform: 'capitalize', whiteSpace: 'nowrap', flexShrink: 0 }}>
              {f === 'all' ? 'All' : f === 'voice-announcement' ? 'Voice TTS' : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        {/* ── Native Inset Grouped List (Fixed padding + Pagination) ── */}
        <div style={{ flex: 1, overflowY: 'auto', margin: '0 -16px', padding: '0 16px 110px' }}>
          <div style={{ background: '#FFFFFF', borderRadius: '12px', overflow: 'hidden' }}>
            {paginatedNotifications.length === 0 ? (
              <div style={{ padding: '40px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <BellOff size={40} color="#C6C6C8" />
                <p style={{ margin: 0, fontSize: '17px', fontWeight: 400, color: '#8E8E93' }}>No alerts found</p>
              </div>
            ) : paginatedNotifications.map((notif, index) => {
              const cfg = TYPE_CONFIG[notif.type] || TYPE_CONFIG.info;
              const isRead = notif.readBy?.includes(currentUser?.uid);
              const time = notif.createdAt?.toDate?.();
              
              return (
                <div key={notif.id} onClick={() => {
                  if (!isRead) markAsRead(notif.id);
                  const targetTaskId = notif.actionUrl || notif.reminderFor;
                  if (targetTaskId) {
                    window.__pendingOpenTaskId = targetTaskId;
                  }
                  if (notif.module === 'nova') {
                    window.dispatchEvent(new CustomEvent('open-nova-assistant'));
                  } else if (notif.module) {
                    const modMap = { chat: 'whatsapp', alarm: 'alarms', alerts: 'notifications' };
                    const targetMenu = modMap[notif.module.toLowerCase()] || notif.module;
                    window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: targetMenu } }));
                  } else if (targetTaskId) {
                    window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: 'evoboard' } }));
                  }
                  if (targetTaskId) {
                    setTimeout(() => window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId: targetTaskId } })), 150);
                    setTimeout(() => window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId: targetTaskId } })), 500);
                  }
                }} style={{ padding: '16px', display: 'flex', gap: '12px', cursor: 'pointer', borderBottom: index < paginatedNotifications.length - 1 ? '0.5px solid #E5E5EA' : 'none', background: isRead ? '#FFFFFF' : 'rgba(0,122,255,0.04)', position: 'relative' }}>
                  
                  {!isRead && <div style={{ position: 'absolute', top: '22px', right: '16px', width: '8px', height: '8px', borderRadius: '4px', background: cfg.color }} />}

                  {/* Icon */}
                  <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: cfg.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', color: cfg.color, flexShrink: 0 }}>
                    {cfg.icon}
                  </div>

                  <div style={{ flex: 1, minWidth: 0, paddingRight: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                      <span style={{ fontWeight: isRead ? 500 : 600, fontSize: '16px', color: '#000000', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{notif.title}</span>
                      <span style={{ fontSize: '12px', color: '#8E8E93', flexShrink: 0, marginLeft: '8px' }}>{time ? time.toLocaleString(undefined, { hour: '2-digit', minute: '2-digit' }) : 'Now'}</span>
                    </div>
                    <div style={{ marginBottom: '6px' }}>
                      <MobileExpandableText
                        text={notif.body}
                        title={notif.title || 'Alert Details'}
                        maxLines={2}
                        threshold={80}
                        useSheet={true}
                        fontSize={13.5}
                        color="#64748B"
                      />
                    </div>
                    
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      {notif.module && (
                        <span style={{ fontSize: '11px', fontWeight: 600, color: cfg.color, background: cfg.bg, padding: '2px 8px', borderRadius: '6px' }}>{moduleLabels[notif.module] || notif.module}</span>
                      )}
                      
                      <button onClick={(e) => { e.stopPropagation(); deleteNotification(notif.id); }} style={{ padding: '4px', background: 'transparent', border: 'none', color: '#C6C6C8', cursor: 'pointer' }}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {filtered.length > itemsPerPage && (
            <div style={{ paddingTop: 12 }}>
              <Pagination
                currentPage={currentPage}
                totalItems={filtered.length}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={(val) => { setItemsPerPage(val); setCurrentPage(1); }}
              />
            </div>
          )}
        </div>

        {/* Compose FAB (Admin / Permitted Broadcast Only) */}
        {canBroadcast && (
          <button className="mobile-fab" aria-label="New Alert" onClick={() => setComposeOpen(true)}>
            <Send size={24} color="#FFFFFF" />
          </button>
        )}

        {/* ── Compose Modal ────────────────────────────────────────────────────── */}
        {composeOpen && (
          <div onClick={() => setComposeOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 9999, display: 'flex', alignItems: 'flex-end' }}>
            <div onClick={e => e.stopPropagation()} className="mob-sheet" style={{ width: '100%', maxHeight: '90vh', background: '#F2F2F7', borderRadius: '12px 12px 0 0', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              
              {/* Sheet header */}
              <div className="mob-sheet__nav">
                <button onClick={() => setComposeOpen(false)} style={{ background: 'none', border: 'none', fontSize: '17px', color: '#007AFF', padding: 0, fontWeight: 400 }}>Cancel</button>
                <span style={{ fontSize: '17px', fontWeight: 600, color: '#000000' }}>New Alert</span>
                <button onClick={handleSend} disabled={sending} style={{ background: 'none', border: 'none', fontSize: '17px', color: sending ? '#8E8E93' : '#007AFF', padding: 0, fontWeight: 600 }}>Send</button>
              </div>

              {/* Sheet body */}
              <div className="mob-sheet__body" style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ background: '#FFFFFF', borderRadius: '10px', overflow: 'hidden' }}>
                  <input value={form.title} onChange={e => setForm({...form, title: e.target.value})} placeholder="Title" style={{ width: '100%', padding: '16px', border: 'none', borderBottom: '0.5px solid #C6C6C8', fontSize: '17px', outline: 'none', background: 'transparent', boxSizing: 'border-box' }}/>
                  <textarea value={form.body} onChange={e => setForm({...form, body: e.target.value})} placeholder="Message" rows={3} style={{ width: '100%', padding: '16px', border: 'none', fontSize: '17px', outline: 'none', background: 'transparent', resize: 'vertical', boxSizing: 'border-box' }}/>
                </div>
                
                <div style={{ background: '#FFFFFF', borderRadius: '10px', overflow: 'hidden' }}>
                  <div style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid #C6C6C8' }}>
                    <span style={{ fontSize: '17px', color: '#000000' }}>Type</span>
                    <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} style={{ border: 'none', fontSize: '17px', outline: 'none', background: 'transparent', color: '#8E8E93', textAlign: 'right', direction: 'rtl' }}>
                      {Object.entries(TYPE_CONFIG).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </div>
                  <div style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid #C6C6C8' }}>
                    <span style={{ fontSize: '17px', color: '#000000' }}>Module</span>
                    <select value={form.module} onChange={e => setForm({...form, module: e.target.value})} style={{ border: 'none', fontSize: '17px', outline: 'none', background: 'transparent', color: '#8E8E93', textAlign: 'right', direction: 'rtl' }}>
                      {Object.entries(moduleLabels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <label style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid #C6C6C8' }}>
                    <span style={{ fontSize: '17px', color: '#000000' }}>Speak Aloud (TTS)</span>
                    <input type="checkbox" checked={Boolean(form.speakAloud)} onChange={e => setForm({...form, speakAloud: e.target.checked})} />
                  </label>
                  <label style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '17px', color: '#000000' }}>Full-Screen Lock-Screen Wake</span>
                    <input type="checkbox" checked={Boolean(form.fullScreen)} onChange={e => setForm({...form, fullScreen: e.target.checked, persistentEscalation: e.target.checked})} />
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── DESKTOP RENDER ───────────────────────────────────────────
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: '0', background: 'transparent' }}>
      
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '16px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(11,87,208,0.3)' }}>
            <Bell size={24} color="white" className={unreadCount > 0 ? "island-bell-ring" : ""} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)' }}>Notification Center</h1>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount > 1 ? 's' : ''}` : 'All caught up!'}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', width: 'auto' }}>
          {notifications.length > 0 && (
            <button onClick={deleteAllNotifications} style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px 18px', background: 'rgba(197,34,31,0.1)', color: '#c5221f', border: '1px solid rgba(197,34,31,0.2)', borderRadius: '12px', cursor: 'pointer', fontWeight: 600, fontSize: '14px' }}>
              <Trash2 size={16}/> Clear
            </button>
          )}
          {unreadCount > 0 && (
            <button onClick={markAllAsRead} style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px 18px', background: 'rgba(19,115,51,0.1)', color: '#137333', border: '1px solid rgba(19,115,51,0.2)', borderRadius: '12px', cursor: 'pointer', fontWeight: 600, fontSize: '14px' }}>
              <CheckCheck size={16}/> Read All
            </button>
          )}
          {canBroadcast && (
            <button onClick={() => setComposeOpen(true)} style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px 18px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', color: 'white', border: 'none', borderRadius: '12px', cursor: 'pointer', fontWeight: 600, fontSize: '14px', boxShadow: '0 4px 12px rgba(11,87,208,0.3)' }}>
              <Send size={16}/> Send Notification
            </button>
          )}
        </div>
      </div>

      {/* ── Module Badge Summary ─────────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {Object.entries(badges).filter(([, count]) => count > 0).map(([mod, count]) => (
          <div key={mod} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', background: 'rgba(11,87,208,0.08)', borderRadius: '20px', border: '1px solid rgba(11,87,208,0.2)', flexShrink: 0 }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#0b57d0' }}>{moduleLabels[mod] || mod}</span>
            <span style={{ background: '#0b57d0', color: 'white', fontSize: '11px', fontWeight: 700, borderRadius: '10px', padding: '1px 8px', minWidth: '20px', textAlign: 'center' }}>{count}</span>
          </div>
        ))}
        {Object.keys(badges).filter(k => badges[k] > 0).length === 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', background: 'rgba(19,115,51,0.06)', borderRadius: '20px', border: '1px solid rgba(19,115,51,0.15)', flexShrink: 0 }}>
            <CheckCircle size={14} color="#137333"/>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#137333' }}>No pending badges</span>
          </div>
        )}
      </div>

      {/* ── Filter Tabs ──────────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', background: 'rgba(0,0,0,0.04)', padding: '4px', borderRadius: '14px', width: 'fit-content', overflowX: 'auto', maxWidth: '100%' }}>
        {['all', 'unread', 'info', 'success', 'warning', 'error', 'reminder'].map(f => (
          <button key={f} onClick={() => setFilter(f)} style={{ padding: '7px 16px', borderRadius: '10px', border: 'none', cursor: 'pointer', fontWeight: filter === f ? 700 : 500, fontSize: '13px', background: filter === f ? 'white' : 'transparent', color: filter === f ? '#0b57d0' : 'var(--text-secondary)', boxShadow: filter === f ? '0 2px 8px rgba(0,0,0,0.1)' : 'none', transition: 'all 0.2s', textTransform: 'capitalize', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      {/* ── Notification List ─────────────────────────────────────────────────── */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', background: 'transparent', borderRadius: '0', boxShadow: 'none', overflow: 'auto' }}>
        {paginatedNotifications.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 0', gap: '16px' }}>
            <BellOff size={48} color="var(--text-secondary)" strokeWidth={1.5}/>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '16px' }}>No notifications here</p>
          </div>
        )}
        {paginatedNotifications.map((notif, index) => {
          const cfg = TYPE_CONFIG[notif.type] || TYPE_CONFIG.info;
          const isRead = notif.readBy?.includes(currentUser?.uid);
          const time = notif.createdAt?.toDate?.();
          return (
            <div
              key={notif.id}
              onClick={() => {
                if (!isRead) markAsRead(notif.id);
                if (notif.module === 'nova') {
                  window.dispatchEvent(new CustomEvent('open-nova'));
                } else if (notif.module) {
                  window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: notif.module } }));
                }
                if (notif.actionUrl) {
                  // Wait slightly for the module to mount, then dispatch open-task
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId: notif.actionUrl } }));
                  }, 100);
                }
              }}
              style={{
                display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: '14px', padding: '14px 16px',
                background: isRead ? 'rgba(0,0,0,0.02)' : cfg.bg,
                border: `1px solid ${isRead ? 'rgba(0,0,0,0.06)' : cfg.color + '30'}`,
                borderBottom: `1px solid ${isRead ? 'rgba(0,0,0,0.06)' : cfg.color + '30'}`,
                borderRadius: '14px', cursor: 'pointer',
                transition: 'all 0.2s', position: 'relative'
              }}
              onMouseOver={e => e.currentTarget.style.transform = 'translateY(-1px)'}
              onMouseOut={e => e.currentTarget.style.transform = 'none'}
            >
              {/* Unread dot */}
              {!isRead && <div style={{ position: 'absolute', top: '12px', right: '12px', width: '8px', height: '8px', borderRadius: '50%', background: cfg.color }}/>}

              <div style={{ display: 'flex', gap: '14px', width: '100%' }}>
                {/* Type Icon */}
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: cfg.bg, border: `1px solid ${cfg.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: cfg.color, flexShrink: 0 }}>
                  {cfg.icon}
                </div>

                {/* Content */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: isRead ? 500 : 700, fontSize: '14px', color: 'var(--text-primary)' }}>{notif.title}</span>
                    {notif.module && (
                      <span style={{ fontSize: '11px', fontWeight: 600, color: cfg.color, background: cfg.bg, padding: '2px 8px', borderRadius: '8px' }}>
                        {moduleLabels[notif.module] || notif.module}
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>{notif.body}</p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {time ? time.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Just now'}
                    </span>
                    {notif.reminderFor && (
                      <span style={{ fontSize: '12px', color: '#7b1fa2', fontWeight: 600 }}>
                        🔔 Reminders sent: {notif.reminderSentCount || 1}
                      </span>
                    )}
                    {notif.reminderFor && (
                      <button
                        onClick={e => { e.stopPropagation(); sendReminder(notif.id); }}
                        style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 600, color: '#7b1fa2', background: 'rgba(123,31,162,0.08)', border: '1px solid rgba(123,31,162,0.2)', borderRadius: '8px', padding: '3px 10px', cursor: 'pointer' }}
                      >
                        <RefreshCw size={11}/> Resend
                      </button>
                    )}
                    <div style={{ marginLeft: 'auto' }}>
                      <button
                        onClick={e => { e.stopPropagation(); deleteNotification(notif.id); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '6px', background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', borderRadius: '6px', transition: 'all 0.2s' }}
                        onMouseOver={e => { e.currentTarget.style.background = 'rgba(197,34,31,0.1)'; e.currentTarget.style.color = '#c5221f'; }}
                        onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
                        title="Delete Notification"
                      >
                        <Trash2 size={14}/>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {filtered.length > 0 && (
          <div style={{ padding: '16px', background: 'white', borderRadius: '16px', marginTop: 'auto' }}>
            <Pagination
              currentPage={currentPage}
              totalItems={filtered.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
            />
          </div>
        )}
      </div>

      {/* ── Compose Modal ────────────────────────────────────────────────────── */}
      {composeOpen && (
        <div onClick={() => setComposeOpen(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--bg-matte, white)', borderRadius: '20px', width: '500px', padding: '24px 24px 32px 24px', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>Send Notification</h2>
            </div>
            <form onSubmit={handleSend} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Title *</label>
                <input value={form.title} onChange={e => setForm({...form, title: e.target.value})} required placeholder="Notification title..." style={{ width: '100%', padding: '12px 14px', border: '1px solid var(--glass-border, #e0e0e0)', borderRadius: '12px', fontSize: '15px', outline: 'none', background: 'rgba(0,0,0,0.02)', boxSizing: 'border-box' }}/>
              </div>
              <div>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Message *</label>
                <textarea value={form.body} onChange={e => setForm({...form, body: e.target.value})} required placeholder="Message body..." rows={3} style={{ width: '100%', padding: '12px 14px', border: '1px solid var(--glass-border, #e0e0e0)', borderRadius: '12px', fontSize: '15px', outline: 'none', background: 'rgba(0,0,0,0.02)', resize: 'vertical', boxSizing: 'border-box' }}/>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Type</label>
                  <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} style={{ width: '100%', padding: '12px 14px', border: '1px solid var(--glass-border, #e0e0e0)', borderRadius: '12px', fontSize: '15px', outline: 'none', background: 'var(--bg-matte, white)' }}>
                    {Object.entries(TYPE_CONFIG).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>Module</label>
                  <select value={form.module} onChange={e => setForm({...form, module: e.target.value})} style={{ width: '100%', padding: '12px 14px', border: '1px solid var(--glass-border, #e0e0e0)', borderRadius: '12px', fontSize: '15px', outline: 'none', background: 'var(--bg-matte, white)' }}>
                    {Object.entries(moduleLabels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
                <button type="button" onClick={() => setComposeOpen(false)} style={{ padding: '12px 20px', background: 'transparent', border: '1px solid var(--glass-border, #e0e0e0)', borderRadius: '12px', cursor: 'pointer', fontWeight: 600, fontSize: '15px' }}>Cancel</button>
                <button type="submit" disabled={sending} style={{ flex: 'none', padding: '12px 24px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', color: 'white', border: 'none', borderRadius: '12px', cursor: 'pointer', fontWeight: 600, fontSize: '15px', boxShadow: '0 4px 12px rgba(11,87,208,0.3)' }}>
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationCenter;
