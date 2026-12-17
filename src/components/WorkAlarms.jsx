import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useIsMobile } from '../hooks/useIsMobile';
import {
  AlarmClock,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  BellRing,
  Clock,
  Edit,
  X,
  Check,
  ShieldAlert,
  Zap,
  Users,
} from 'lucide-react';
import {
  isNativeKotlinApp,
  scheduleExactNativeAlert,
  cancelExactNativeAlert,
  dispatchNativeAlert,
  openNativePowerLab,
  stopNativeAlarmAudio,
} from '../utils/nativeAlertBridge';

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PRESETS = [
  {
    label: 'Morning Work-Up',
    time: '09:00',
    repeatDays: [1, 2, 3, 4, 5],
    mode: 'critical',
    speakAloud: true,
    voiceText: 'Good morning! Time to wake up and start your Evorise workspace tasks.',
  },
  {
    label: 'Daily Standup',
    time: '10:00',
    repeatDays: [1, 2, 3, 4, 5],
    mode: 'warning',
    speakAloud: true,
    voiceText: 'Daily standup starts now. Open Evorise Meetings.',
  },
  {
    label: 'Deadline Check',
    time: '16:30',
    repeatDays: [1, 2, 3, 4, 5],
    mode: 'warning',
    speakAloud: true,
    voiceText: 'Afternoon deadline check! Review your remaining My Day tasks.',
  },
  {
    label: 'Day Wrap-Up',
    time: '18:00',
    repeatDays: [1, 2, 3, 4, 5],
    mode: 'reminder',
    speakAloud: false,
    voiceText: 'Wrap up your completed tasks and log your notes.',
  },
];

export const computeNextTriggerMillis = (timeStr, repeatDays = [], nowMs = Date.now()) => {
  if (!timeStr || !timeStr.includes(':')) return nowMs + 60_000;
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;

  const base = new Date(nowMs);
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, h, m, 0, 0);
    if (candidate.getTime() <= nowMs + 2000) continue;
    if (!repeatDays || repeatDays.length === 0 || repeatDays.includes(candidate.getDay())) {
      return candidate.getTime();
    }
  }
  const fallback = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, h, m, 0, 0);
  return fallback.getTime();
};

