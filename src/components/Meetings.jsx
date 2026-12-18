import React, { useState, useEffect } from 'react';
import { db } from '../firebase';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { Video, VideoOff, Plus, X, Trash2, ExternalLink, Calendar as CalendarIcon, Clock, Users, Phone, Link2, Copy, Sparkles } from 'lucide-react';
import '../index.css';
import { useIsMobile } from '../hooks/useIsMobile';
import { useConfirm } from '../contexts/ConfirmContext';
import MobileBottomSheet from './MobileBottomSheet';
import HangingActionMenu from './ui/HangingActionMenu';

const Meetings = () => {
  const { confirm } = useConfirm();
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const { logActivity } = useActivity();
  const isMobile = useIsMobile();
  
  const isAdmin = ['Admin', 'Partner', 'Administrator'].includes(userData?.role);

  const [meetings, setMeetings] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mobileScheduleOpen, setMobileScheduleOpen] = useState(false);
  
  // Form States
  const [meetingName, setMeetingName] = useState('');
  const [meetingLink, setMeetingLink] = useState('');
  const [meetingMode, setMeetingMode] = useState('native'); // 'native' | 'external'
  const [meetingCallType, setMeetingCallType] = useState('video'); // 'video' | 'audio'

  const openExternalMeetingLink = (url) => {
    if (!url) return;
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    if (window.EvoriseNative?.openExternalUrl) {
      window.EvoriseNative.openExternalUrl(normalized);
      return;
    }
    const win = window.open(normalized, '_blank', 'noopener,noreferrer');
    if (!win) {
      window.location.href = normalized;
    }
  };

  const handleJoinMeeting = (m) => {
    if (m.roomId) {
      window.dispatchEvent(new CustomEvent('START_NATIVE_CALL', {
        detail: { roomId: m.roomId, type: m.callType === 'audio' ? 'audio' : 'video' }
      }));
      return;
    }
    if (m.link) {
      openExternalMeetingLink(m.link);
    }
  };
  
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'meetings'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setMeetings(data.sort((a,b) => b.startedAt - a.startedAt));
    });
    return () => unsub();
  }, []);

  const handleCreateMeeting = async (e) => {
    e.preventDefault();
    if (!meetingName.trim()) return;
    if (meetingMode === 'external' && !meetingLink.trim()) return;

    const now = Date.now();
    const roomId = meetingMode === 'native'
      ? `Evorise_Meet_${now}_${Math.random().toString(36).substring(2, 8)}`
      : null;

    let finalLink = meetingLink.trim();
    if (meetingMode === 'external' && finalLink && !/^https?:\/\//i.test(finalLink)) {
      finalLink = 'https://' + finalLink;
    }

    try {
      await addDoc(collection(db, 'meetings'), {
        name: meetingName.trim(),
        link: finalLink || '',
        roomId: roomId,
        isNativeRoom: meetingMode === 'native',
        callType: meetingCallType,
        createdBy: userData?.name || 'Admin',
        creatorId: currentUser?.uid,
        isActive: true,
        startedAt: now
      });

      if (roomId) {
        await addDoc(collection(db, 'calls'), {
          type: meetingCallType === 'audio' ? 'audio' : 'meeting',
          status: 'ringing',
          callerId: currentUser?.uid,
          callerName: userData?.name || 'Admin',
          targetUid: 'all',
          roomId,
          createdAt: now,
          lastPing: now,
        });
      }

      sendNotification({
        title: 'Live Meeting Started',
        body: `Join ${meetingName.trim()} now!`,
        module: 'meetings',
        targetUid: 'all',
        type: 'call'
      });

      logActivity({ action: 'START_MEETING', module: 'meetings', detail: `Started live meeting: ${meetingName.trim()}` });

      setIsModalOpen(false);
      setMobileScheduleOpen(false);
      setMeetingName('');
      setMeetingLink('');

      if (roomId) {
        window.dispatchEvent(new CustomEvent('START_NATIVE_CALL', {
          detail: { roomId, type: meetingCallType === 'audio' ? 'audio' : 'video' }
        }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const endMeeting = async (meeting) => {
    if (await confirm('Are you sure you want to end this meeting?')) {
      await updateDoc(doc(db, 'meetings', meeting.id), { isActive: false, endedAt: Date.now() });
      logActivity({ action: 'END_MEETING', module: 'meetings', detail: `Ended meeting: ${meeting.name}` });
    }
  };

  const deleteMeeting = async (id) => {
    if (await confirm('Delete this meeting record permanently?')) {
      await deleteDoc(doc(db, 'meetings', id));
    }
  };

  const activeMeetings = meetings.filter(m => m.isActive);
  const pastMeetings = meetings.filter(m => !m.isActive);

  const handleInstantMeeting = async (callType = 'video') => {
    const now = Date.now();
    const roomId = `Evorise_Meet_${now}_${Math.random().toString(36).substring(2, 8)}`;
    const hostName = userData?.name || currentUser?.email?.split('@')[0] || 'Admin';
    const mName = callType === 'audio' ? `Voice Huddle · ${hostName}` : `Live Meeting · ${hostName}`;

    try {
      await addDoc(collection(db, 'meetings'), {
        name: mName,
        link: '',
        roomId,
        isNativeRoom: true,
        callType,
        createdBy: hostName,
        creatorId: currentUser?.uid,
        isActive: true,
        startedAt: now
      });

      await addDoc(collection(db, 'calls'), {
        type: callType === 'audio' ? 'audio' : 'meeting',
        status: 'ringing',
        callerId: currentUser?.uid,
        callerName: hostName,
        targetUid: 'all',
        roomId,
        createdAt: now,
        lastPing: now,
      });

      sendNotification({
        title: `${hostName} started a live ${callType === 'audio' ? 'Voice Huddle' : 'Video Meeting'}`,
        body: 'Tap to join the Evorise room immediately',
        module: 'meetings',
        targetUid: 'all',
        type: 'call'
      });
    } catch (err) {
      console.error('Instant meeting error:', err);
    }

    window.dispatchEvent(new CustomEvent('START_NATIVE_CALL', {
      detail: { roomId, type: callType === 'audio' ? 'audio' : 'video' }
    }));
  };

  // ── MOBILE NATIVE RENDER (EVORISE OS 4.2 INTELLIGENT MEETINGS UI) ─────
  if (isMobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', background: 'var(--evo-bg, #F2F4F8)', height: '100%', overflow: 'hidden' }}>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '12px 14px calc(108px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* Intelligent Top Command Card with Signature Vertical Hanging Action Rail */}
          <div style={{
            background: 'var(--evo-surface, #FFFFFF)',
            border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
            borderRadius: '18px',
            padding: '14px 15px',
            boxShadow: '0 2px 10px rgba(15,23,42,0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--evo-text, #0F172A)', letterSpacing: '-0.02em' }}>
                Evorise Meet Rooms
              </div>
              <div style={{ fontSize: 12, color: 'var(--evo-text-muted, #64748B)', fontWeight: 600, marginTop: 2 }}>
                {activeMeetings.length > 0 ? `${activeMeetings.length} live session${activeMeetings.length > 1 ? 's' : ''} right now` : '1-tap built-in HD voice & video rooms'}
              </div>
            </div>

            <HangingActionMenu
              direction="down"
              align="right"
              size="md"
              accent="#0066CC"
              triggerLabel="Start"
              triggerIcon={<Video size={16} strokeWidth={2.4} />}
              ariaLabel="Start or schedule meeting"
              items={[
                { id: 'instant-video', label: 'Instant Video Room', icon: <Video size={17} />, color: '#10B981', onClick: () => handleInstantMeeting('video') },
                { id: 'instant-audio', label: 'Voice Huddle', icon: <Phone size={17} />, color: '#0EA5E9', onClick: () => handleInstantMeeting('audio') },
                { id: 'schedule-native', label: 'New Evorise Room', icon: <Sparkles size={17} />, color: '#0066CC', onClick: () => { setMeetingMode('native'); setMobileScheduleOpen(true); } },
                { id: 'schedule-ext', label: 'External Link (Meet/Zoom)', icon: <Link2 size={17} />, color: '#7C3AED', onClick: () => { setMeetingMode('external'); setMobileScheduleOpen(true); } },
              ]}
            />
          </div>

          {/* Live Now */}
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--evo-text-muted, #64748B)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
              <span style={{ width: '7px', height: '7px', background: '#10B981', borderRadius: '50%', display: 'inline-block', boxShadow: '0 0 0 3px rgba(16,185,129,0.22)' }} />
              Live Now ({activeMeetings.length})
            </div>

            {activeMeetings.length === 0 ? (
              <div style={{
                background: 'var(--evo-surface, #FFFFFF)',
                border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
                borderRadius: '18px',
                padding: '26px 20px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}>
                <div style={{ width: 48, height: 48, borderRadius: 15, background: 'rgba(16,185,129,0.1)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Video size={22} />
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--evo-text, #0F172A)' }}>No live meetings right now</div>
                  <div style={{ fontSize: 12.5, color: 'var(--evo-text-muted, #64748B)', marginTop: 3 }}>Launch an instant in-app room in one tap</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleInstantMeeting('video')}
                  style={{
                    marginTop: 4,
                    padding: '10px 18px',
                    borderRadius: 12,
                    border: 'none',
                    background: 'linear-gradient(135deg, #10B981, #059669)',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    fontSize: 13.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(16,185,129,0.28)',
                  }}
                >
                  <Video size={16} /> Start Instant Room
                </button>
              </div>
            ) : activeMeetings.map(m => (
              <div key={m.id} style={{
                background: 'var(--evo-surface, #FFFFFF)',
                border: '1px solid rgba(16,185,129,0.28)',
                borderRadius: '18px',
                padding: '14px 15px',
                boxShadow: '0 4px 16px rgba(15,23,42,0.05)',
                marginBottom: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: 'rgba(16,185,129,0.14)', color: '#059669', letterSpacing: '0.04em' }}>
                        ● LIVE {m.roomId ? 'IN-APP' : 'EXTERNAL'}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--evo-text-muted, #64748B)' }}>
                        {new Date(m.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div style={{ fontSize: '15.5px', fontWeight: 800, color: 'var(--evo-text, #0F172A)', lineHeight: 1.25 }}>{m.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--evo-text-muted, #64748B)', marginTop: 3, fontWeight: 500 }}>
                      Host: {m.createdBy}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => handleJoinMeeting(m)}
                    style={{
                      flex: 1,
                      padding: '11px 14px',
                      background: 'linear-gradient(135deg, #10B981, #059669)',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: 12,
                      fontWeight: 700,
                      fontSize: '13.5px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '7px',
                      cursor: 'pointer',
                    }}
                  >
                    {m.callType === 'audio' ? <Phone size={15} /> : <Video size={15} />}
                    {m.roomId ? 'Join Live Room' : 'Open Link'}
                  </button>
                  {m.link && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(m.link);
                        window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Meeting link copied!', type: 'success' } }));
                      }}
                      style={{ padding: '11px 12px', background: 'var(--evo-surface-2, #F1F5F9)', color: '#0066CC', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                    >
                      <Copy size={14} />
                    </button>
                  )}
                  {(isAdmin || m.creatorId === currentUser?.uid) && (
                    <button
                      type="button"
                      onClick={() => endMeeting(m)}
                      style={{ padding: '11px 14px', background: 'rgba(239,68,68,0.12)', color: '#DC2626', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}
                    >
                      End
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Past Meetings */}
          {pastMeetings.length > 0 && (
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--evo-text-muted, #64748B)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: '10px' }}>Recent Sessions</div>
              <div style={{ background: 'var(--evo-surface, #FFFFFF)', border: '1px solid var(--evo-border, rgba(15,23,42,0.07))', borderRadius: '18px', overflow: 'hidden' }}>
                {pastMeetings.slice(0, 15).map((m, i) => (
                  <div key={m.id} style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '11px', borderBottom: i < Math.min(pastMeetings.length, 15) - 1 ? '1px solid var(--evo-border, rgba(15,23,42,0.06))' : 'none' }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(0,102,204,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {m.callType === 'audio' ? <Phone size={16} color="#0066CC" /> : <Video size={16} color="#0066CC" />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--evo-text, #0F172A)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.name}</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--evo-text-muted, #64748B)' }}>{new Date(m.startedAt).toLocaleDateString()} · {m.createdBy}</div>
                    </div>
                    {isAdmin && (
                      <button type="button" onClick={() => deleteMeeting(m.id)} style={{ background: 'rgba(239,68,68,0.1)', border: 'none', borderRadius: 9, color: '#DC2626', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Native Finger-Draggable Schedule / New Room Bottom Sheet (Zero × button!) */}
        <MobileBottomSheet
          open={Boolean(isModalOpen || mobileScheduleOpen)}
          onClose={() => { setIsModalOpen(false); setMobileScheduleOpen(false); }}
          title={meetingMode === 'native' ? 'Start Evorise Live Room' : 'Share External Meeting'}
          subtitle={meetingMode === 'native' ? 'Built-in audio/video room — zero login wall' : 'Google Meet, Zoom, or Microsoft Teams link'}
          zIndex={10110}
          maxHeight="82dvh"
        >
          <form onSubmit={handleCreateMeeting} style={{ padding: '14px 16px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Mode Switcher */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 4, borderRadius: 12, background: 'var(--evo-surface-2, #F1F5F9)' }}>
              <button
                type="button"
                onClick={() => setMeetingMode('native')}
                style={{
                  padding: '8px', borderRadius: 9, border: 'none', fontWeight: 700, fontSize: 12.5, cursor: 'pointer',
                  background: meetingMode === 'native' ? 'var(--evo-surface, #FFFFFF)' : 'transparent',
                  color: meetingMode === 'native' ? '#0066CC' : 'var(--evo-text-muted, #64748B)',
                  boxShadow: meetingMode === 'native' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                }}
              >
                Evorise Room
              </button>
              <button
                type="button"
                onClick={() => setMeetingMode('external')}
                style={{
                  padding: '8px', borderRadius: 9, border: 'none', fontWeight: 700, fontSize: 12.5, cursor: 'pointer',
                  background: meetingMode === 'external' ? 'var(--evo-surface, #FFFFFF)' : 'transparent',
                  color: meetingMode === 'external' ? '#0066CC' : 'var(--evo-text-muted, #64748B)',
                  boxShadow: meetingMode === 'external' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                }}
              >
                External URL
              </button>
            </div>

            <div>
              <label style={{ fontSize: '12px', color: 'var(--evo-text-muted, #64748B)', fontWeight: 700, display: 'block', marginBottom: '6px' }}>Meeting Topic</label>
              <input value={meetingName} onChange={e => setMeetingName(e.target.value)} placeholder="e.g. Daily Standup, Client Pitch" required style={{ width: '100%', padding: '12px 14px', background: 'var(--evo-surface-2, #F8FAFC)', border: '1px solid var(--evo-border, rgba(15,23,42,0.1))', borderRadius: '12px', fontSize: '14.5px', outline: 'none', color: 'var(--evo-text, #0F172A)', boxSizing: 'border-box' }} />
            </div>

            {meetingMode === 'native' ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setMeetingCallType('video')}
                  style={{
                    padding: '11px', borderRadius: 12, fontWeight: 700, fontSize: 13, cursor: 'pointer',
                    border: meetingCallType === 'video' ? '1.5px solid #0066CC' : '1px solid var(--evo-border, rgba(15,23,42,0.1))',
                    background: meetingCallType === 'video' ? 'rgba(0,102,204,0.1)' : 'var(--evo-surface-2, #F8FAFC)',
                    color: meetingCallType === 'video' ? '#0066CC' : 'var(--evo-text-muted, #475569)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  }}
                >
                  <Video size={15} /> Video + Audio
                </button>
                <button
                  type="button"
                  onClick={() => setMeetingCallType('audio')}
                  style={{
                    padding: '11px', borderRadius: 12, fontWeight: 700, fontSize: 13, cursor: 'pointer',
                    border: meetingCallType === 'audio' ? '1.5px solid #10B981' : '1px solid var(--evo-border, rgba(15,23,42,0.1))',
                    background: meetingCallType === 'audio' ? 'rgba(16,185,129,0.1)' : 'var(--evo-surface-2, #F8FAFC)',
                    color: meetingCallType === 'audio' ? '#059669' : 'var(--evo-text-muted, #475569)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  }}
                >
                  <Phone size={15} /> Audio Huddle
                </button>
              </div>
            ) : (
              <div>
                <label style={{ fontSize: '12px', color: 'var(--evo-text-muted, #64748B)', fontWeight: 700, display: 'block', marginBottom: '6px' }}>Meeting URL</label>
                <input value={meetingLink} onChange={e => setMeetingLink(e.target.value)} placeholder="https://meet.google.com/..." required style={{ width: '100%', padding: '12px 14px', background: 'var(--evo-surface-2, #F8FAFC)', border: '1px solid var(--evo-border, rgba(15,23,42,0.1))', borderRadius: '12px', fontSize: '14.5px', outline: 'none', color: 'var(--evo-text, #0F172A)', boxSizing: 'border-box' }} />
              </div>
            )}

            <button type="submit" style={{ padding: '14px', background: 'linear-gradient(135deg, #0066CC, #0052A8)', color: 'white', border: 'none', borderRadius: '13px', fontWeight: 700, fontSize: '15px', cursor: 'pointer', marginTop: '4px', boxShadow: '0 6px 16px rgba(0,102,204,0.28)' }}>
              {meetingMode === 'native' ? 'Launch Live Room Now' : 'Go Live & Notify Team'}
            </button>
          </form>
        </MobileBottomSheet>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '20px' }}>
      
      {/* Header */}
      <div className="glass-panel" style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', gap: isMobile ? '16px' : '0', padding: isMobile ? '20px' : '24px 32px', borderRadius: '24px', background: 'var(--bg-matte)' }}>
        <div>
          <h2 style={{ fontSize: isMobile ? '24px' : '28px', fontWeight: 800, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Video size={isMobile ? 24 : 32} color="var(--color-ocean-blue)" /> Meeting Universe
          </h2>
          <p style={{ margin: '4px 0 0 0', color: 'var(--text-secondary)' }}>Centralized hub for all team video conferences and external links.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '12px', width: isMobile ? '100%' : 'auto' }}>
          <button 
            onClick={handleInstantMeeting}
            style={{ background: '#10b981', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 600, fontSize: '15px', display: 'flex', alignItems: 'center', justifyContent: isMobile ? 'center' : 'flex-start', gap: '8px', cursor: 'pointer', boxShadow: '0 8px 16px rgba(16,185,129,0.25)', width: isMobile ? '100%' : 'auto' }}
          >
            <Video size={20} /> Instant Meeting
          </button>
          <button 
            onClick={() => setIsModalOpen(true)}
            style={{ background: 'linear-gradient(135deg, var(--color-ocean-blue) 0%, #004488 100%)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 600, fontSize: '15px', display: 'flex', alignItems: 'center', justifyContent: isMobile ? 'center' : 'flex-start', gap: '8px', cursor: 'pointer', boxShadow: '0 8px 16px rgba(0,102,204,0.25)', width: isMobile ? '100%' : 'auto' }}
          >
            <Plus size={20} /> Schedule Meeting
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '24px', flex: 1, overflow: isMobile ? 'auto' : 'hidden' }}>
        
        {/* Active Meetings */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '16px', overflowY: isMobile ? 'visible' : 'auto' }}>
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="live-dot" style={{ width: '8px', height: '8px', background: '#10b981', borderRadius: '50%', display: 'inline-block' }}></span>
            LIVE NOW
          </h3>
          
          {activeMeetings.length === 0 ? (
            <div className="matte-3d" style={{ padding: '60px', textAlign: 'center', borderRadius: '24px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
              <VideoOff size={48} style={{ opacity: 0.3 }} />
              <div style={{ fontSize: '16px', fontWeight: 600 }}>No active meetings right now</div>
            </div>
          ) : (
            activeMeetings.map(m => (
              <div key={m.id} className="matte-3d" style={{ padding: '24px', borderRadius: '20px', background: 'white', display: 'flex', flexDirection: 'column', gap: '16px', border: '1px solid #10b98130', borderLeft: '4px solid #10b981' }}>
                <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'flex-start', gap: isMobile ? '12px' : '0' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>{m.name}</h4>
                    <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Clock size={14}/> Started at {new Date(m.startedAt).toLocaleTimeString()} by {m.createdBy}
                    </p>
                  </div>
                  {(isAdmin || m.creatorId === currentUser?.uid) && (
                    <button onClick={() => endMeeting(m)} style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                      End Meeting
                    </button>
                  )}
                </div>
                
                <button
                  type="button"
                  onClick={() => handleJoinMeeting(m)}
                  style={{ width: '100%', background: '#10b981', color: 'white', border: 'none', padding: '16px', borderRadius: '12px', fontWeight: 700, fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', cursor: 'pointer', boxShadow: '0 8px 24px rgba(16,185,129,0.3)' }}
                >
                  <Video size={20} /> {m.roomId ? 'Join Live Room Now' : 'Join Meeting Now'}
                </button>
              </div>
            ))
          )}
        </div>

        {/* Past Meetings */}
        <div style={{ width: isMobile ? '100%' : '380px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: isMobile ? 'visible' : 'auto' }}>
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--text-secondary)' }}>Past Meetings</h3>
          {pastMeetings.length === 0 ? (
            <div className="matte-3d" style={{ padding: '40px 20px', textAlign: 'center', borderRadius: '20px', color: 'var(--text-secondary)', fontSize: '14px' }}>
              No past meetings recorded.
            </div>
          ) : (
            pastMeetings.map(m => (
              <div key={m.id} className="matte-3d" style={{ padding: '16px', borderRadius: '16px', background: 'white', display: 'flex', flexDirection: 'column', gap: '8px', border: '1px solid var(--glass-border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>{m.name}</h4>
                  {isAdmin && (
                    <button onClick={() => deleteMeeting(m.id)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px' }}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CalendarIcon size={12}/> {new Date(m.startedAt).toLocaleDateString()}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Users size={12}/> Hosted by {m.createdBy}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* CREATE MODAL */}
      {isModalOpen && (
        <div onClick={() => setIsModalOpen(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 1000 }}>
          <form onClick={e => e.stopPropagation()} onSubmit={handleCreateMeeting} style={{ background: 'white', width: '100%', maxWidth: isMobile ? '100%' : '440px', borderRadius: isMobile ? '24px 24px 0 0' : '24px', padding: isMobile ? '24px' : '32px', paddingBottom: isMobile ? 'max(24px, env(safe-area-inset-bottom))' : '32px', position: 'relative', boxShadow: '0 24px 48px rgba(0,0,0,0.2)', animation: isMobile ? 'slide-up 0.3s ease-out' : 'float-in 0.3s ease-out' }}>
            {isMobile && <div style={{ width: '40px', height: '4px', background: 'var(--glass-border)', borderRadius: '2px', margin: '0 auto 16px' }} />}
            <button type="button" onClick={() => setIsModalOpen(false)} style={{ position: 'absolute', top: isMobile ? '16px' : '24px', right: isMobile ? '16px' : '24px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <X size={24}/>
            </button>
            <h3 style={{ margin: '0 0 24px 0', fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Video size={28} color="var(--color-ocean-blue)"/> Host Meeting
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Meeting Topic / Name</label>
                <input 
                  type="text" 
                  value={meetingName}
                  onChange={e => setMeetingName(e.target.value)}
                  placeholder="e.g. Daily Standup"
                  required
                  style={{ width: '100%', padding: '14px', borderRadius: '12px', border: '2px solid #e2e8f0', outline: 'none', fontSize: '15px' }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Meeting URL (Zoom, Meet, Teams)</label>
                <input 
                  type="text" 
                  value={meetingLink}
                  onChange={e => setMeetingLink(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  required
                  style={{ width: '100%', padding: '14px', borderRadius: '12px', border: '2px solid #e2e8f0', outline: 'none', fontSize: '15px' }}
                />
              </div>

              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '13px', color: '#64748b', lineHeight: '1.5' }}>
                <strong>Tip:</strong> Paste your external meeting link above. When you start the meeting, team members will be notified and can join directly by clicking the link in the Meeting Universe.
              </div>

              <button type="submit" style={{ width: '100%', padding: '16px', borderRadius: '12px', border: 'none', background: 'var(--color-ocean-blue)', color: 'white', fontWeight: 700, fontSize: '16px', cursor: 'pointer', marginTop: '8px', boxShadow: '0 8px 16px rgba(0,102,204,0.2)' }}>
                Go Live
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
};

export default Meetings;
