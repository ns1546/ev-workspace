import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { APP_VERSION, compareVersions, detectClientPlatform } from '../utils/appVersion';
import { DownloadCloud, CheckCircle2, Sparkles, X, RefreshCw, AlertTriangle } from 'lucide-react';

const DISMISS_KEY = 'evorise_dismissed_update_version';

export default function AppUpdatePrompt({ userData, activeMenu = 'dashboard' }) {
  const [release, setRelease] = useState(null);
  const [open, setOpen] = useState(false);
  const [manualCheck, setManualCheck] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | downloading | installing | permission_required | error
  const [statusMessage, setStatusMessage] = useState('');

  const platform = detectClientPlatform();

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'system', 'appRelease'),
      (snap) => {
        if (!snap.exists()) {
          setRelease(null);
          return;
        }
        const data = snap.data();
        setRelease(data);
        const hasNewer = compareVersions(data.latestVersion, APP_VERSION) > 0;
        const mustUpdate =
          Boolean(data.forceUpdate) ||
          (data.minRequiredVersion && compareVersions(data.minRequiredVersion, APP_VERSION) > 0);
        const dismissed = localStorage.getItem(DISMISS_KEY);
        if (hasNewer && (mustUpdate || dismissed !== data.latestVersion)) {
          setManualCheck(false);
          setOpen(true);
        }
      },
      (err) => {
        console.warn('[AppUpdate] release listener skipped:', err?.message);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const onOpenManual = () => {
      setManualCheck(true);
      setStatus('idle');
      setStatusMessage('');
      setOpen(true);
    };
    const onNativeStatus = (e) => {
      const detail = e?.detail || {};
      if (detail.status) setStatus(detail.status);
      if (detail.message) setStatusMessage(detail.message);
    };
    window.addEventListener('evorise-open-update-modal', onOpenManual);
    window.addEventListener('evorise-update-status', onNativeStatus);
    return () => {
      window.removeEventListener('evorise-open-update-modal', onOpenManual);
      window.removeEventListener('evorise-update-status', onNativeStatus);
    };
  }, []);

  if (!userData) return null;

  const hasUpdate = release?.latestVersion && compareVersions(release.latestVersion, APP_VERSION) > 0;
  const isForced =
    Boolean(release?.forceUpdate) ||
    (release?.minRequiredVersion && compareVersions(release.minRequiredVersion, APP_VERSION) > 0);

  // Persistent sleek Homepage Update Pill when user has an older version (even if modal was dismissed)
  if (!open) {
    if (!hasUpdate || activeMenu !== 'dashboard') return null;
    return (
      <div
        style={{
          position: 'fixed',
          left: '14px',
          right: '14px',
          bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
          zIndex: 9990,
          maxWidth: '460px',
          margin: '0 auto',
          background: 'linear-gradient(135deg, #1A73E8, #0B57D0)',
          color: '#FFFFFF',
          borderRadius: '16px',
          padding: '11px 14px',
          boxShadow: '0 8px 24px rgba(26,115,232,0.34)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(255,255,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <DownloadCloud size={18} color="#FFFFFF" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '13.5px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Update Available · v{release.latestVersion}
            </div>
            <div style={{ fontSize: '11.5px', opacity: 0.88, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Tap Upgrade to install latest features
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setManualCheck(false);
            setStatus('idle');
            setStatusMessage('');
            setOpen(true);
          }}
          style={{
            border: 'none',
            borderRadius: '10px',
            background: '#FFFFFF',
            color: '#0B57D0',
            fontSize: '12px',
            fontWeight: 800,
            padding: '8px 12px',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Upgrade
        </button>
      </div>
    );
  }

  const downloadUrl =
    platform === 'ios'
      ? release?.iosIpaUrl || release?.fallbackUrl || ''
      : release?.androidApkUrl || release?.fallbackUrl || '';

  const handleDismiss = () => {
    if (isForced) return;
    if (release?.latestVersion) {
      localStorage.setItem(DISMISS_KEY, release.latestVersion);
    }
    setOpen(false);
  };

  const handleUpdateNow = () => {
    if (!downloadUrl) {
      setStatus('error');
      setStatusMessage('Update link is not configured yet. Ask your Admin to set the download URL in System Settings.');
      return;
    }

    if (platform === 'android' && window.EvoriseNative?.downloadAndInstallApk) {
      setStatus('downloading');
      setStatusMessage('Downloading update package...');
      window.EvoriseNative.downloadAndInstallApk(downloadUrl);
      return;
    }

    if (window.EvoriseNative?.openExternalUrl) {
      window.EvoriseNative.openExternalUrl(downloadUrl);
      return;
    }

    window.open(downloadUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isForced) handleDismiss();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(15, 23, 42, 0.56)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '400px',
          background: '#FFFFFF',
          borderRadius: '24px',
          padding: '22px',
          boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
          position: 'relative',
          color: '#0F172A',
        }}
      >
        {!isForced && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close update dialog"
            style={{
              position: 'absolute',
              top: '14px',
              right: '14px',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              border: 'none',
              background: '#F1F5F9',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '16px',
              background: hasUpdate
                ? 'linear-gradient(135deg, #007AFF, #5856D6)'
                : 'linear-gradient(135deg, #34C759, #10B981)',
              color: '#FFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {hasUpdate ? <DownloadCloud size={24} /> : <CheckCircle2 size={24} />}
          </div>
          <div>
            <div style={{ fontSize: '18px', fontWeight: 800 }}>
              {hasUpdate ? 'Update Available' : 'You’re Up to Date'}
            </div>
            <div style={{ fontSize: '12.5px', color: '#64748B', fontWeight: 600 }}>
              Current: v{APP_VERSION}
              {hasUpdate ? ` → New: v${release.latestVersion}` : ''}
            </div>
          </div>
        </div>

        {hasUpdate ? (
          <>
            <div
              style={{
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '14px',
                padding: '12px 14px',
                marginBottom: '16px',
                fontSize: '13.5px',
                lineHeight: 1.5,
                color: '#334155',
                maxHeight: '160px',
                overflowY: 'auto',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#007AFF', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Sparkles size={12} /> What’s New
              </div>
              {release?.releaseNotes || 'Performance improvements, bug fixes, and new workspace capabilities.'}
            </div>

            {statusMessage && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  background: status === 'error' ? '#FEF2F2' : status === 'permission_required' ? '#FFFBEB' : '#EFF6FF',
                  color: status === 'error' ? '#DC2626' : status === 'permission_required' ? '#B45309' : '#1D4ED8',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  wordBreak: 'break-word',
                  overflowWrap: 'anywhere',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <span style={{ flexShrink: 0, marginTop: '2px' }}>
                    {status === 'downloading' ? <RefreshCw size={14} className="spin" /> : <AlertTriangle size={14} />}
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>{statusMessage}</span>
                </div>
                {status === 'error' && downloadUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.EvoriseNative?.openExternalUrl) {
                        window.EvoriseNative.openExternalUrl(downloadUrl);
                      } else {
                        window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    style={{
                      alignSelf: 'flex-start',
                      background: '#DC2626',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px 10px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Download in Browser
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleUpdateNow}
              disabled={status === 'downloading'}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '14px',
                border: 'none',
                background: status === 'downloading' ? '#94A3B8' : 'linear-gradient(135deg, #007AFF, #0055D4)',
                color: '#FFFFFF',
                fontSize: '15px',
                fontWeight: 700,
                cursor: status === 'downloading' ? 'not-allowed' : 'pointer',
                boxShadow: '0 6px 18px rgba(0, 122, 255, 0.28)',
              }}
            >
              {status === 'downloading'
                ? 'Downloading Update...'
                : platform === 'ios'
                ? 'Open iOS Update / Install'
                : 'Upgrade Now'}
            </button>

            {!isForced && (
              <button
                type="button"
                onClick={handleDismiss}
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'transparent',
                  color: '#64748B',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Later
              </button>
            )}
          </>
        ) : (
          <div style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>
            {manualCheck
              ? `Evorise Workspace v${APP_VERSION} is the latest version published for your team.`
              : 'Your app is running the latest version.'}
          </div>
        )}
      </div>
    </div>
  );
}
