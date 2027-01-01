'use strict';

/**
 * Appearance preview peek for modal settings overlays.
 *
 * UMD: browser -> window.CVAppearancePeek, Node -> module.exports (unit tests).
 * A pointer drag keeps the overlay backdrop clear from pointerdown until
 * pointerup or pointercancel, even past the keyboard/click idle window. Clicks
 * and keyboard changes keep it clear for a short idle window only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CCAppearancePeek = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const PEEK_IDLE_MS = 1200;
  const PEEK_RELEASE_MS = 120;
  const OVERLAY_CLASS = 'is-peeking';

  function create(options) {
    const opts = options || {};
    const selector = opts.overlaySelector || '.modal-overlay';
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const schedule = opts.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const unschedule = opts.clearTimeout || ((id) => clearTimeout(id));

    let idleTimer = null;
    let activeOverlay = null;
    let detachHold = null;
    let holding = false;

    function clearTimer() {
      if (idleTimer !== null) {
        unschedule(idleTimer);
        idleTimer = null;
      }
    }

    function detach() {
      if (detachHold) {
        detachHold();
        detachHold = null;
      }
    }

    function removeFrom(overlay) {
      if (!overlay) return;
      overlay.classList.remove(OVERLAY_CLASS);
      if (activeOverlay === overlay) activeOverlay = null;
    }

    function finish(overlay, delay) {
      clearTimer();
      detach();
      holding = false;
      if (delay <= 0) {
        removeFrom(overlay);
        return;
      }
      idleTimer = schedule(() => {
        idleTimer = null;
        removeFrom(overlay);
      }, delay);
    }

    function start(target, startOptions) {
      const overlay = target && typeof target.closest === 'function' ? target.closest(selector) : null;
      if (!overlay || holding) return;

      clearTimer();
      detach();
      if (activeOverlay && activeOverlay !== overlay) removeFrom(activeOverlay);
      activeOverlay = overlay;
      overlay.classList.add(OVERLAY_CLASS);

      const holdPointer = !!(startOptions && startOptions.holdPointer);
      if (holdPointer && win) {
        holding = true;
        const release = () => finish(overlay, PEEK_RELEASE_MS);
        const cancel = () => finish(overlay, 0);
        win.addEventListener('pointerup', release);
        win.addEventListener('pointercancel', cancel);
        win.addEventListener('blur', cancel);
        detachHold = () => {
          win.removeEventListener('pointerup', release);
          win.removeEventListener('pointercancel', cancel);
          win.removeEventListener('blur', cancel);
        };
        return;
      }

      idleTimer = schedule(() => {
        idleTimer = null;
        removeFrom(overlay);
      }, PEEK_IDLE_MS);
    }

    function stop(target) {
      clearTimer();
      detach();
      holding = false;
      if (target && typeof target.closest === 'function') {
        removeFrom(target.closest(selector));
        return;
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        doc.querySelectorAll(`${selector}.${OVERLAY_CLASS}`).forEach((overlay) => {
          overlay.classList.remove(OVERLAY_CLASS);
        });
      } else {
        removeFrom(activeOverlay);
      }
      activeOverlay = null;
    }

    return {
      start,
      stop,
      dispose: stop,
    };
  }

  return { PEEK_IDLE_MS, PEEK_RELEASE_MS, create };
});
