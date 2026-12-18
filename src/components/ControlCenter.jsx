import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Wifi, Cast, Monitor, Volume2, Play, Pause, SkipForward, SkipBack, BellOff, Focus, Power, AlignJustify, Lock, ShieldAlert, Sun, Moon, Laptop } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useIsMobile } from '../hooks/useIsMobile';
import { openNativePowerLab, isNativeKotlinApp } from '../utils/nativeAlertBridge';
import { applyThemeMode, getSavedThemeMode, showSmartToast } from '../utils/themeManager';
import MobileBottomSheet from './MobileBottomSheet';

const ControlCenter = ({ isOpen, onClose, logout }) => {
  const { settings } = useSettings();
  const isMobile = useIsMobile();
  
  // Real System States
  const [wifi, setWifi] = useState(navigator.onLine);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [cozyView, setCozyView] = useState(document.body.classList.contains('compact-view'));
  const [dnd, setDnd] = useState(localStorage.getItem('evorise-dnd') === 'true');
  const [focusMode, setFocusMode] = useState(false);
  const [themeMode, setThemeMode] = useState(() => getSavedThemeMode());
  
  // Sliders
  const [volume, setVolume] = useState(80);
  const [brightness, setBrightness] = useState(100);
  
  // Media Player (Ambient Lofi)
  const [isPlaying, setIsPlaying] = useState(false);
  const [audio] = useState(() => {
    const a = new Audio('https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3');
    a.loop = true;
    return a;
  });

  const ref = useRef(null);

  // Network listener
  useEffect(() => {
    const handleOnline = () => setWifi(true);
    const handleOffline = () => setWifi(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); }
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const handleFullscreen = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFullscreen);
    return () => document.removeEventListener('fullscreenchange', handleFullscreen);
  }, []);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, onClose]);

  // Safe Brightness Dimmer (never sets filter on #root, which broke position:fixed!)
  useEffect(() => {
    const root = document.getElementById('root');
    if (root && root.style.filter) root.style.filter = '';
  }, []);

  const handleThemeSelect = (nextMode) => {
    setThemeMode(nextMode);
    applyThemeMode(nextMode);
    showSmartToast(`Theme set to ${nextMode.charAt(0).toUpperCase() + nextMode.slice(1)}`, { type: 'info' });
  };

  // Audio effect
  useEffect(() => {
    audio.volume = volume / 100;
    if (isPlaying) {
      audio.play().catch(e => {
        console.error('Playback failed', e);
        setIsPlaying(false);
        window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Interact with the page first to play audio', type: 'error' } }));
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, volume, audio]);

  // Cleanup audio
  useEffect(() => {
    return () => audio.pause();
  }, [audio]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.warn(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  };

  const toggleCozyView = () => {
    document.body.classList.toggle('compact-view');
    setCozyView(document.body.classList.contains('compact-view'));
  };

  const toggleDnd = () => {
    const newDnd = !dnd;
    setDnd(newDnd);
    localStorage.setItem('evorise-dnd', newDnd ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('toast', { detail: { message: newDnd ? 'Do Not Disturb Enabled' : 'Do Not Disturb Disabled', type: 'info' } }));
  };

  const triggerFocus = () => {
    setFocusMode(true);
    window.dispatchEvent(new CustomEvent('TRIGGER_DYNAMIC_ISLAND', { detail: { type: 'stopwatch' } }));
    setTimeout(() => setFocusMode(false), 2000);
    onClose();
  };

  const handleLogout = () => {
    if (logout) {
      logout();
    }
    onClose();
  };

  const dimmerOverlay = brightness < 100
    ? createPortal(
        <div
          className="evo-brightness-dimmer"
          style={{ opacity: Math.min(0.65, (100 - brightness) / 100) }}
        />,
        document.body
      )
    : null;

  if (!isOpen) return dimmerOverlay;

  if (isMobile) {
    return (
      <>
        {dimmerOverlay}
        <MobileBottomSheet
          open={isOpen}
          onClose={onClose}
          maxWidth="520px"
          maxHeight="86dvh"
          header={
            <div>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--evo-text, #0F172A)', letterSpacing: '-0.02em' }}>Control Center</div>
              <div style={{ fontSize: 12, color: 'var(--evo-text-subtle, #64748B)', fontWeight: 500 }}>Theme, alerts &amp; quick workspace controls</div>
            </div>
          }
        >
          <div style={{ padding: '14px 16px calc(28px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Theme Selector: Light / Dark / Auto */}
            <div style={{ background: 'var(--evo-surface, #FFFFFF)', borderRadius: 16, padding: 10, border: '1px solid var(--evo-border, rgba(15,23,42,0.07))' }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--evo-text-subtle, #64748B)', textTransform: 'uppercase', marginBottom: 7, paddingLeft: 2 }}>Appearance</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, background: 'var(--evo-surface-2, #F1F5F9)', padding: 4, borderRadius: 12 }}>
                {[
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'system', label: 'Auto', icon: Laptop },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = themeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleThemeSelect(opt.id)}
                      style={{
                        padding: '8px 6px',
                        borderRadius: 9,
                        border: 'none',
                        background: active ? 'var(--evo-surface, #FFFFFF)' : 'transparent',
                        color: active ? 'var(--evo-accent, #0066CC)' : 'var(--evo-text-subtle, #64748B)',
                        boxShadow: active ? '0 1px 4px rgba(15,23,42,0.1)' : 'none',
                        fontSize: 12.5,
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        cursor: 'pointer',
                      }}
                    >
                      <Icon size={14} /> {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                onClick={toggleDnd}
                style={{
                  padding: '14px', borderRadius: 16, border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
                  background: dnd ? 'var(--evo-accent, #0066CC)' : 'var(--evo-surface, #FFFFFF)', color: dnd ? '#FFFFFF' : 'var(--evo-text, #0F172A)',
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, cursor: 'pointer',
                }}
              >
                <BellOff size={20} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>Do Not Disturb</div>
                  <div style={{ fontSize: 11.5, opacity: 0.75 }}>{dnd ? 'Silenced' : 'Active Alerts'}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={toggleCozyView}
                style={{
                  padding: '14px', borderRadius: 16, border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
                  background: cozyView ? 'var(--evo-accent, #0066CC)' : 'var(--evo-surface, #FFFFFF)', color: cozyView ? '#FFFFFF' : 'var(--evo-text, #0F172A)',
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, cursor: 'pointer',
                }}
              >
                <AlignJustify size={20} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>Density</div>
                  <div style={{ fontSize: 11.5, opacity: 0.75 }}>{cozyView ? 'Compact' : 'Comfortable'}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                style={{
                  padding: '14px', borderRadius: 16, border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
                  background: isPlaying ? '#EA580C' : 'var(--evo-surface, #FFFFFF)', color: isPlaying ? '#FFFFFF' : 'var(--evo-text, #0F172A)',
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, cursor: 'pointer',
                }}
              >
                {isPlaying ? <Pause size={20} /> : <Play size={20} />}
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>Focus Audio</div>
                  <div style={{ fontSize: 11.5, opacity: 0.75 }}>{isPlaying ? 'Playing Lofi' : 'Paused'}</div>
                </div>
              </button>

              <div
                style={{
                  padding: '14px', borderRadius: 16, border: '1px solid var(--evo-border, rgba(15,23,42,0.07))',
                  background: 'var(--evo-surface, #FFFFFF)', color: 'var(--evo-text, #0F172A)',
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8,
                }}
              >
                <Wifi size={20} color={wifi ? '#10B981' : '#EF4444'} />
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>Connection</div>
                  <div style={{ fontSize: 11.5, color: wifi ? '#10B981' : '#EF4444', fontWeight: 600 }}>{wifi ? 'Online · Synced' : 'Offline'}</div>
                </div>
              </div>
            </div>

            {isNativeKotlinApp() && (
              <button
                type="button"
                onClick={() => { openNativePowerLab(); onClose(); }}
                style={{
                  width: '100%', padding: '13px 16px', borderRadius: 14, border: 'none',
                  background: 'linear-gradient(135deg, #0066CC, #004FA3)', color: '#FFFFFF',
                  fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer',
                }}
              >
                <ShieldAlert size={18} />
                <span>Open Alert Shield Power Lab</span>
              </button>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => { window.dispatchEvent(new CustomEvent('lock-os')); onClose(); }}
                style={{ flex: 1, padding: '12px', borderRadius: 14, border: '1px solid var(--evo-border, rgba(15,23,42,0.08))', background: 'var(--evo-surface, #FFFFFF)', color: 'var(--evo-text, #0F172A)', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer' }}
              >
                <Lock size={15} /> Lock OS
              </button>
              <button
                type="button"
                onClick={handleLogout}
                style={{ flex: 1, padding: '12px', borderRadius: 14, border: 'none', background: 'rgba(239,68,68,0.12)', color: '#EF4444', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer' }}
              >
                <Power size={15} /> Sign Out
              </button>
            </div>
          </div>
        </MobileBottomSheet>
      </>
    );
  }

  return (
    <div 
      ref={ref}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: '60px',
        right: '20px',
        width: '320px',
        background: 'rgba(25, 25, 30, 0.75)',
        backdropFilter: 'blur(30px)',
        WebkitBackdropFilter: 'blur(30px)',
        borderRadius: '24px',
        padding: '16px',
        boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4), 0 1px 3px rgba(255,255,255,0.1) inset',
        border: '1px solid rgba(255,255,255,0.15)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        zIndex: 9999,
        animation: 'cc-slide-down 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        color: 'white',
        cursor: 'default'
      }}
    >
      <style>{`
        @keyframes cc-slide-down {
          from { opacity: 0; transform: translateY(-10px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .cc-block {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 18px;
          backdrop-filter: blur(20px);
          overflow: hidden;
          transition: background 0.2s;
        }
        .cc-block:hover {
          background: rgba(255, 255, 255, 0.15);
        }
        .cc-slider-wrap {
          display: flex;
          align-items: center;
          background: rgba(255, 255, 255, 0.1);
          border-radius: 14px;
          height: 48px;
          padding: 0 12px;
          gap: 12px;
        }
        .cc-slider {
          -webkit-appearance: none;
          width: 100%;
          height: 6px;
          border-radius: 3px;
          background: rgba(255, 255, 255, 0.2);
          outline: none;
        }
        .cc-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: white;
          cursor: pointer;
          box-shadow: 0 2px 5px rgba(0,0,0,0.3);
        }
        .cc-toggle {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 44px;
          height: 44px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.1);
          transition: all 0.2s;
          cursor: pointer;
        }
        .cc-toggle.active {
          background: var(--blue, #007aff);
        }
        .cc-toggle.active-orange {
          background: var(--orange, #ff9500);
        }
        .cc-toggle.active-indigo {
          background: #5856d6;
        }
        .cc-toggle.active-red {
          background: #ff3b30;
        }
      `}</style>

      {/* Connectivity & Quick Toggles Row */}
      <div style={{ display: 'flex', gap: '12px' }}>
        {/* Connectivity */}
        <div className="cc-block" style={{ flex: 1, padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }} onClick={() => window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'Network status is automatic', type: 'info' } }))}>
            <div className={`cc-toggle ${wifi ? 'active' : ''}`}><Wifi size={18} color="white" /></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 600 }}>Cloud Sync</div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.6)' }}>{wifi ? 'Connected' : 'Offline'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }} onClick={toggleFullscreen}>
            <div className={`cc-toggle ${isFullscreen ? 'active' : ''}`}><Cast size={18} color="white" /></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 600 }}>Present Mode</div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.6)' }}>{isFullscreen ? 'Active' : 'Windowed'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }} onClick={toggleCozyView}>
            <div className={`cc-toggle ${cozyView ? 'active' : ''}`}><AlignJustify size={18} color="white" /></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 600 }}>Cozy Workspace</div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.6)' }}>{cozyView ? 'On' : 'Off'}</div>
            </div>
          </div>
        </div>

        {/* Small Toggles */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '90px' }}>
          <div className={`cc-block ${dnd ? 'active-indigo' : ''}`} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: dnd ? '#5856d6' : '' }} onClick={toggleDnd}>
            <div style={{ textAlign: 'center' }}>
              <BellOff size={22} color="white" style={{ marginBottom: 4 }} />
              <div style={{ fontSize: '11px', fontWeight: 600 }}>DND</div>
            </div>
          </div>
          <div className={`cc-block ${focusMode ? 'active-orange' : ''}`} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: focusMode ? '#ff9500' : '' }} onClick={triggerFocus}>
            <div style={{ textAlign: 'center' }}>
              <Focus size={22} color="white" style={{ marginBottom: 4 }} />
              <div style={{ fontSize: '11px', fontWeight: 600 }}>Focus</div>
            </div>
          </div>
        </div>
      </div>

      {/* Sliders */}
      <div className="cc-block" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="cc-slider-wrap">
          <Monitor size={18} color="rgba(255,255,255,0.8)" />
          <input 
            type="range" 
            className="cc-slider" 
            min="30" max="100" 
            value={brightness} 
            onChange={e => setBrightness(e.target.value)}
          />
        </div>
        <div className="cc-slider-wrap">
          <Volume2 size={18} color="rgba(255,255,255,0.8)" />
          <input 
            type="range" 
            className="cc-slider" 
            min="0" max="100" 
            value={volume} 
            onChange={e => setVolume(e.target.value)}
          />
        </div>
      </div>

      {/* Media Player and Lock */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <div className="cc-block" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--grad-orange)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(0,0,0,0.3)' }}>
              <span style={{ fontSize: '16px' }}>🎵</span>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 700, lineHeight: 1.2 }}>Ambient Lofi</div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.6)' }}>Deep Focus Audio</div>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '20px', marginTop: '4px' }}>
            <SkipBack size={20} color="white" style={{ cursor: 'pointer', opacity: 0.5 }} />
            <div onClick={() => setIsPlaying(!isPlaying)} style={{ cursor: 'pointer' }}>
              {isPlaying ? <Power size={24} color="white" /> : <Play size={24} color="white" fill="white" />}
            </div>
            <SkipForward size={20} color="white" style={{ cursor: 'pointer', opacity: 0.5 }} />
          </div>
        </div>
        
        {/* Lock System / Exit */}
        <div className="cc-block" style={{ width: '90px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }} onClick={handleLogout}>
          <div className="cc-toggle active-red" style={{ background: '#ff3b30' }}>
            <Lock size={20} color="white" />
          </div>
          <div style={{ fontSize: '12px', fontWeight: 600 }}>Lock & Exit</div>
        </div>
      </div>

    </div>
  );
};

export default ControlCenter;
