const THEME_KEY = 'evorise_theme_mode'; // 'light' | 'dark' | 'system'

export function getSavedThemeMode() {
  try {
    return localStorage.getItem(THEME_KEY) || 'light';
  } catch {
    return 'light';
  }
}

export function resolveEffectiveTheme(mode = getSavedThemeMode()) {
  if (mode === 'dark') return 'dark';
  if (mode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeMode(mode = getSavedThemeMode()) {
  const safeMode = mode === 'dark' || mode === 'system' ? mode : 'light';
  try {
    localStorage.setItem(THEME_KEY, safeMode);
  } catch {
    // ignore storage errors
  }
  const effective = resolveEffectiveTheme(safeMode);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', effective);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', effective === 'dark' ? '#0B1120' : '#F4F7FB');
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('evorise-theme-change', { detail: { mode: safeMode, effective } }));
  }
  return effective;
}

export function initThemeMode() {
  applyThemeMode(getSavedThemeMode());
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (getSavedThemeMode() === 'system') applyThemeMode('system');
    };
    mq.addEventListener?.('change', onChange);
  }
}

/**
 * Emit a global smart toast (with optional Undo action button!) from anywhere in the app.
 */
export function showSmartToast(message, options = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('evorise-toast', {
      detail: {
        message: String(message || ''),
        type: options.type || 'info', // 'info' | 'success' | 'warning' | 'error'
        undoLabel: options.undoLabel || (options.onUndo ? 'Undo' : ''),
        onUndo: options.onUndo || null,
        duration: options.duration || (options.onUndo ? 5000 : 2800),
      },
    })
  );
}
