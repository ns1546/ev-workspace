// Native Kotlin Android Notification & Shield Bridge
// Safely no-ops on regular desktop/mobile browsers when window.EvoriseNative is absent.

export const isNativeKotlinApp = () =>
  typeof window !== 'undefined' && typeof window.EvoriseNative !== 'undefined';

export const syncNativeSession = (user, userData) => {
  if (!isNativeKotlinApp() || !user?.uid) return;
  try {
    window.EvoriseNative.syncSession(
      user.uid,
      userData?.name || user.displayName || user.email || 'Evorise User',
      user.email || '',
      userData?.role || 'Employee'
    );
  } catch (e) {
    console.warn('syncNativeSession failed', e);
  }
};

export const clearNativeSession = () => {
  if (!isNativeKotlinApp()) return;
  try {
    window.EvoriseNative.clearSession();
  } catch (e) {
    console.warn('clearNativeSession failed', e);
  }
};

export const dispatchNativeAlert = ({
  id,
  title,
  body,
  type = 'info',
  module = 'notifications',
  actionUrl = null,
  speakAloud = false,
  fullScreen = false,
  persistentEscalation = false,
  countdownEndMillis = 0,
  senderName = '',
  callLink = ''
}) => {
  if (typeof window !== 'undefined' && module !== 'nova') {
    const t = String(type || 'info').toLowerCase();
    const mod = String(module || '').toLowerCase();
    const expr =
      mod === 'alarms'
        ? 'alarm'
        : t === 'critical' || t === 'call'
          ? 'urgent'
          : t === 'error'
            ? 'error'
            : t === 'warning' || t === 'reminder'
              ? 'warning'
              : t === 'success'
                ? 'excited'
                : 'waving';
    window.dispatchEvent(
      new CustomEvent('nova-peek', {
        detail: {
          expression: expr,
          badge: expr === 'alarm' ? 'Work Alarm!' : expr === 'urgent' ? 'Urgent Alert!' : 'Alert Active',
          message: `${title || 'Alert'}${body ? ': ' + body : ''}`,
          duration: 10500,
        },
      })
    );
  }
  if (!isNativeKotlinApp()) return false;
  try {
    window.EvoriseNative.dispatchAlert(
      JSON.stringify({
        id: id || `alert_${Date.now()}`,
        title: title || 'Evorise Alert',
        body: body || '',
        type,
        module,
        actionUrl: actionUrl || '',
        speakAloud: Boolean(speakAloud),
        fullScreen: Boolean(fullScreen),
        persistentEscalation: Boolean(persistentEscalation),
        countdownEndMillis: Number(countdownEndMillis || 0),
        senderName: senderName || '',
        callLink: callLink || ''
      })
    );
    return true;
  } catch (e) {
    console.warn('dispatchNativeAlert failed', e);
    return false;
  }
};

export const scheduleExactNativeAlert = ({
  id,
  title,
  body,
  triggerAtMillis,
  type = 'reminder',
  module = 'evoboard',
  linkedTaskId = '',
  speakAloud = true,
  fullScreen = false,
  persistentEscalation = false
}) => {
  if (!isNativeKotlinApp()) return false;
  try {
    window.EvoriseNative.scheduleExactAlert(
      JSON.stringify({
        id: id || `sched_${Date.now()}`,
        title: title || 'Evorise Reminder',
        body: body || '',
        triggerAtMillis: Number(triggerAtMillis),
        type,
        module,
        linkedTaskId: linkedTaskId || '',
        speakAloud: Boolean(speakAloud),
        fullScreen: Boolean(fullScreen),
        persistentEscalation: Boolean(persistentEscalation)
      })
    );
    return true;
  } catch (e) {
    console.warn('scheduleExactNativeAlert failed', e);
    return false;
  }
};

export const stopNativeAlarmAudio = () => {
  if (!isNativeKotlinApp()) return false;
  try {
    if (typeof window.EvoriseNative.stopAlarmAudio === 'function') {
      window.EvoriseNative.stopAlarmAudio();
    }
    return true;
  } catch (e) {
    return false;
  }
};

export const markNativeAlertAcknowledged = (id) => {
  if (!isNativeKotlinApp() || !id) return;
  try {
    window.EvoriseNative.acknowledgeAlert(String(id));
  } catch (e) {
    console.warn('acknowledgeAlert failed', e);
  }
};

export const openNativePowerLab = () => {
  if (!isNativeKotlinApp()) return false;
  try {
    window.EvoriseNative.openPowerLab();
    return true;
  } catch (e) {
    console.warn('openPowerLab failed', e);
    return false;
  }
};

export const getNativeShieldHealth = () => {
  if (!isNativeKotlinApp()) return null;
  try {
    return JSON.parse(window.EvoriseNative.getShieldHealthJson());
  } catch (e) {
    console.warn('getShieldHealth failed', e);
    return null;
  }
};

export const triggerNativePowerTest = (testKind) => {
  if (!isNativeKotlinApp()) return false;
  try {
    window.EvoriseNative.triggerPowerTest(String(testKind));
    return true;
  } catch (e) {
    console.warn('triggerPowerTest failed', e);
    return false;
  }
};

export const cancelExactNativeAlert = (id) => {
  if (!isNativeKotlinApp() || !id) return false;
  try {
    if (typeof window.EvoriseNative.cancelScheduledAlert === 'function') {
      window.EvoriseNative.cancelScheduledAlert(String(id));
    } else {
      window.EvoriseNative.acknowledgeAlert(String(id));
    }
    return true;
  } catch (e) {
    console.warn('cancelExactNativeAlert failed', e);
    return false;
  }
};

export const getNativeBiometricStatus = () => {
  if (!isNativeKotlinApp() || typeof window.EvoriseNative.getBiometricStatus !== 'function') {
    return { available: false, enrolled: false, email: '', displayName: '' };
  }
  try {
    return JSON.parse(window.EvoriseNative.getBiometricStatus());
  } catch (e) {
    console.warn('getNativeBiometricStatus failed', e);
    return { available: false, enrolled: false, email: '', displayName: '' };
  }
};

export const enrollNativeBiometric = (email, password, displayName = '') => {
  if (!isNativeKotlinApp() || typeof window.EvoriseNative.enrollBiometric !== 'function') {
    return false;
  }
  try {
    window.EvoriseNative.enrollBiometric(String(email || ''), String(password || ''), String(displayName || ''));
    return true;
  } catch (e) {
    console.warn('enrollNativeBiometric failed', e);
    return false;
  }
};

export const authenticateNativeBiometric = (reasonTitle = 'Sign in to Evorise') => {
  if (!isNativeKotlinApp() || typeof window.EvoriseNative.authenticateBiometric !== 'function') {
    return false;
  }
  try {
    window.EvoriseNative.authenticateBiometric(String(reasonTitle));
    return true;
  } catch (e) {
    console.warn('authenticateNativeBiometric failed', e);
    return false;
  }
};

export const clearNativeBiometric = () => {
  if (!isNativeKotlinApp() || typeof window.EvoriseNative.clearBiometric !== 'function') {
    return false;
  }
  try {
    window.EvoriseNative.clearBiometric();
    return true;
  } catch (e) {
    console.warn('clearNativeBiometric failed', e);
    return false;
  }
};
