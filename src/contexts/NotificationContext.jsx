import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { auth, db, messaging } from '../firebase';
import { collection, onSnapshot, addDoc, updateDoc, setDoc, doc, query, where, orderBy, limit, serverTimestamp, writeBatch, arrayUnion } from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import { useAuth } from './AuthContext';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { PushNotifications } from '@capacitor/push-notifications';
import {
  isNativeKotlinApp,
  dispatchNativeAlert,
  markNativeAlertAcknowledged
} from '../utils/nativeAlertBridge';

const NotificationContext = createContext();
export const useNotifications = () => useContext(NotificationContext);

export const NotificationProvider = ({ children }) => {
  const { currentUser, userData } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);        // Visible toast queue (max 5)
  const [badges, setBadges] = useState({});         // { evoboard: 3, mailbox: 1, ... }
  const [taskBadges, setTaskBadges] = useState({ myday: 0, evoboard: 0 }); // Live task counts
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [popupsMuted, _setPopupsMuted] = useState(() => localStorage.getItem('evo_popups_muted') === 'true');
  const toastQueue = useRef([]);                    // Internal buffer (crash-proof)
  const processingToast = useRef(false);
  const unsubRef = useRef(null);
  const audioCtxRef = useRef(null);
  const seenNotifIdsRef = useRef((() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('evo_seen_notif_ids') || '[]');
      return new Set(Array.isArray(saved) ? saved : []);
    } catch {
      return new Set();
    }
  })());

  const setPopupsMuted = useCallback((muted) => {
    const next = Boolean(muted);
    _setPopupsMuted(next);
    try {
      localStorage.setItem('evo_popups_muted', next ? 'true' : 'false');
    } catch { /* ignore */ }
    if (next) {
      toastQueue.current = [];
      setToasts([]);
      window.dispatchEvent(new CustomEvent('TRIGGER_DYNAMIC_ISLAND', { detail: { type: 'idle' } }));
    }
  }, []);

  // ─── Real-time Firestore Tasks + Deliverables listener (for Badges) ──────────
  useEffect(() => {
    if (!currentUser?.uid) return;
    let regularMyDay = 0;
    let stageMyDay = 0;
    let evoboardCount = 0;
    const syncBadges = () => {
      setTaskBadges({ myday: regularMyDay + stageMyDay, evoboard: evoboardCount });
    };

    const unsubTasks = onSnapshot(
      query(collection(db, 'tasks'), where('status', 'not-in', ['Done', 'Completed', 'Late Submit', 'pending_edit'])),
      (snap) => {
        regularMyDay = 0;
        evoboardCount = 0;
        snap.forEach(d => {
          const t = d.data();
          if (t.assigneeId === currentUser.uid && t.type !== 'delivery_stage') {
            regularMyDay++;
          }
          if (!t.assigneeId && t.type !== 'delivery_stage') {
            evoboardCount++;
          }
        });
        syncBadges();
      },
      () => {}
    );

    const now = new Date();
    const currentCycle = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const unsubDeliverables = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', currentCycle)),
      (snap) => {
        stageMyDay = 0;
        snap.forEach(d => {
          const item = d.data();
          if (item.status === 'published' || item.status === 'skipped') return;
          const ownsPendingStage = (item.stages || []).some(
            (s) => s.ownerId === currentUser.uid && s.status !== 'done' && s.status !== 'skipped'
          );
          if (ownsPendingStage) stageMyDay++;
        });
        syncBadges();
      },
      () => {}
    );

    return () => {
      unsubTasks();
      unsubDeliverables();
    };
  }, [currentUser?.uid]);

  // ─── Real-time Firestore listener ────────────────────────────────────────────
  useEffect(() => {
    if (!currentUser?.uid) return;

    // Register Push Notifications
    let removeNativeTokenListener = null;
    const tokenTimers = [];
    if (isNativeKotlinApp()) {
      // 1. Bridge Android native FCM token through the AUTHENTICATED WebView Firestore SDK
      const persistNativeToken = (tok) => {
        if (!tok || typeof tok !== 'string') return;
        setDoc(doc(db, 'users', currentUser.uid), {
          fcmTokens: arrayUnion(tok),
          lastFcmTokenAt: Date.now(),
          platform: 'android',
        }, { merge: true }).catch(e => console.warn('Failed to save Android FCM token', e));
      };
      const pullNativeToken = () => {
        try {
          const tok = window.EvoriseNative?.getFcmToken?.();
          if (tok) persistNativeToken(tok);
        } catch { /* ignore */ }
      };
      const onNativeToken = (e) => {
        if (e?.detail?.token) persistNativeToken(e.detail.token);
      };
      window.addEventListener('evorise-fcm-token', onNativeToken);
      removeNativeTokenListener = () => window.removeEventListener('evorise-fcm-token', onNativeToken);
      pullNativeToken();
      tokenTimers.push(setTimeout(pullNativeToken, 1500));
      tokenTimers.push(setTimeout(pullNativeToken, 4500));

      // 2. Authenticate native Kotlin FirebaseAuth via signed Custom Token so EvoriseAlertForegroundService
      // maintains a live WhatsApp/Messenger-style Firestore socket even on phones where Google FCM is offline!
      const syncNativeFirebaseAuth = async () => {
        try {
          if (window.EvoriseNative?.isNativeFirebaseAuthed?.()) return;
          const fbUser = auth.currentUser;
          if (!fbUser || typeof fbUser.getIdToken !== 'function') return;
          const idToken = await fbUser.getIdToken();
          if (!idToken) return;
          const res = await fetch('https://evorise-workspace.netlify.app/.netlify/functions/mintCustomToken', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ idToken }),
          });
          if (!res.ok) return;
          const data = await res.json().catch(() => ({}));
          if (data?.customToken) {
            window.EvoriseNative?.syncNativeCustomToken?.(data.customToken);
          }
        } catch (err) {
          console.warn('Native custom token sync failed', err);
        }
      };
      syncNativeFirebaseAuth();
      tokenTimers.push(setTimeout(syncNativeFirebaseAuth, 4000));
    } else if (Capacitor.isNativePlatform()) {
      PushNotifications.requestPermissions().then(result => {
        if (result.receive === 'granted') {
          PushNotifications.register();
        }
      });
      PushNotifications.addListener('registration', (token) => {
        console.log('Native Push Token:', token.value);
        setDoc(doc(db, 'users', currentUser.uid), {
          fcmTokens: arrayUnion(token.value),
          lastFcmTokenAt: Date.now(),
        }, { merge: true }).catch(e => console.warn('Failed to save native token', e));
      });
      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        console.log('Push received in foreground:', notification);
      });
    } else if ('serviceWorker' in navigator) {
      // Web Service Worker (PWA) push notification fallback
      navigator.serviceWorker.register('/firebase-messaging-sw.js')
        .then(registration => {
          if ('Notification' in window) {
            Notification.requestPermission().then(permission => {
              if (permission === 'granted' && messaging) {
                getToken(messaging, { serviceWorkerRegistration: registration })
                  .then(token => {
                    if (token) {
                      console.log('Web FCM Token generated:', token);
                      setDoc(doc(db, 'users', currentUser.uid), {
                        fcmTokens: arrayUnion(token),
                        lastFcmTokenAt: Date.now(),
                      }, { merge: true }).catch(e => console.warn('Failed to save PWA token', e));
                    }
                  }).catch(err => console.warn('FCM token fetch failed', err));
              }
            });
          }
        })
        .catch(err => console.error('Service worker registration failed', err));
    }

    const q = query(
      collection(db, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    unsubRef.current = onSnapshot(q, (snap) => {
      const data = [];
      snap.forEach(d => {
        const notifData = d.data();
        const isAdmin = ['Admin', 'Partner', 'Administrator'].includes(userData?.role);
        if (notifData.targetUid === currentUser.uid || notifData.targetUid === 'all' || (isAdmin && notifData.targetUid === 'admin')) {
          data.push({ id: d.id, ...notifData });
        }
      });
      setNotifications(data);

      // Badge counts per module
      const unread = data.filter(n => !n.readBy?.includes(currentUser.uid));
      const newBadges = {};
      unread.forEach(n => {
        if (n.module) newBadges[n.module] = (newBadges[n.module] || 0) + 1;
      });
      setBadges(newBadges);

      // Detect brand-new notifications ONCE (strict ID deduplication prevents repeated popups)
      const newOnes = data.filter(n => {
        if (!n.id || seenNotifIdsRef.current.has(n.id)) return false;
        if (n.readBy?.includes(currentUser.uid)) {
          seenNotifIdsRef.current.add(n.id);
          return false;
        }
        if (!n.createdAt) return true;
        const ts = n.createdAt.toMillis ? n.createdAt.toMillis() : (n.createdAt.getTime ? n.createdAt.getTime() : Date.now());
        if (ts > (Date.now() - 8000)) return true;
        seenNotifIdsRef.current.add(n.id);
        return false;
      });
      if (newOnes.length > 0) {
        newOnes.forEach(n => seenNotifIdsRef.current.add(n.id));
        try {
          const arr = Array.from(seenNotifIdsRef.current).slice(-250);
          sessionStorage.setItem('evo_seen_notif_ids', JSON.stringify(arr));
        } catch { /* ignore */ }
      }
      newOnes.forEach(n => {
        if (localStorage.getItem('evo_popups_muted') !== 'true') {
          enqueueToast(n);
        }
        if (isNativeKotlinApp()) {
          dispatchNativeAlert({
            id: n.id,
            title: n.title || 'Evorise Alert',
            body: n.body || '',
            type: n.type || 'info',
            module: n.module || 'notifications',
            actionUrl: n.actionUrl || n.reminderFor || null,
            speakAloud: n.speakAloud || n.type === 'voice-announcement' || n.type === 'announcement' || n.type === 'critical',
            fullScreen: n.fullScreen || n.type === 'critical' || n.type === 'error',
            persistentEscalation: n.persistentEscalation || n.type === 'critical'
          });
        }
        if (n.type === 'reminder' && n.reminderFor) {
          window.dispatchEvent(new CustomEvent('incoming-reminder', { detail: { taskId: n.reminderFor } }));
        }
      });
    });
    return () => {
      unsubRef.current?.();
      removeNativeTokenListener?.();
      tokenTimers.forEach((t) => clearTimeout(t));
    };
  }, [currentUser?.uid, userData?.role]);

  // ─── Toast Queue Processor (throttled, crash-proof, single AudioContext) ─────
  const playNotificationSound = () => {
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtor();
      }
      const audioCtx = audioCtxRef.current;
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      const oscillator = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      oscillator.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.1); // A5
      
      gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
      gainNode.gain.linearRampToValueAtTime(0.3, audioCtx.currentTime + 0.05);
      gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
      
      oscillator.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      
      oscillator.start(audioCtx.currentTime);
      oscillator.stop(audioCtx.currentTime + 0.3);
    } catch (e) {
      console.warn('Audio play failed', e);
    }
  };

  const enqueueToast = useCallback((notif) => {
    // Prevent duplicate toasts
    if (toastQueue.current.find(t => t.id === notif.id)) return;
    toastQueue.current.push(notif);
    
    // Play sound and vibrate for new incoming toasts
    playNotificationSound();
    
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    } else if (navigator.vibrate) {
      navigator.vibrate([100, 50, 100]); // Vibrate 100ms, pause 50ms, vibrate 100ms
    }

    // On Desktop / Web browsers, fire real OS notification so alerts arrive even when tab is minimized or inactive
    if (!isNativeKotlinApp() && !Capacitor.isNativePlatform() && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        try {
          new Notification(notif.title || 'Evorise Workspace', {
            body: notif.body || 'You have a new update.',
            icon: '/ev_logo.png',
            tag: notif.id || undefined,
          });
        } catch { /* ignore */ }
      }
    }

    // Check if Dynamic Island is mounted and enabled
    const islandEl = document.getElementById('dynamic-island');
    if (islandEl && islandEl.dataset.enabled !== 'false') {
      window.dispatchEvent(new CustomEvent('TRIGGER_DYNAMIC_ISLAND', {
        detail: {
          type: notif.type === 'announcement' ? 'nova-announcement' : 
                notif.type === 'voice-announcement' ? 'nova-voice-announcement' : 'notification',
          data: {
            title: notif.title || (notif.type === 'announcement' ? 'Nova Announcement' : 'System Notification'),
            body: notif.body || 'You have a new message.',
            id: notif.id,
            actionUrl: notif.actionUrl
          }
        }
      }));
      // Remove from toast queue so we don't show double notifications
      toastQueue.current.pop();
      return;
    }

    if (!processingToast.current) processNextToast();
  }, []);

  const processNextToast = useCallback(() => {
    if (toastQueue.current.length === 0) {
      processingToast.current = false;
      return;
    }
    processingToast.current = true;
    const next = toastQueue.current.shift();
    setToasts(prev => {
      // Max 5 toasts at once
      const updated = [next, ...prev].slice(0, 5);
      return updated;
    });
    // Auto-remove after 5 seconds, then process next
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== next.id));
      setTimeout(processNextToast, 300);
    }, 5000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // ─── Mark as Read ─────────────────────────────────────────────────────────────
  const markAsRead = useCallback(async (id) => {
    if (!currentUser?.uid) return;
    markNativeAlertAcknowledged(id);
    await updateDoc(doc(db, 'notifications', id), {
      readBy: [...(notifications.find(n => n.id === id)?.readBy || []), currentUser.uid]
    });
  }, [notifications, currentUser?.uid]);

  const markAllAsRead = useCallback(async () => {
    if (!currentUser?.uid) return;
    const unread = notifications.filter(n => !n.readBy?.includes(currentUser.uid));
    if (unread.length === 0) return;
    
    // Chunking to respect Firestore 500-operation limit
    for (let i = 0; i < unread.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = unread.slice(i, i + 400);
      chunk.forEach(n => {
        batch.update(doc(db, 'notifications', n.id), {
          readBy: [...(n.readBy || []), currentUser.uid]
        });
      });
      await batch.commit();
    }
  }, [notifications, currentUser?.uid]);

  const markModuleAsRead = useCallback(async (moduleName) => {
    if (!currentUser?.uid) return;
    const unread = notifications.filter(n => !n.readBy?.includes(currentUser.uid) && n.module === moduleName);
    if (unread.length === 0) return;
    
    try {
      for (let i = 0; i < unread.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = unread.slice(i, i + 400);
        chunk.forEach(n => {
          batch.update(doc(db, 'notifications', n.id), {
            readBy: [...(n.readBy || []), currentUser.uid]
          });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error(`Failed to mark ${moduleName} as read`, e);
    }
  }, [notifications, currentUser?.uid]);

  const deleteNotification = useCallback(async (id) => {
    try {
      // Rather than deleting for everyone, we add a deletedBy array similar to readBy
      const notif = notifications.find(n => n.id === id);
      if (notif) {
        await updateDoc(doc(db, 'notifications', id), {
          deletedBy: [...(notif.deletedBy || []), currentUser.uid]
        });
      }
    } catch (e) {
      console.error("Failed to delete notification", e);
    }
  }, [notifications, currentUser?.uid]);

  const deleteAllNotifications = useCallback(async () => {
    if (!currentUser?.uid) return;
    const toDelete = notifications.filter(n => !n.deletedBy?.includes(currentUser.uid));
    if (toDelete.length === 0) return;
    
    try {
      for (let i = 0; i < toDelete.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = toDelete.slice(i, i + 400);
        chunk.forEach(n => {
          batch.update(doc(db, 'notifications', n.id), {
            deletedBy: [...(n.deletedBy || []), currentUser.uid]
          });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error("Failed to clear notifications", e);
    }
  }, [notifications, currentUser?.uid]);

  // ─── Send Notification (System API) ─────────────────────────────────────────
  const sendNotification = useCallback(async ({
    title,
    body,
    module,
    targetUid = 'all',
    type = 'info',
    actionUrl = null,
    reminderFor = null,
    speakAloud = false,
    fullScreen = false,
    persistentEscalation = false
  }) => {
    try {
      const docRef = await addDoc(collection(db, 'notifications'), {
        title,
        body,
        module,
        targetUid,
        type,         // 'info' | 'success' | 'warning' | 'error' | 'reminder' | 'critical' | 'voice-announcement'
        actionUrl,
        reminderFor,
        speakAloud,
        fullScreen,
        persistentEscalation,
        readBy: [],
        deletedBy: [],
        reminderSentCount: reminderFor ? 1 : 0,
        createdAt: serverTimestamp(),
        createdBy: currentUser?.uid || 'system',
      });

      // Trigger Netlify Push Function for background mobile notifications
      const pushUrl = window.location.hostname === 'localhost' || window.location.protocol === 'file:' 
        ? 'https://evorise-workspace.netlify.app/.netlify/functions/sendPush'
        : '/.netlify/functions/sendPush';

      fetch(pushUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          body,
          targetUid,
          data: { url: actionUrl, id: docRef.id, type, module }
        })
      }).catch(e => console.warn('Push notification trigger failed:', e));
    } catch (e) {
      console.error('Error adding notification:', e);
    }
  }, [currentUser?.uid]);

  // ─── Send Manual Reminder ────────────────────────────────────────────────────
  const sendReminder = useCallback(async (notifId) => {
    const n = notifications.find(x => x.id === notifId);
    if (!n) return;
    await updateDoc(doc(db, 'notifications', notifId), {
      reminderSentCount: (n.reminderSentCount || 0) + 1,
      lastReminderAt: serverTimestamp(),
      readBy: []   // re-surfaces as unread
    });
  }, [notifications]);

  const unreadCount = notifications.filter(
    n => !n.deletedBy?.includes(currentUser?.uid) && !n.readBy?.includes(currentUser?.uid)
  ).length;

  // ─── PWA App Badge Sync ──────────────────────────────────────────────────────
  useEffect(() => {
    if ('setAppBadge' in navigator) {
      const mydayTasks = taskBadges.myday || 0;
      const evoboardTasks = (userData?.role === 'Admin' || userData?.role === 'Partner' || userData?.role === 'Administrator') ? (taskBadges.evoboard || 0) : 0;
      const totalCount = unreadCount + mydayTasks + evoboardTasks;
      
      try {
        if (totalCount > 0) {
          navigator.setAppBadge(totalCount).catch(e => console.warn('App badge set error', e));
        } else {
          navigator.clearAppBadge().catch(e => console.warn('App badge clear error', e));
        }
      } catch (e) {
        console.warn('App Badging API not supported or failed', e);
      }
    }
  }, [unreadCount, taskBadges, userData?.role]);

  return (
    <NotificationContext.Provider value={{
      notifications: notifications.filter(n => !n.deletedBy?.includes(currentUser?.uid)), 
      toasts, 
      badges: {
         ...badges,
         myday: taskBadges.myday || 0,
         evoboard: (badges.evoboard || 0) + ((userData?.role === 'Admin' || userData?.role === 'Partner' || userData?.role === 'Administrator') ? taskBadges.evoboard : 0)
      }, 
      unreadCount,
      isDrawerOpen, setIsDrawerOpen,
      markAsRead, markAllAsRead, markModuleAsRead,
      deleteNotification, deleteAllNotifications,
      sendNotification, sendReminder,
      dismissToast,
      popupsMuted, setPopupsMuted
    }}>
      {children}
    </NotificationContext.Provider>
  );
};
