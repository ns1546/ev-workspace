import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../firebase';
import {
  collection, doc, setDoc, addDoc, onSnapshot, query, orderBy, limit, serverTimestamp, deleteDoc
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useIsMobile } from '../hooks/useIsMobile';
import {
  Laptop, Smartphone, Send, Copy, ExternalLink, Bell, Check, ArrowRightLeft,
  Trash2, Sparkles, Briefcase, FileText, Target, MessageCircle, Mail, Video
} from 'lucide-react';

const getCurrentDeviceKind = () => {
  if (typeof window === 'undefined') return 'desktop';
  if (window.EvoriseNative) return 'mobile';
  return window.innerWidth <= 900 ? 'mobile' : 'desktop';
};

const getDeviceLabel = () => {
  if (typeof window === 'undefined') return 'Office PC';
  if (window.EvoriseNative) return 'Evorise Android';
  return window.innerWidth <= 900 ? 'Mobile Browser' : 'Office Laptop / Web';
};

/**
 * Global background listener mounted in App.jsx.
 * Keeps this device's presence online and surfaces incoming commands
 * sent from the user's paired Laptop/PC or Mobile device.
 */
export const DeviceSyncListener = () => {
  const { currentUser } = useAuth();
  const [incomingToast, setIncomingToast] = useState(null);
  const deviceKind = getCurrentDeviceKind();

  // Heartbeat presence every 30s
  useEffect(() => {
    if (!currentUser?.uid) return;
    const devId = `${deviceKind}_${window.EvoriseNative ? 'apk' : 'web'}`;
    const devRef = doc(db, 'device_bridge', currentUser.uid, 'devices', devId);
    const beat = () => {
      setDoc(devRef, {
        kind: deviceKind,
        label: getDeviceLabel(),
        lastSeen: Date.now(),
        updatedAt: serverTimestamp(),
      }, { merge: true }).catch(() => {});
    };
    beat();
    const timer = setInterval(beat, 30000);
    return () => clearInterval(timer);
  }, [currentUser?.uid, deviceKind]);

  // Listen for latest incoming command targeted at this deviceKind (or 'all')
  useEffect(() => {
    if (!currentUser?.uid) return;
    const bootTime = Date.now() - 4000;
    const q = query(
      collection(db, 'device_bridge', currentUser.uid, 'commands'),
      orderBy('createdAtMs', 'desc'),
      limit(5)
    );
    const seen = new Set();
    const unsub = onSnapshot(q, (snap) => {
      snap.docs.forEach((d) => {
        const data = { id: d.id, ...d.data() };
        if (seen.has(d.id)) return;
        seen.add(d.id);
        if (!data.createdAtMs || data.createdAtMs < bootTime) return;
        if (data.fromKind === deviceKind && data.targetKind !== 'all') return;
        if (data.targetKind && data.targetKind !== deviceKind && data.targetKind !== 'all') return;

        if (data.type === 'ping') {
          if (window.navigator?.vibrate) window.navigator.vibrate([120, 80, 120]);
          if (window.EvoriseNative?.dispatchAlert) {
            window.EvoriseNative.dispatchAlert(JSON.stringify({
              id: `bridge_ping_${d.id}`,
              title: `${data.fromLabel || 'Paired Device'} Ping`,
              body: data.payload || 'Attention requested from your connected office device.',
              type: 'warning',
              module: 'devicesync',
            }));
          }
        }
        setIncomingToast(data);
        setTimeout(() => {
          setIncomingToast(cur => (cur?.id === d.id ? null : cur));
        }, 9000);
      });
    }, () => {});
    return () => unsub();
  }, [currentUser?.uid, deviceKind]);

  if (!incomingToast) return null;

  const handleAction = () => {
    if (incomingToast.type === 'handoff' && incomingToast.menu) {
      window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: incomingToast.menu } }));
    } else if (incomingToast.type === 'open_url' && incomingToast.payload) {
      window.open(incomingToast.payload, '_blank', 'noopener,noreferrer');
    } else if (incomingToast.type === 'clipboard' && incomingToast.payload) {
      navigator.clipboard?.writeText(incomingToast.payload).catch(() => {});
    }
    setIncomingToast(null);
  };

  return (
    <div style={{
      position: 'fixed',
      top: 'calc(env(safe-area-inset-top, 12px) + 12px)',
      left: '50%',
      transform: 'translateX(-50%)',
      width: 'min(92vw, 420px)',
      background: '#0F172A',
      color: '#FFFFFF',
      borderRadius: 16,
      padding: '12px 14px',
      boxShadow: '0 14px 36px rgba(15, 23, 42, 0.35)',
      zIndex: 99998,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: '#60A5FA', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {incomingToast.fromKind === 'desktop' ? '💻 From Laptop / PC' : '📱 From Mobile'}
        </div>
        <div style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
          {incomingToast.type === 'handoff'
            ? `Open ${incomingToast.label || incomingToast.menu}`
            : incomingToast.type === 'open_url'
              ? `Link: ${incomingToast.payload}`
              : incomingToast.payload || 'Office ping'}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          onClick={handleAction}
          style={{
            border: 'none',
            borderRadius: 10,
            padding: '7px 12px',
            background: '#0066CC',
            color: '#FFFFFF',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {incomingToast.type === 'clipboard' ? 'Copy' : incomingToast.type === 'ping' ? 'Dismiss' : 'Open'}
        </button>
      </div>
    </div>
  );
};

const DeviceSyncHub = () => {
  const { currentUser } = useAuth();
  const isMobile = useIsMobile();
  const deviceKind = getCurrentDeviceKind();
  const targetKind = deviceKind === 'mobile' ? 'desktop' : 'mobile';

  const [devices, setDevices] = useState([]);
  const [commands, setCommands] = useState([]);
  const [clipText, setClipText] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const flashToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2500);
  };

  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsubDevs = onSnapshot(collection(db, 'device_bridge', currentUser.uid, 'devices'), (snap) => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setDevices(list);
    });
    const q = query(
      collection(db, 'device_bridge', currentUser.uid, 'commands'),
      orderBy('createdAtMs', 'desc'),
      limit(20)
    );
    const unsubCmds = onSnapshot(q, (snap) => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setCommands(list);
    });
    return () => {
      unsubDevs();
      unsubCmds();
    };
  }, [currentUser?.uid]);

  const sendCommand = async ({ type, payload = '', menu = '', label = '' }) => {
    if (!currentUser?.uid) {
      flashToast('Sign in required to sync devices');
      return;
    }
    try {
      await addDoc(collection(db, 'device_bridge', currentUser.uid, 'commands'), {
        type,
        payload,
        menu,
        label,
        fromKind: deviceKind,
        fromLabel: getDeviceLabel(),
        targetKind,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
      flashToast(deviceKind === 'mobile' ? 'Sent to Laptop / PC!' : 'Sent to Mobile App!');
    } catch (err) {
      console.error('DeviceSync sendCommand error:', err);
      flashToast('Sync failed — check internet connection');
    }
  };

  const webAppUrl = 'https://evorise-workspace-600d4.web.app';
  const pairCode = currentUser?.uid ? `EVO-${currentUser.uid.slice(0, 6).toUpperCase()}` : 'EVO-GUEST';

  const now = Date.now();
  const mobileOnline = useMemo(() => devices.some(d => d.kind === 'mobile' && (now - (d.lastSeen || 0)) < 120000), [devices, now]);
  const desktopOnline = useMemo(() => devices.some(d => d.kind === 'desktop' && (now - (d.lastSeen || 0)) < 120000), [devices, now]);

  const handoffModules = [
    { menu: 'evoboard', label: 'EvoBoard', icon: <Briefcase size={15} />, color: '#0066CC', bg: 'rgba(0,102,204,0.1)' },
    { menu: 'myday', label: 'My Day', icon: <Target size={15} />, color: '#EA580C', bg: 'rgba(234,88,12,0.1)' },
    { menu: 'evonotes', label: 'Evo Notes', icon: <FileText size={15} />, color: '#D97706', bg: 'rgba(217,119,6,0.1)' },
    { menu: 'whatsapp', label: 'Chat', icon: <MessageCircle size={15} />, color: '#059669', bg: 'rgba(5,150,105,0.1)' },
    { menu: 'mailbox', label: 'Mail', icon: <Mail size={15} />, color: '#7C3AED', bg: 'rgba(124,58,237,0.1)' },
    { menu: 'meetings', label: 'Meetings', icon: <Video size={15} />, color: '#0284C7', bg: 'rgba(2,132,199,0.1)' },
  ];

  return (
    <div className={isMobile ? 'mob-page' : ''} style={{ padding: isMobile ? '10px 16px 120px' : '20px', maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header & Live Device Status */}
      <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '16px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#0066CC' }}>
              Office Continuity Bridge
            </div>
            <h2 style={{ margin: '2px 0 0', fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              PC & Mobile Sync
            </h2>
          </div>
          <button
            type="button"
            onClick={() => sendCommand({ type: 'ping', payload: `Office ping from ${getDeviceLabel()}` })}
            style={{ border: 'none', borderRadius: 12, padding: '8px 13px', background: 'rgba(255,104,32,0.12)', color: '#EA580C', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
          >
            <Bell size={14} /> Ping {deviceKind === 'mobile' ? 'PC' : 'Mobile'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div style={{ background: '#F8FAFC', borderRadius: 14, padding: '11px 12px', display: 'flex', alignItems: 'center', gap: 10, border: deviceKind === 'mobile' ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.06)' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(0,102,204,0.1)', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Smartphone size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>Mobile App</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: mobileOnline ? '#059669' : '#94A3B8' }}>
                {mobileOnline ? '● Connected' : '○ Standby'}
              </div>
            </div>
          </div>

          <div style={{ background: '#F8FAFC', borderRadius: 14, padding: '11px 12px', display: 'flex', alignItems: 'center', gap: 10, border: deviceKind === 'desktop' ? '1.5px solid #0066CC' : '1px solid rgba(15,23,42,0.06)' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(124,58,237,0.1)', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Laptop size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>Laptop / Web</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: desktopOnline ? '#059669' : '#94A3B8' }}>
                {desktopOnline ? '● Connected' : '○ Standby'}
              </div>
            </div>
          </div>
        </div>

        {/* Laptop & iPhone Quick Connect Bar */}
        <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 12, background: '#EFF6FF', border: '1px solid rgba(0,102,204,0.16)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0066CC' }}>
              Pair Code: {pairCode}
            </span>
            <span style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>
              Open on Laptop or iPhone Safari
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: '#0F172A', background: '#FFFFFF', padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(15,23,42,0.08)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {webAppUrl}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(webAppUrl).catch(() => {});
                flashToast('Laptop link copied!');
              }}
              style={{ border: 'none', borderRadius: 8, padding: '7px 11px', background: '#0066CC', color: '#FFFFFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              Copy Link
            </button>
          </div>
        </div>
      </div>

      {/* Shared Universal Clipboard */}
      <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '15px 16px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <ArrowRightLeft size={15} color="#0066CC" /> Universal Office Clipboard
        </div>
        <textarea
          value={clipText}
          onChange={e => setClipText(e.target.value)}
          placeholder={`Type or paste text, client notes, or scripts to send to your ${deviceKind === 'mobile' ? 'Laptop / PC' : 'Mobile'}…`}
          rows={3}
          style={{ width: '100%', boxSizing: 'border-box', borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: '#F8FAFC', padding: '10px 12px', fontSize: 14, outline: 'none', resize: 'vertical' }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
          <button
            type="button"
            disabled={!clipText.trim()}
            onClick={async () => {
              await sendCommand({ type: 'clipboard', payload: clipText.trim() });
              setClipText('');
            }}
            style={{ border: 'none', borderRadius: 11, padding: '9px 15px', background: '#0066CC', color: '#FFFFFF', fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', opacity: clipText.trim() ? 1 : 0.5 }}
          >
            <Send size={14} /> Send to {deviceKind === 'mobile' ? 'PC' : 'Mobile'}
          </button>
        </div>
      </div>

      {/* Send URL / Open on Other Screen */}
      <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '15px 16px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <ExternalLink size={15} color="#059669" /> Open Link on {deviceKind === 'mobile' ? 'Laptop / PC' : 'Mobile'}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="url"
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
            placeholder="https://drive.google.com/…"
            style={{ flex: 1, minWidth: 0, borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: '#F8FAFC', padding: '10px 12px', fontSize: 14, outline: 'none' }}
          />
          <button
            type="button"
            disabled={!urlInput.trim()}
            onClick={async () => {
              const raw = urlInput.trim().startsWith('http') ? urlInput.trim() : `https://${urlInput.trim()}`;
              await sendCommand({ type: 'open_url', payload: raw });
              setUrlInput('');
            }}
            style={{ border: 'none', borderRadius: 12, padding: '0 14px', background: '#059669', color: '#FFFFFF', fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: urlInput.trim() ? 1 : 0.5, flexShrink: 0 }}
          >
            Push
          </button>
        </div>
      </div>

      {/* 1-Tap Workspace Handoff */}
      <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '15px 16px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={15} color="#7C3AED" /> Continue Workspace on {deviceKind === 'mobile' ? 'Laptop / PC' : 'Mobile'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {handoffModules.map(m => (
            <button
              key={m.menu}
              type="button"
              onClick={() => sendCommand({ type: 'handoff', menu: m.menu, label: m.label })}
              style={{ border: '1px solid rgba(15,23,42,0.06)', borderRadius: 12, padding: '10px 6px', background: '#F8FAFC', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer' }}
            >
              <div style={{ width: 30, height: 30, borderRadius: 9, background: m.bg, color: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {m.icon}
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0F172A' }}>{m.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Recent Synced Drops */}
      <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '15px 16px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 10 }}>
          Recent Synced Activity ({commands.length})
        </div>
        {commands.length === 0 ? (
          <div style={{ fontSize: 13, color: '#94A3B8', textAlign: 'center', padding: '16px 0' }}>
            Sign in on your Laptop/PC web browser and Mobile app with the same account to sync clipboard, links, and screens instantly.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {commands.map(cmd => (
              <div key={cmd.id} style={{ background: '#F8FAFC', borderRadius: 12, padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>
                    {cmd.fromKind === 'mobile' ? '📱 Mobile' : '💻 Laptop'} · {cmd.type.replace('_', ' ').toUpperCase()}
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: '#0F172A', marginTop: 2, wordBreak: 'break-word' }}>
                    {cmd.type === 'handoff' ? `Open ${cmd.label || cmd.menu}` : cmd.payload}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {cmd.type === 'clipboard' && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(cmd.payload || '').catch(() => {});
                        setCopiedId(cmd.id);
                        setTimeout(() => setCopiedId(''), 1500);
                      }}
                      style={{ border: 'none', borderRadius: 8, padding: '6px 9px', background: '#E0F2FE', color: '#0369A1', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    >
                      {copiedId === cmd.id ? <Check size={12} /> : <Copy size={12} />}
                      {copiedId === cmd.id ? 'Copied' : 'Copy'}
                    </button>
                  )}
                  {cmd.type === 'open_url' && (
                    <button
                      type="button"
                      onClick={() => window.open(cmd.payload, '_blank', 'noopener,noreferrer')}
                      style={{ border: 'none', borderRadius: 8, padding: '6px 9px', background: '#DCFCE7', color: '#15803D', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Open
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'device_bridge', currentUser.uid, 'commands', cmd.id))}
                    style={{ border: 'none', background: 'transparent', color: '#94A3B8', padding: 4, cursor: 'pointer' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {toastMsg && <div className="eb-toast">{toastMsg}</div>}
    </div>
  );
};

export default DeviceSyncHub;
