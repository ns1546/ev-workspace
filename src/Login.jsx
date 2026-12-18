import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, googleProvider } from './firebase';
import {
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  MapPin,
  AlertCircle,
  CheckCircle,
  ArrowLeft,
  Fingerprint,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from './contexts/AuthContext';
import LumaSpin from './components/ui/LumaSpin';
import {
  getNativeBiometricStatus,
  enrollNativeBiometric,
  authenticateNativeBiometric,
  clearNativeBiometric,
} from './utils/nativeAlertBridge';

// ─── Google "G" SVG Icon ──────────────────────────────────────────────────────
const GoogleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 48 48">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.35-8.16 2.35-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

const panelVariants = {
  initial: { opacity: 0, x: 18, scale: 0.98 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: { type: 'spring', stiffness: 420, damping: 32 },
  },
  exit: {
    opacity: 0,
    x: -18,
    scale: 0.98,
    transition: { duration: 0.16, ease: 'easeIn' },
  },
};

const Login = () => {
  const [mode, setMode] = useState('main'); // main | email | forgot
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [successMsg, setSuccessMsg] = useState('');
  const [authSuccess, setAuthSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [locationStatus, setLocationStatus] = useState('idle');
  const [bioStatus, setBioStatus] = useState(() => getNativeBiometricStatus());
  const [linkFingerprint, setLinkFingerprint] = useState(true);
  const [bioLoading, setBioLoading] = useState(false);
  const navigate = useNavigate();
  const { currentUser } = useAuth();

  const triggerError = (msg) => {
    setError(msg);
    setErrorShakeKey((k) => k + 1);
    try {
      navigator.vibrate?.([20, 40, 20]);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    setBioStatus(getNativeBiometricStatus());
    const onBioResult = async (e) => {
      const detail = e?.detail || {};
      if (detail.action === 'login') {
        if (detail.success && detail.email && detail.password) {
          setBioLoading(true);
          setError('');
          try {
            await signInWithEmailWithSync(detail.email, detail.password);
            setAuthSuccess(true);
          } catch (err) {
            triggerError(getFriendlyError(err.code));
          } finally {
            setBioLoading(false);
          }
        } else {
          setBioLoading(false);
          if (detail.error) triggerError(detail.error);
        }
      } else if (detail.action === 'enroll') {
        setBioStatus(getNativeBiometricStatus());
      }
    };
    window.addEventListener('evorise-biometric-result', onBioResult);
    return () => window.removeEventListener('evorise-biometric-result', onBioResult);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (currentUser) {
      setAuthSuccess(true);
      const t = setTimeout(() => navigate('/', { replace: true }), 420);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [currentUser, navigate]);

  useEffect(() => {
    if (navigator.geolocation) {
      setLocationStatus('requesting');
      navigator.geolocation.getCurrentPosition(
        () => setLocationStatus('granted'),
        () => setLocationStatus('denied'),
        { timeout: 8000, maximumAge: 0 }
      );
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthSuccess(true);
    } catch (err) {
      if (err.code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirErr) {
          triggerError(getFriendlyError(redirErr.code));
        }
      } else if (err.code !== 'auth/popup-closed-by-user') {
        triggerError(getFriendlyError(err.code));
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const signInWithEmailWithSync = async (userEmail, userPass) => {
    const cred = await signInWithEmailAndPassword(auth, userEmail.trim(), userPass);
    try {
      window.EvoriseNative?.syncNativeAuth?.(userEmail.trim(), userPass);
    } catch { /* ignore */ }
    return cred;
  };

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      triggerError('Please enter both your email and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const cred = await signInWithEmailWithSync(email, password);
      if (bioStatus.available && linkFingerprint) {
        enrollNativeBiometric(email.trim(), password, cred.user?.displayName || email.split('@')[0]);
      }
      setAuthSuccess(true);
    } catch (err) {
      triggerError(getFriendlyError(err.code));
    } finally {
      setLoading(false);
    }
  };

  const handleFingerprintLogin = () => {
    setError('');
    setBioLoading(true);
    const started = authenticateNativeBiometric('Sign in to Evorise Workspace');
    if (!started) {
      setBioLoading(false);
      triggerError('Fingerprint login is available in the Evorise Android app.');
    }
  };

  const handleRemoveFingerprint = () => {
    clearNativeBiometric();
    setBioStatus(getNativeBiometricStatus());
    setSuccessMsg('Fingerprint link removed from this device.');
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (!email.trim()) {
      triggerError('Please enter your email address first.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSuccessMsg(`Password reset link sent to ${email.trim()}. Check your inbox!`);
    } catch (err) {
      triggerError(getFriendlyError(err.code));
    } finally {
      setLoading(false);
    }
  };

  const getFriendlyError = (code) => {
    const map = {
      'auth/user-not-found': 'No account found with this email.',
      'auth/wrong-password': 'Incorrect password. Please try again.',
      'auth/invalid-credential': 'Invalid email or password.',
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/too-many-requests': 'Too many failed attempts. Try again later.',
      'auth/network-request-failed': 'Network error. Check your internet connection.',
      'auth/popup-blocked': 'Popup was blocked. Please allow popups and try again.',
      'auth/account-exists-with-different-credential': 'Account exists with a different sign-in method.',
    };
    return map[code] || 'Authentication failed. Please try again.';
  };

  const switchMode = (newMode) => {
    setError('');
    setSuccessMsg('');
    setMode(newMode);
  };

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <div
      style={{
        minHeight: '100dvh',
        width: '100vw',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(165deg, #090D16 0%, #0D1422 52%, #080C14 100%)',
        position: 'relative',
        overflowY: 'auto',
        overflowX: 'hidden',
        padding: 'max(20px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))',
        boxSizing: 'border-box',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      {/* Ultra-soft serene aurora atmosphere (zero glare, calm eye-soothing depth) */}
      <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
        <motion.div
          animate={{ x: [-18, 22, -18], y: [-14, 16, -14], opacity: [0.22, 0.34, 0.22] }}
          transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            position: 'absolute',
            width: 540,
            height: 540,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(96, 142, 212, 0.22) 0%, rgba(56, 86, 142, 0.06) 48%, transparent 72%)',
            top: -160,
            left: -130,
            filter: 'blur(56px)',
          }}
        />
        <motion.div
          animate={{ x: [18, -22, 18], y: [14, -18, 14], opacity: [0.16, 0.26, 0.16] }}
          transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            position: 'absolute',
            width: 460,
            height: 460,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(139, 152, 218, 0.18) 0%, transparent 70%)',
            bottom: -140,
            right: -120,
            filter: 'blur(60px)',
          }}
        />
      </div>

      <style>{`
        @keyframes evo-spin { to { transform: rotate(360deg); } }
        .evo-auth-input {
          width: 100%;
          padding: 14px 42px 14px 44px;
          background: rgba(255,255,255,0.06);
          border: 1px solid rgba(255,255,255,0.13);
          border-radius: 14px;
          color: #FFFFFF;
          font-size: 15px;
          outline: none;
          box-sizing: border-box;
          transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
          font-family: inherit;
        }
        .evo-auth-input:focus {
          border-color: rgba(56, 189, 248, 0.75);
          background: rgba(255,255,255,0.1);
          box-shadow: 0 0 0 3.5px rgba(56, 189, 248, 0.16);
        }
        .evo-auth-input::placeholder { color: rgba(255,255,255,0.38); }
        .evo-auth-divider {
          display: flex;
          align-items: center;
          gap: 12px;
          color: rgba(255,255,255,0.28);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.09em;
        }
        .evo-auth-divider::before, .evo-auth-divider::after {
          content: '';
          flex: 1;
          height: 1px;
          background: rgba(255,255,255,0.12);
        }
      `}</style>

      {/* Refined Glass Vault Card with Gentle Damped Nudge on Error */}
      <motion.div
        key={`card-${errorShakeKey}`}
        initial={errorShakeKey === 0 ? { opacity: 0, y: 18, scale: 0.97 } : { x: 0 }}
        animate={
          errorShakeKey > 0
            ? { x: [0, -6, 6, -4, 3, 0], opacity: 1, y: 0, scale: 1 }
            : { opacity: 1, y: 0, scale: 1 }
        }
        transition={
          errorShakeKey > 0
            ? { duration: 0.38, ease: [0.22, 1, 0.36, 1] }
            : { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
        }
        style={{
          width: '100%',
          maxWidth: '416px',
          background: 'rgba(13, 19, 32, 0.68)',
          border: '1px solid rgba(255, 255, 255, 0.09)',
          borderRadius: '28px',
          padding: '34px 26px 26px',
          backdropFilter: 'blur(28px)',
          WebkitBackdropFilter: 'blur(28px)',
          boxShadow: '0 32px 84px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.12)',
          position: 'relative',
          zIndex: 2,
          overflow: 'hidden',
        }}
      >
        {/* Serene LumaSpin Verification Overlay (while authenticating) */}
        <AnimatePresence>
          {(loading || bioLoading || googleLoading) && !authSuccess && (
            <motion.div
              key="auth-verifying"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(9, 13, 22, 0.88)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                zIndex: 18,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 20,
              }}
            >
              <LumaSpin size={68} stroke={2.8} duration={2.35} variant="dark" />
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: '#F8FAFC', letterSpacing: '-0.01em' }}>
                  {bioLoading ? 'Verifying biometrics' : googleLoading ? 'Connecting with Google' : 'Verifying credentials'}
                </div>
                <div style={{ fontSize: 12, color: 'rgba(148, 163, 184, 0.72)', marginTop: 4, fontWeight: 500 }}>
                  Securing your workspace session
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Serene Enterprise Verification Checkmark Overlay (SVG Stroke-Draw) */}
        <AnimatePresence>
          {authSuccess && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(9, 13, 22, 0.94)',
                backdropFilter: 'blur(18px)',
                WebkitBackdropFilter: 'blur(18px)',
                zIndex: 20,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 18,
              }}
            >
              <div style={{ position: 'relative', width: 78, height: 78, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <motion.div
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1.38, opacity: 0 }}
                  transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1] }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    border: '1.25px solid rgba(110, 231, 183, 0.45)',
                  }}
                />
                <svg width="78" height="78" viewBox="0 0 78 78">
                  <motion.circle
                    cx="39"
                    cy="39"
                    r="34"
                    fill="rgba(16, 185, 129, 0.08)"
                    stroke="rgba(110, 231, 183, 0.85)"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
                    style={{ transformOrigin: '39px 39px', transform: 'rotate(-90deg)' }}
                  />
                  <motion.path
                    d="M25.5 40.2L34.4 49L52.8 30.2"
                    fill="none"
                    stroke="#A7F3D0"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ delay: 0.2, duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                  />
                </svg>
              </div>
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.24, duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                style={{ textAlign: 'center' }}
              >
                <div style={{ fontSize: 17.5, fontWeight: 700, color: '#F8FAFC', letterSpacing: '-0.02em' }}>Identity verified</div>
                <div style={{ fontSize: 12.5, color: 'rgba(148, 163, 184, 0.78)', marginTop: 4, fontWeight: 500 }}>Opening your workspace</div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Poised Circular Brand Medallion with Precision SVG Arc */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '26px' }}>
          <div style={{ width: 88, height: 88, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <svg width="88" height="88" viewBox="0 0 88 88" style={{ position: 'absolute', inset: 0 }}>
              <defs>
                <linearGradient id="evo-login-arc" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                  <stop offset="60%" stopColor="rgba(186,208,240,0.45)" />
                  <stop offset="100%" stopColor="rgba(241,245,249,0.85)" />
                </linearGradient>
              </defs>
              <circle cx="44" cy="44" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
              <motion.circle
                cx="44"
                cy="44"
                r="40"
                fill="none"
                stroke="url(#evo-login-arc)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray="68 184"
                animate={{ rotate: 360 }}
                transition={{ duration: 6.5, repeat: Infinity, ease: 'linear' }}
                style={{ transformOrigin: '44px 44px' }}
              />
            </svg>
            <motion.div
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.96 }}
              style={{
                width: 64,
                height: 64,
                borderRadius: '50%',
                background: 'linear-gradient(145deg, rgba(255,255,255,0.09), rgba(255,255,255,0.025))',
                border: '1px solid rgba(255,255,255,0.12)',
                padding: 13,
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 12px 30px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255,255,255,0.14)',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <motion.div
                animate={{ x: ['-150%', '220%'] }}
                transition={{ duration: 4.2, repeat: Infinity, repeatDelay: 2.2, ease: [0.4, 0, 0.2, 1] }}
                style={{
                  position: 'absolute',
                  inset: -8,
                  width: '42%',
                  background: 'linear-gradient(105deg, transparent 20%, rgba(255,255,255,0.16) 50%, transparent 80%)',
                  transform: 'skewX(-18deg)',
                  pointerEvents: 'none',
                }}
              />
              <img src="/ev_logo.png" alt="Evorise Logo" style={{ width: '100%', height: '100%', objectFit: 'contain', position: 'relative', zIndex: 1 }} />
            </motion.div>
          </div>

          <h1 style={{ margin: 0, fontSize: '21.5px', fontWeight: 700, color: '#F8FAFC', letterSpacing: '-0.025em' }}>
            Evorise <span style={{ color: 'rgba(186, 208, 240, 0.78)', fontWeight: 500 }}>Workspace</span>
          </h1>
          <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: 'rgba(203, 213, 225, 0.56)', fontWeight: 500 }}>
            {mode === 'main'
              ? 'Secure team authentication'
              : mode === 'email'
              ? 'Sign in with your workspace account'
              : 'Recover your account password'}
          </p>
        </div>

        {/* Animated Error / Success Alerts */}
        <AnimatePresence mode="popLayout">
          {error && (
            <motion.div
              key="auth-error"
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                background: 'rgba(239,68,68,0.14)',
                border: '1px solid rgba(248,113,113,0.32)',
                borderRadius: '13px',
                padding: '11px 13px',
                marginBottom: '16px',
              }}
            >
              <AlertCircle size={16} color="#F87171" style={{ flexShrink: 0 }} />
              <span style={{ color: '#FCA5A5', fontSize: '12.5px', fontWeight: 600 }}>{error}</span>
            </motion.div>
          )}
          {successMsg && (
            <motion.div
              key="auth-success"
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                background: 'rgba(16,185,129,0.14)',
                border: '1px solid rgba(52,211,153,0.32)',
                borderRadius: '13px',
                padding: '11px 13px',
                marginBottom: '16px',
              }}
            >
              <CheckCircle size={16} color="#34D399" style={{ flexShrink: 0 }} />
              <span style={{ color: '#6EE7B7', fontSize: '12.5px', fontWeight: 600 }}>{successMsg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Animated Mode Switcher Panels */}
        <AnimatePresence mode="wait">
          {mode === 'main' && (
            <motion.div
              key="mode-main"
              variants={panelVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              {/* Biometric Vault Card with Animated Scan Beam */}
              {bioStatus.available && bioStatus.enrolled && (
                <div
                  style={{
                    background: 'rgba(0, 102, 204, 0.16)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    borderRadius: '18px',
                    padding: '13px',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                >
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={handleFingerprintLogin}
                    disabled={bioLoading}
                    style={{
                      width: '100%',
                      padding: '14px',
                      border: 'none',
                      borderRadius: '13px',
                      background: 'linear-gradient(135deg, #0066CC 0%, #0EA5E9 100%)',
                      color: '#FFFFFF',
                      fontSize: '14.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '10px',
                      boxShadow: '0 8px 24px rgba(0, 102, 204, 0.42)',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      {bioLoading && (
                        <motion.span
                          animate={{ scale: [0.85, 1.85], opacity: [0.55, 0] }}
                          transition={{ duration: 1.5, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
                          style={{
                            position: 'absolute',
                            inset: -4,
                            borderRadius: '50%',
                            border: '1.25px solid rgba(255, 255, 255, 0.75)',
                            pointerEvents: 'none',
                          }}
                        />
                      )}
                      <Fingerprint size={21} strokeWidth={1.9} />
                    </span>
                    <span>{bioLoading ? 'Scanning Biometrics...' : 'Unlock with Fingerprint'}</span>
                  </motion.button>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '9px', padding: '0 4px' }}>
                    <span style={{ fontSize: '11.5px', color: 'rgba(226,232,240,0.75)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Linked: {bioStatus.email}
                    </span>
                    <button
                      type="button"
                      onClick={handleRemoveFingerprint}
                      style={{ background: 'none', border: 'none', color: '#FCA5A5', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}
                    >
                      <Trash2 size={12} /> Unlink
                    </button>
                  </div>
                </div>
              )}

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                style={{
                  width: '100%',
                  padding: '14px',
                  border: '1px solid rgba(255,255,255,0.16)',
                  borderRadius: '14px',
                  background: 'rgba(255,255,255,0.08)',
                  color: '#FFFFFF',
                  fontSize: '14.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '11px',
                }}
              >
                {googleLoading ? (
                  <LumaSpin size={20} stroke={2} duration={2.1} variant="accent" />
                ) : (
                  <GoogleIcon />
                )}
                {googleLoading ? 'Connecting to Google...' : 'Continue with Google'}
              </motion.button>

              <div className="evo-auth-divider">OR</div>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => switchMode('email')}
                style={{
                  width: '100%',
                  padding: '14px',
                  border: 'none',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #0066CC 0%, #004FA3 100%)',
                  color: '#FFFFFF',
                  fontSize: '14.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 8px 22px rgba(0, 102, 204, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Mail size={17} />
                Sign in with Email &amp; Password
              </motion.button>

              {/* Location Verification Pill */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px', marginTop: '6px', padding: '9px 12px', borderRadius: '11px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <MapPin size={13} color={locationStatus === 'granted' ? '#34D399' : locationStatus === 'denied' ? '#F87171' : '#38BDF8'} />
                <span style={{ fontSize: '11.5px', fontWeight: 600, color: locationStatus === 'granted' ? '#34D399' : locationStatus === 'denied' ? '#FCA5A5' : 'rgba(226,232,240,0.6)' }}>
                  {locationStatus === 'idle' && 'Preparing security check...'}
                  {locationStatus === 'requesting' && 'Verifying device location...'}
                  {locationStatus === 'granted' && 'Device location verified ✓'}
                  {locationStatus === 'denied' && 'Location disabled — enable for full security'}
                </span>
              </div>
            </motion.div>
          )}

          {mode === 'email' && (
            <motion.form
              key="mode-email"
              variants={panelVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              onSubmit={handleEmailLogin}
              style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}
            >
              <div style={{ position: 'relative' }}>
                <Mail size={17} color="rgba(255,255,255,0.45)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  className="evo-auth-input"
                  type="email"
                  placeholder="Work email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
                {isEmailValid && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    style={{ position: 'absolute', right: 13, top: '50%', transform: 'translateY(-50%)', color: '#34D399', display: 'flex' }}
                  >
                    <CheckCircle size={16} />
                  </motion.span>
                )}
              </div>

              <div style={{ position: 'relative' }}>
                <Lock size={17} color="rgba(255,255,255,0.45)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  className="evo-auth-input"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  style={{ position: 'absolute', right: '13px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)', display: 'flex', padding: 0 }}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: -2 }}>
                {bioStatus.available ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: 'rgba(226,232,240,0.82)', cursor: 'pointer', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={linkFingerprint}
                      onChange={(e) => setLinkFingerprint(e.target.checked)}
                      style={{ width: 15, height: 15, accentColor: '#0EA5E9' }}
                    />
                    <Fingerprint size={14} color="#38BDF8" />
                    <span>Link Fingerprint</span>
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  style={{ background: 'none', border: 'none', color: '#38BDF8', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  Forgot Password?
                </button>
              </div>

              <motion.button
                type="submit"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  border: 'none',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #0066CC 0%, #0EA5E9 100%)',
                  color: '#FFFFFF',
                  fontSize: '15px',
                  fontWeight: 800,
                  cursor: loading ? 'wait' : 'pointer',
                  boxShadow: '0 10px 26px rgba(0, 102, 204, 0.42)',
                  opacity: loading ? 0.78 : 1,
                }}
              >
                {loading ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                    <LumaSpin size={18} stroke={2} duration={2.1} variant="accent" />
                    Authenticating...
                  </span>
                ) : (
                  'Sign In'
                )}
              </motion.button>

              <button
                type="button"
                onClick={() => switchMode('main')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'none', border: 'none', color: 'rgba(226,232,240,0.52)', cursor: 'pointer', fontSize: '13px', fontWeight: 600, marginTop: 2 }}
              >
                <ArrowLeft size={14} /> Back to sign-in options
              </button>
            </motion.form>
          )}

          {mode === 'forgot' && (
            <motion.form
              key="mode-forgot"
              variants={panelVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              onSubmit={handleForgotPassword}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <p style={{ margin: 0, color: 'rgba(226,232,240,0.65)', fontSize: '13.5px', lineHeight: 1.55, textAlign: 'center' }}>
                Enter your workspace email and we will send a secure password reset link.
              </p>

              <div style={{ position: 'relative' }}>
                <Mail size={17} color="rgba(255,255,255,0.45)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  className="evo-auth-input"
                  type="email"
                  placeholder="Your work email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px',
                  border: 'none',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #0066CC 0%, #0EA5E9 100%)',
                  color: '#FFFFFF',
                  fontSize: '14.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 8px 24px rgba(0, 102, 204, 0.36)',
                }}
              >
                {loading ? 'Sending Reset Link...' : 'Send Reset Link'}
              </motion.button>

              <button
                type="button"
                onClick={() => switchMode('email')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'none', border: 'none', color: 'rgba(226,232,240,0.52)', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
              >
                <ArrowLeft size={14} /> Back to sign in
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Encrypted Footer Badge */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 22, color: 'rgba(226,232,240,0.34)', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em' }}>
          <ShieldCheck size={13} color="#38BDF8" />
          <span>EVORISE OS · ENCRYPTED SESSION</span>
        </div>
      </motion.div>
    </div>
  );
};

export default Login;
