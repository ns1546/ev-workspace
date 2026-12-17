/**
 * Global Native Mobile Touch Gesture Controller
 * Enables smooth swipe-down-to-dismiss on all bottom sheets & modals
 * (.mob-sheet, .mobile-bottom-sheet, .nova-window) across Evorise Workspace.
 */
export function initMobileTouchGestures() {
  if (typeof window === 'undefined' || window.__evoTouchGesturesBound) return () => {};
  window.__evoTouchGesturesBound = true;

  let activeSheet = null;
  let activeOverlay = null;
  let startY = 0;
  let startX = 0;
  let startTime = 0;
  let currentDy = 0;
  let dragging = false;
  let eligible = false;

  const SHEET_SELECTOR = '.mob-sheet, .mobile-bottom-sheet, .nova-window';
  const HEADER_SELECTOR = '.mob-sheet__nav, .mob-sheet__handle, .nova-header, .mobile-bottom-sheet__header';

  const findScrollableParent = (el, sheet) => {
    let cur = el;
    while (cur && cur !== sheet && cur !== document.body) {
      const style = window.getComputedStyle(cur);
      const overflowY = style.overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const findOverlayForSheet = (sheet) => {
    const prev = sheet.previousElementSibling;
    if (prev && (prev.classList.contains('mob-overlay') || prev.classList.contains('mobile-bottom-sheet-overlay'))) {
      return prev;
    }
    return document.querySelector('.mob-overlay, .mobile-bottom-sheet-overlay');
  };

  const triggerSheetClose = (sheet, overlay) => {
    const cancelBtn = sheet.querySelector('.mob-sheet__cancel, [data-sheet-close="true"], button[aria-label="Close"]');
    if (cancelBtn) {
      cancelBtn.click();
      return;
    }
    if (overlay) {
      overlay.click();
      return;
    }
    window.dispatchEvent(new CustomEvent('close-modals'));
  };

  const onTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    // Do not hijack range/input controls or horizontal scrollers
    if (target.closest('input[type="range"], select, textarea')) return;

    const sheet = target.closest(SHEET_SELECTOR);
    if (!sheet) return;

    const inHeader = Boolean(target.closest(HEADER_SELECTOR));
    const scrollParent = findScrollableParent(target, sheet);
    const atTop = !scrollParent || scrollParent.scrollTop <= 1;

    if (!inHeader && !atTop) return;

    activeSheet = sheet;
    activeOverlay = findOverlayForSheet(sheet);
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startTime = Date.now();
    currentDy = 0;
    dragging = false;
    eligible = true;
  };

  const onTouchMove = (e) => {
    if (!eligible || !activeSheet || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = Math.abs(e.touches[0].clientX - startX);

    if (!dragging) {
      if (dx > 14 && dx > Math.abs(dy)) {
        eligible = false;
        activeSheet = null;
        return;
      }
      if (dy > 10) {
        dragging = true;
        activeSheet.style.transition = 'none';
        if (activeOverlay) activeOverlay.style.transition = 'none';
      } else if (dy < -6) {
        eligible = false;
        activeSheet = null;
        return;
      }
    }

    if (dragging) {
      currentDy = Math.max(0, dy);
      activeSheet.style.transform = `translate3d(0, ${currentDy}px, 0)`;
      if (activeOverlay) {
        const progress = Math.min(1, currentDy / 280);
        activeOverlay.style.opacity = String(Math.max(0.15, 1 - progress * 0.75));
      }
      if (currentDy > 14 && e.cancelable) {
        e.preventDefault();
      }
    }
  };

  const onTouchEnd = () => {
    if (!activeSheet) return;
    const sheet = activeSheet;
    const overlay = activeOverlay;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentDy / elapsed;
    const shouldClose = dragging && (currentDy > 90 || (currentDy > 36 && velocity > 0.45));

    activeSheet = null;
    activeOverlay = null;
    eligible = false;

    if (shouldClose) {
      sheet.style.transition = 'transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = 'translate3d(0, 100%, 0)';
      if (overlay) {
        overlay.style.transition = 'opacity 0.18s ease';
        overlay.style.opacity = '0';
      }
      setTimeout(() => {
        sheet.style.transform = '';
        sheet.style.transition = '';
        if (overlay) {
          overlay.style.opacity = '';
          overlay.style.transition = '';
        }
        triggerSheetClose(sheet, overlay);
      }, 170);
    } else if (dragging) {
      sheet.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = 'translate3d(0, 0, 0)';
      if (overlay) {
        overlay.style.transition = 'opacity 0.22s ease';
        overlay.style.opacity = '';
      }
      setTimeout(() => {
        sheet.style.transform = '';
        sheet.style.transition = '';
        if (overlay) overlay.style.transition = '';
      }, 220);
    }
    dragging = false;
    currentDy = 0;
  };

  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  document.addEventListener('touchcancel', onTouchEnd, { passive: true });

  return () => {
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchmove', onTouchMove);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('touchcancel', onTouchEnd);
    window.__evoTouchGesturesBound = false;
  };
}