const formatTime12h = (timeStr) => {
  if (!timeStr || !timeStr.includes(':')) return '--:--';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${mStr} ${ampm}`;
};

const formatCountdown = (ms) => {
  if (ms <= 0) return 'Ringing now';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const describeRepeat = (days = []) => {
  if (!days || days.length === 0) return 'Once';
  if (days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return 'Mon – Fri';
  if (sorted.join(',') === '0,6') return 'Weekends';
  return sorted.map((d) => DAY_NAMES[d]).join(', ');
};

const WorkAlarms = () => {
  const { currentUser, userData } = useAuth();
  const isMobile = useIsMobile();
  const [personalAlarms, setPersonalAlarms] = useState([]);
  const [sharedAlarms, setSharedAlarms] = useState([]);
  const [team, setTeam] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState(null);
  const [isRingingBanner, setIsRingingBanner] = useState(false);
  const scheduledCacheRef = useRef({});

  const myUid = currentUser?.uid || '';
  const myName = userData?.name || currentUser?.displayName || 'Teammate';

  const [form, setForm] = useState({
    label: 'Work-Up Alarm',
    time: '09:00',
    repeatDays: [1, 2, 3, 4, 5],
    mode: 'critical',
    speakAloud: true,
    voiceText: 'Time to wake up and start your Evorise workspace tasks!',
    snoozeMinutes: 5,
    enabled: true,
    linkedTaskId: '',
    memberIds: [],
  });

  // Live 1-second tick for countdowns
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Load Team Directory for Member Invites
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'users'), (snap) => {
      const list = [];
      snap.forEach((d) => {
        const u = d.data();
        if (u.status !== 'Resigned') {
          list.push({ id: d.id, ...u });
        }
      });
      setTeam(list);
    });
    return () => unsub();
  }, []);

  // Listen to legacy personal alarms + shared `work_alarms`
  useEffect(() => {
    if (!myUid) return;

    const unsubPersonal = onSnapshot(collection(db, `users/${myUid}/alarms`), (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, source: 'personal', ...d.data() }));
      setPersonalAlarms(list);
    });

    const unsubShared = onSnapshot(collection(db, 'work_alarms'), (snap) => {
      const list = [];
      snap.forEach((d) => {
        const data = d.data();
        const members = Array.isArray(data.memberIds) ? data.memberIds : [];
        if (data.createdByUid === myUid || members.includes(myUid)) {
          list.push({ id: d.id, source: 'shared', ...data });
        }
      });
      setSharedAlarms(list);
    });

    return () => {
      unsubPersonal();
      unsubShared();
    };
  }, [myUid]);

  // Combined sorted alarms list
  const alarms = useMemo(() => {
    const merged = [...sharedAlarms, ...personalAlarms];
    merged.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    return merged;
  }, [sharedAlarms, personalAlarms]);

  // Sync alarms cleanly to Kotlin AlarmManager WITHOUT duplicate re-scheduling loops
  useEffect(() => {
    alarms.forEach((a) => {
      const alertKey = `work_alarm_${a.id}`;
      const fingerprint = `${a.enabled}|${a.time}|${(a.repeatDays || []).join(',')}|${a.label}|${a.mode}|${a.speakAloud}`;
      const prevFp = scheduledCacheRef.current[alertKey];

      if (!a.enabled) {
        if (prevFp !== 'OFF') {
          cancelExactNativeAlert(alertKey);
          scheduledCacheRef.current[alertKey] = 'OFF';
        }
        return;
      }

      if (prevFp === fingerprint) return;

      const triggerAt = computeNextTriggerMillis(a.time, a.repeatDays, Date.now());
      if (triggerAt > Date.now() + 4000) {
        scheduleExactNativeAlert({
          id: alertKey,
          title: a.label || 'Evorise Work Alarm',
          body: a.voiceText || `Scheduled alarm for ${formatTime12h(a.time)}`,
          triggerAtMillis: triggerAt,
          type: a.mode || 'critical',
          module: 'alarms',
          linkedTaskId: a.linkedTaskId || '',
          speakAloud: a.speakAloud !== false,
          fullScreen: (a.mode || 'critical') === 'critical',
          persistentEscalation: false, // Single clean alarm trigger (no unexpected 60s re-rings!)
        });
        scheduledCacheRef.current[alertKey] = fingerprint;
      }
    });
  }, [alarms]);

  // Listen for FAB / My Day task alarm trigger
  useEffect(() => {
    const onOpenFab = () => openNewAlarm();
    const onQuickTaskAlarm = (e) => {
      const detail = e.detail || {};
      const in15 = new Date(Date.now() + 15 * 60 * 1000);
      const hh = String(in15.getHours()).padStart(2, '0');
      const mm = String(in15.getMinutes()).padStart(2, '0');
      setEditingAlarm(null);
      setForm({
        label: detail.title ? `Deadline: ${detail.title}` : 'Task Alarm',
        time: detail.time || `${hh}:${mm}`,
        repeatDays: [],
        mode: 'critical',
        speakAloud: true,
        voiceText: detail.title ? `Reminder for your task: ${detail.title}` : 'Task deadline alarm!',
        snoozeMinutes: 5,
        enabled: true,
        linkedTaskId: detail.taskId || '',
        memberIds: myUid ? [myUid] : [],
      });
      setSheetOpen(true);
    };
    window.addEventListener('mobile-fab-alarms', onOpenFab);
    window.addEventListener('open-task-alarm', onQuickTaskAlarm);
    return () => {
      window.removeEventListener('mobile-fab-alarms', onOpenFab);
      window.removeEventListener('open-task-alarm', onQuickTaskAlarm);
    };
  }, [myUid]);

  const notifyAddedMembers = async (alarmTitle, alarmTime, repeatDays, addedMemberIds) => {
    const recipients = (addedMemberIds || []).filter((uid) => uid && uid !== myUid);
    if (recipients.length === 0) return;

    const pushUrl =
      window.location.hostname === 'localhost' || window.location.protocol === 'file:'
        ? 'https://evorise-workspace.netlify.app/.netlify/functions/sendPush'
        : '/.netlify/functions/sendPush';

    const msgTitle = `⏰ Work Alarm: ${alarmTitle}`;
    const msgBody = `${myName} added you to "${alarmTitle}" at ${formatTime12h(alarmTime)} (${describeRepeat(repeatDays)}).`;

    await Promise.all(
      recipients.map(async (uid) => {
        try {
          const docRef = await addDoc(collection(db, 'notifications'), {
            title: msgTitle,
            body: msgBody,
            module: 'alarms',
            targetUid: uid,
            type: 'warning',
            speakAloud: true,
            readBy: [],
            deletedBy: [],
            createdAt: serverTimestamp(),
            createdBy: myUid,
          });
          fetch(pushUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: msgTitle,
              body: msgBody,
              targetUid: uid,
              data: { id: docRef.id, module: 'alarms', type: 'warning' },
            }),
          }).catch(() => {});
        } catch (err) {
          console.warn('Could not notify alarm member', uid, err);
        }
      })
    );
  };

  const openNewAlarm = () => {
    setEditingAlarm(null);
    setForm({
      label: 'Work-Up Alarm',
      time: '09:00',
      repeatDays: [1, 2, 3, 4, 5],
      mode: 'critical',
      speakAloud: true,
      voiceText: 'Time to wake up and start your Evorise workspace tasks!',
      snoozeMinutes: 5,
      enabled: true,
      linkedTaskId: '',
      memberIds: myUid ? [myUid] : [],
    });
    setSheetOpen(true);
  };

  const openEditAlarm = (alarm) => {
    setEditingAlarm(alarm);
    setForm({
      label: alarm.label || 'Work Alarm',
      time: alarm.time || '09:00',
      repeatDays: alarm.repeatDays || [],
      mode: alarm.mode || 'critical',
      speakAloud: alarm.speakAloud !== false,
      voiceText: alarm.voiceText || '',
      snoozeMinutes: alarm.snoozeMinutes || 5,
      enabled: alarm.enabled !== false,
      linkedTaskId: alarm.linkedTaskId || '',
      memberIds: Array.isArray(alarm.memberIds) ? alarm.memberIds : myUid ? [myUid] : [],
    });
    setSheetOpen(true);
  };

  const saveAlarm = async (e) => {
    if (e) e.preventDefault();
    if (!myUid) return;

    const cleanMembers = Array.from(new Set([...(form.memberIds || []), myUid]));
    const payload = {
      ...form,
      label: form.label.trim() || 'Work Alarm',
      memberIds: cleanMembers,
      createdByUid: editingAlarm?.createdByUid || myUid,
      createdByName: editingAlarm?.createdByName || myName,
      updatedAt: Date.now(),
    };

    try {
      const prevMembers = editingAlarm?.memberIds || [];
      const newlyAdded = cleanMembers.filter((id) => !prevMembers.includes(id));

      if (editingAlarm) {
        const colPath = editingAlarm.source === 'personal' ? `users/${myUid}/alarms` : 'work_alarms';
        await updateDoc(doc(db, colPath, editingAlarm.id), payload);
        if (newlyAdded.length > 0) {
          await notifyAddedMembers(payload.label, payload.time, payload.repeatDays, newlyAdded);
        }
        window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Alarm updated & members notified!', type: 'success' } }));
      } else {
        await addDoc(collection(db, 'work_alarms'), { ...payload, createdAt: Date.now() });
        await notifyAddedMembers(payload.label, payload.time, payload.repeatDays, cleanMembers);
        window.dispatchEvent(
          new CustomEvent('toast', {
            detail: {
              message:
                cleanMembers.length > 1
                  ? `Alarm set for ${formatTime12h(payload.time)} & ${cleanMembers.length - 1} member(s) notified!`
                  : `Alarm set for ${formatTime12h(payload.time)}`,
              type: 'success',
            },
          })
        );
      }
      setSheetOpen(false);
    } catch (err) {
      console.error('Failed to save alarm', err);
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Could not save alarm: ' + err.message, type: 'error' } }));
    }
  };

  const quickAddPreset = async (preset) => {
    if (!myUid) return;
    await addDoc(collection(db, 'work_alarms'), {
      ...preset,
      snoozeMinutes: 5,
      enabled: true,
      memberIds: [myUid],
      createdByUid: myUid,
      createdByName: myName,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    window.dispatchEvent(new CustomEvent('toast', { detail: { message: `${preset.label} (${formatTime12h(preset.time)}) enabled`, type: 'success' } }));
  };

  const quickAddSprint = async (minutes) => {
    if (!myUid) return;
    const target = new Date(Date.now() + minutes * 60 * 1000);
    const time = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
    await addDoc(collection(db, 'work_alarms'), {
      label: `Focus Sprint (${minutes}m)`,
      time,
      repeatDays: [],
      mode: 'critical',
      speakAloud: true,
      voiceText: `Your ${minutes}-minute focus sprint is complete!`,
      snoozeMinutes: 5,
      enabled: true,
      memberIds: [myUid],
      createdByUid: myUid,
      createdByName: myName,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    window.dispatchEvent(new CustomEvent('toast', { detail: { message: `Sprint alarm set for ${formatTime12h(time)}`, type: 'success' } }));
  };

  const toggleAlarm = async (alarm) => {
    if (!myUid) return;
    const nextEnabled = !alarm.enabled;
    const colPath = alarm.source === 'personal' ? `users/${myUid}/alarms` : 'work_alarms';
    await updateDoc(doc(db, colPath, alarm.id), { enabled: nextEnabled, updatedAt: Date.now() });
    if (!nextEnabled) {
      cancelExactNativeAlert(`work_alarm_${alarm.id}`);
    }
  };

  const removeAlarm = async (alarm) => {
    if (!myUid) return;
    cancelExactNativeAlert(`work_alarm_${alarm.id}`);
    const colPath = alarm.source === 'personal' ? `users/${myUid}/alarms` : 'work_alarms';
    await deleteDoc(doc(db, colPath, alarm.id));
    window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Alarm deleted', type: 'info' } }));
  };

  const testRingNow = (alarm) => {
    setIsRingingBanner(true);
    setTimeout(() => setIsRingingBanner(false), 12000);

    const firedNative = dispatchNativeAlert({
      id: `test_alarm_${alarm.id}_${Date.now()}`,
      title: alarm.label || 'Evorise Work Alarm',
      body: alarm.voiceText || `Scheduled for ${formatTime12h(alarm.time)}`,
      type: alarm.mode || 'critical',
      module: 'alarms',
      speakAloud: alarm.speakAloud !== false,
      fullScreen: (alarm.mode || 'critical') === 'critical',
      persistentEscalation: false, // Test ring plays once cleanly — never surprises user later
    });
    if (!firedNative) {
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: `Alarm Test: ${alarm.label} (${formatTime12h(alarm.time)})`, type: 'info' } }));
    }
  };

  const handleStopRinging = () => {
    stopNativeAlarmAudio();
    setIsRingingBanner(false);
    window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Alarm sound stopped', type: 'info' } }));
  };

  const nextActiveAlarm = useMemo(() => {
    const enabled = alarms.filter((a) => a.enabled);
    if (enabled.length === 0) return null;
    return enabled
      .map((a) => ({ ...a, nextMs: computeNextTriggerMillis(a.time, a.repeatDays, now) }))
      .sort((a, b) => a.nextMs - b.nextMs)[0];
  }, [alarms, now]);

  const toggleRepeatDay = (dayIdx) => {
    setForm((prev) => {
      const exists = prev.repeatDays.includes(dayIdx);
      const next = exists ? prev.repeatDays.filter((d) => d !== dayIdx) : [...prev.repeatDays, dayIdx].sort();
      return { ...prev, repeatDays: next };
    });
  };

  const toggleMember = (uid) => {
    setForm((prev) => {
      const exists = prev.memberIds.includes(uid);
      const next = exists ? prev.memberIds.filter((id) => id !== uid) : [...prev.memberIds, uid];
      return { ...prev, memberIds: next };
    });
  };

  const toggleAllMembers = () => {
    const otherIds = team.map((u) => u.id);
    const allSelected = otherIds.every((id) => form.memberIds.includes(id));
    setForm((prev) => ({
      ...prev,
      memberIds: allSelected ? (myUid ? [myUid] : []) : otherIds,
    }));
  };

  return (
    <div
      className={isMobile ? 'mob-page' : ''}
      style={{
        padding: isMobile ? '8px 0 140px' : '24px',
        background: isMobile ? '#F2F2F7' : 'transparent',
        minHeight: '100%',
        height: isMobile ? '100%' : 'auto',
        overflowY: isMobile ? 'auto' : 'visible',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {/* Instant Stop Sound Bar when testing or ringing */}
      {isRingingBanner && (
        <div
          style={{
            margin: isMobile ? '0 16px 12px' : '0 0 14px',
            padding: '12px 14px',
            borderRadius: 16,
            background: 'linear-gradient(135deg, #FF3B30, #D92D20)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            boxShadow: '0 6px 20px rgba(255,59,48,0.3)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BellRing size={18} />
            <span style={{ fontSize: 13.5, fontWeight: 800 }}>Alarm Ringing</span>
          </div>
          <button
            type="button"
            onClick={handleStopRinging}
            style={{
              padding: '7px 14px',
              borderRadius: 10,
              border: 'none',
              background: '#FFFFFF',
              color: '#FF3B30',
              fontSize: 12.5,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer',
            }}
          >
            <VolumeX size={14} /> Stop Ring
          </button>
        </div>
      )}

      {/* Hero Next-Alarm Countdown Card */}
      <div
        style={{
          margin: isMobile ? '0 16px 14px' : '0 0 20px',
          background: 'linear-gradient(135deg, #0066CC 0%, #004799 100%)',
          color: '#FFFFFF',
          borderRadius: '20px',
          boxShadow: '0 8px 24px rgba(0, 102, 204, 0.28)',
          padding: '18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.16)', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            <AlarmClock size={13} />
            <span>{nextActiveAlarm ? 'Next Work Alarm' : 'Work Alarms Ready'}</span>
          </div>
          {isNativeKotlinApp() && (
            <button
              type="button"
              onClick={() => openNativePowerLab()}
              style={{ border: 'none', borderRadius: 999, padding: '5px 10px', background: 'rgba(255,255,255,0.18)', color: '#FFFFFF', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
            >
              <ShieldAlert size={12} /> Power Lab
            </button>
          )}
        </div>

        {nextActiveAlarm ? (
          <>
            <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {formatCountdown(nextActiveAlarm.nextMs - now)}
            </div>
            <div style={{ fontSize: 14, fontWeight: 600, opacity: 0.92, marginTop: 4 }}>
              {nextActiveAlarm.label} · {formatTime12h(nextActiveAlarm.time)} ({describeRepeat(nextActiveAlarm.repeatDays)})
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>Never miss a work-up or team alarm</div>
            <div style={{ fontSize: 13, opacity: 0.88, marginTop: 4 }}>
              Tag teammates to share alarms & send instant notifications — powered by Android exact AlarmManager.
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button
            type="button"
            onClick={openNewAlarm}
            style={{ flex: 1, padding: '11px 14px', borderRadius: 12, border: 'none', background: '#FFFFFF', color: '#0066CC', fontSize: 13.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer' }}
          >
            <Plus size={16} /> New Alarm
          </button>
          <button
            type="button"
            onClick={() => quickAddSprint(25)}
            style={{ padding: '11px 14px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.14)', color: '#FFFFFF', fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
          >
            <Zap size={14} /> +25m Sprint
          </button>
        </div>
      </div>

      {/* Quick Presets Grid (zero mobile cutout) */}
      <div className="evo-mob-section-title" style={{ paddingTop: 4 }}>
        <span>1-Tap Work Presets</span>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(195px, 1fr))',
          gap: 8,
          padding: isMobile ? '0 16px 12px' : '0 0 12px',
        }}
      >
        {PRESETS.map((p, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => quickAddPreset(p)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 10px',
              borderRadius: 12,
              border: '1px solid rgba(15,23,42,0.08)',
              background: '#FFFFFF',
              color: '#0F172A',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              minWidth: 0,
              textAlign: 'left',
              boxShadow: '0 1px 4px rgba(15,23,42,0.04)',
            }}
          >
            <Clock size={13} color="#FF6820" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {p.label} · {formatTime12h(p.time)}
            </span>
          </button>
        ))}
      </div>

      {/* User's & Shared Alarm List */}
      <div className="evo-mob-section-title" style={{ paddingTop: 6 }}>
        <span>Alarms ({alarms.length})</span>
      </div>

      <div style={{ padding: isMobile ? '0 16px' : '0', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {alarms.length === 0 ? (
          <div className="evo-mob-card" style={{ textAlign: 'center', padding: '28px 18px' }}>
            <AlarmClock size={34} color="#94A3B8" style={{ marginBottom: 8 }} />
            <div style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>No work alarms yet</div>
            <div style={{ fontSize: 13, color: '#64748B', marginTop: 4 }}>
              Tap a preset above or "+ New Alarm" to schedule a personal or team-wide alarm.
            </div>
          </div>
        ) : alarms.map((alarm) => {
          const nextMs = computeNextTriggerMillis(alarm.time, alarm.repeatDays, now);
          const remaining = nextMs - now;
          const isCritical = (alarm.mode || 'critical') === 'critical';
          const memberList = (alarm.memberIds || [])
            .map((uid) => team.find((u) => u.id === uid))
            .filter(Boolean);

          return (
            <div
              key={`${alarm.source}_${alarm.id}`}
              className="evo-mob-card"
              style={{
                opacity: alarm.enabled ? 1 : 0.65,
                borderLeft: `4px solid ${alarm.enabled ? (isCritical ? '#FF6820' : '#0066CC') : '#CBD5E1'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div onClick={() => openEditAlarm(alarm)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                  <div style={{ fontSize: 25, fontWeight: 900, color: '#0F172A', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                    {formatTime12h(alarm.time)}
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0F172A', marginTop: 4 }}>
                    {alarm.label || 'Work Alarm'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0066CC', background: 'rgba(0,102,204,0.09)', padding: '2px 8px', borderRadius: 999 }}>
                      {describeRepeat(alarm.repeatDays)}
                    </span>
                    {alarm.enabled && (
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#FF6820', background: 'rgba(255,104,32,0.1)', padding: '2px 8px', borderRadius: 999, fontVariantNumeric: 'tabular-nums' }}>
                        in {formatCountdown(remaining)}
                      </span>
                    )}
                    {alarm.speakAloud !== false && (
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#248A3D', background: 'rgba(52,199,89,0.12)', padding: '2px 7px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Volume2 size={11} /> Voice
                      </span>
                    )}
                    {memberList.length > 1 && (
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#7C3AED', background: 'rgba(124,58,237,0.1)', padding: '2px 7px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Users size={11} /> {memberList.map((m) => (m.name || '').split(' ')[0]).slice(0, 3).join(', ')}
                        {memberList.length > 3 ? ` +${memberList.length - 3}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={alarm.enabled ? 'Disable alarm' : 'Enable alarm'}
                  onClick={() => toggleAlarm(alarm)}
                  style={{
                    width: 52, height: 30, borderRadius: 15, border: 'none', padding: 3,
                    background: alarm.enabled ? '#34C759' : '#CBD5E1',
                    display: 'flex', alignItems: 'center', justifyContent: alarm.enabled ? 'flex-end' : 'flex-start',
                    cursor: 'pointer', flexShrink: 0, transition: 'background 0.2s',
                  }}
                >
                  <div style={{ width: 24, height: 24, borderRadius: '50%', background: '#FFFFFF', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }} />
                </button>
              </div>

              {/* Action Row */}
              <div style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '0.5px solid rgba(15,23,42,0.07)' }}>
                <button
                  type="button"
                  onClick={() => testRingNow(alarm)}
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(0,102,204,0.18)', background: 'rgba(0,102,204,0.06)', color: '#0066CC', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' }}
                >
                  <BellRing size={13} /> Test Ring
                </button>
                <button
                  type="button"
                  onClick={() => openEditAlarm(alarm)}
                  style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid rgba(15,23,42,0.08)', background: '#F8FAFC', color: '#0F172A', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                >
                  <Edit size={13} /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => removeAlarm(alarm)}
                  style={{ padding: '8px 11px', borderRadius: 10, border: 'none', background: 'rgba(255,59,48,0.1)', color: '#FF3B30', display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
                  aria-label="Delete alarm"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Alarm Bottom Sheet (with Team Members Picker!) */}
      {sheetOpen && createPortal(
        <div
          className="mobile-bottom-sheet-overlay"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(6px)', zIndex: 99999, display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center' }}
          onClick={() => setSheetOpen(false)}
        >
          <form
            onSubmit={saveAlarm}
            onClick={(e) => e.stopPropagation()}
            className={isMobile ? 'mobile-bottom-sheet' : ''}
            style={{
              width: isMobile ? '100%' : '480px',
              background: '#F2F2F7',
              borderRadius: isMobile ? '26px 26px 0 0' : '24px',
              maxHeight: '90dvh',
              overflowY: 'auto',
              padding: '0 16px calc(24px + env(safe-area-inset-bottom))',
            }}
          >
            <div className="mobile-more-sheet__handle" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0 14px' }}>
              <span style={{ fontSize: 18, fontWeight: 800, color: '#0F172A' }}>{editingAlarm ? 'Edit Work Alarm' : 'New Work Alarm'}</span>
              <button type="button" onClick={() => setSheetOpen(false)} style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: '#E5E5EA', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                <X size={18} color="#0F172A" />
              </button>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B', display: 'block', marginBottom: 4 }}>Alarm Time</label>
                <input
                  type="time"
                  required
                  value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })}
                  style={{ width: '100%', padding: '12px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', fontSize: 22, fontWeight: 800, color: '#0066CC', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B', display: 'block', marginBottom: 4 }}>Label</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Morning Work-Up, Client Call..."
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', fontSize: 16, boxSizing: 'border-box' }}
                />
              </div>

              {/* Team Members Multi-Select (Notify & Shared Ring!) */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>
                    Add Team Members (Notify & Ring)
                  </label>
                  {team.length > 1 && (
                    <button
                      type="button"
                      onClick={toggleAllMembers}
                      style={{ border: 'none', background: 'rgba(0,102,204,0.09)', color: '#0066CC', fontSize: 11.5, fontWeight: 700, padding: '4px 9px', borderRadius: 999, cursor: 'pointer' }}
                    >
                      {team.every((u) => form.memberIds.includes(u.id)) ? 'Only Me' : 'Select All Team'}
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {team.map((u) => {
                    const selected = form.memberIds.includes(u.id);
                    const isMe = u.id === myUid;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleMember(u.id)}
                        style={{
                          padding: '6px 11px',
                          borderRadius: 999,
                          border: selected ? '1px solid #0066CC' : '1px solid rgba(15,23,42,0.1)',
                          background: selected ? '#0066CC' : '#F8FAFC',
                          color: selected ? '#FFFFFF' : '#0F172A',
                          fontSize: 12.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{(u.name || u.email || 'User').split(' ')[0]}{isMe ? ' (You)' : ''}</span>
                        {selected && <Check size={12} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B', display: 'block', marginBottom: 6 }}>Repeat Schedule</label>
                <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }}>
                  {DAY_LABELS.map((lbl, idx) => {
                    const active = form.repeatDays.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleRepeatDay(idx)}
                        style={{
                          flex: 1, height: 36, borderRadius: 10, border: 'none', fontWeight: 800, fontSize: 12.5,
                          background: active ? '#0066CC' : '#F1F5F9', color: active ? '#FFFFFF' : '#64748B', cursor: 'pointer',
                        }}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <button type="button" onClick={() => setForm({ ...form, repeatDays: [] })} style={{ flex: 1, padding: '6px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>Once</button>
                  <button type="button" onClick={() => setForm({ ...form, repeatDays: [1, 2, 3, 4, 5] })} style={{ flex: 1, padding: '6px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>Mon–Fri</button>
                  <button type="button" onClick={() => setForm({ ...form, repeatDays: [0, 1, 2, 3, 4, 5, 6] })} style={{ flex: 1, padding: '6px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', background: '#FFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>Daily</button>
                </div>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B', display: 'block', marginBottom: 4 }}>Alert Intensity</label>
                <select
                  value={form.mode}
                  onChange={(e) => setForm({ ...form, mode: e.target.value })}
                  style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', fontSize: 15, background: '#FFF' }}
                >
                  <option value="critical">Full-Screen Lockscreen Alarm (Loudest)</option>
                  <option value="warning">High-Priority Heads-Up Alert</option>
                  <option value="reminder">Standard Reminder</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Speak Alarm Message Aloud (Voice TTS)</span>
                <input
                  type="checkbox"
                  checked={form.speakAloud}
                  onChange={(e) => setForm({ ...form, speakAloud: e.target.checked })}
                  style={{ width: 20, height: 20, accentColor: '#0066CC' }}
                />
              </div>

              {form.speakAloud && (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#64748B', display: 'block', marginBottom: 4 }}>Spoken Voice Message</label>
                  <input
                    type="text"
                    placeholder="What should Evorise say when it rings?"
                    value={form.voiceText}
                    onChange={(e) => setForm({ ...form, voiceText: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', fontSize: 15, boxSizing: 'border-box' }}
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              style={{ width: '100%', padding: '14px', borderRadius: 14, border: 'none', background: 'linear-gradient(135deg, #0066CC, #004FA3)', color: '#FFFFFF', fontSize: 15.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer' }}
            >
              <Check size={18} /> {editingAlarm ? 'Save & Notify Members' : 'Set Alarm & Notify Members'}
            </button>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
};

export default WorkAlarms;
