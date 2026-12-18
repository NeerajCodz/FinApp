/**
 * Shared zero-dependency ES5-compatible tooltip script for all FinApp widget documents
 * (MCP runtime, UI showcase iframes, and static gallery previews).
 *
 * Implements WCAG 2.2 SC 1.4.13 (Content on Hover or Focus):
 * - Sets `role="tooltip"` on `#fa-tip`.
 * - Keeps `#fa-tip` visible while the pointer crosses the gap and rests inside `#fa-tip`
 *   using a 120ms close delay.
 * - Cleans up on `pointerleave`.
 * - Dismisses on document-level `Escape` (stopping propagation only when visible) and
 *   suppresses immediate re-open on the same `[data-tip]` target until the pointer moves
 *   to a different target or leaves.
 */
export const WIDGET_TOOLTIP_CLOSE_DELAY_MS = 120;

export const widgetTooltipScript = String.raw`(function () {
  'use strict';
  var CLOSE_DELAY_MS = 120;
  var tip = null;
  var closeTimer = null;
  var activeTarget = null;
  var dismissedTarget = null;
  var pointerOverTip = false;

  function clearCloseTimer() {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function isTipVisible() {
    return Boolean(tip && tip.style.display !== 'none');
  }

  function hideTip() {
    clearCloseTimer();
    activeTarget = null;
    pointerOverTip = false;
    if (tip) tip.style.display = 'none';
  }

  function scheduleHide() {
    clearCloseTimer();
    if (pointerOverTip) return;
    closeTimer = setTimeout(function () {
      closeTimer = null;
      if (!pointerOverTip) hideTip();
    }, CLOSE_DELAY_MS);
  }

  function ensureTip() {
    if (tip) return tip;
    tip = document.createElement('div');
    tip.id = 'fa-tip';
    tip.setAttribute('role', 'tooltip');
    tip.style.display = 'none';
    tip.addEventListener('pointerenter', function () {
      pointerOverTip = true;
      clearCloseTimer();
    });
    tip.addEventListener('pointerleave', function () {
      pointerOverTip = false;
      scheduleHide();
    });
    document.body.appendChild(tip);
    return tip;
  }

  function showTip(target, x, y) {
    var text = target.getAttribute('data-tip');
    if (!text) return hideTip();
    clearCloseTimer();
    var el = ensureTip();
    var sameTarget = activeTarget === target && isTipVisible();
    activeTarget = target;
    el.textContent = text;
    el.style.display = 'block';
    if (!sameTarget) {
      var w = el.offsetWidth;
      var h = el.offsetHeight;
      var left = Math.min(window.innerWidth - w - 6, Math.max(6, x + 12));
      var top = y - h - 10 < 4 ? y + 16 : y - h - 10;
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    }
  }

  document.addEventListener('pointermove', function (event) {
    if (tip && (event.target === tip || (tip.contains && tip.contains(event.target)))) {
      pointerOverTip = true;
      clearCloseTimer();
      return;
    }
    var target = event.target && event.target.closest ? event.target.closest('[data-tip]') : null;
    if (target) {
      if (dismissedTarget === target) return;
      if (dismissedTarget !== null && dismissedTarget !== target) dismissedTarget = null;
      showTip(target, event.clientX, event.clientY);
    } else {
      dismissedTarget = null;
      if (activeTarget !== null) scheduleHide();
    }
  });

  document.addEventListener('pointerleave', function () {
    dismissedTarget = null;
    hideTip();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !isTipVisible()) return;
    event.stopPropagation();
    dismissedTarget = activeTarget;
    hideTip();
  });

  window.__faHideTip = hideTip;
})();`;
