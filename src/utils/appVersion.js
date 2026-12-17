export const APP_VERSION = '2.2.0';
export const APP_BUILD = 220;

/**
 * Compare two semantic version strings (e.g. "2.2.0" vs "2.1.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a, b) {
  if (!a || !b) return 0;
  const pa = String(a).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function detectClientPlatform() {
  if (typeof window === 'undefined') return 'web';
  if (window.EvoriseNative) return 'android';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (window.Capacitor?.getPlatform?.() === 'ios')) {
    return 'ios';
  }
  if (/Android/i.test(ua) || (window.Capacitor?.getPlatform?.() === 'android')) {
    return 'android';
  }
  return 'web';
}
