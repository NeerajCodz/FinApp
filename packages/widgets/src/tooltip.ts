/**
 * Shared zero-dependency ES5-compatible tooltip script for all FinApp widget documents
 * (MCP runtime, UI showcase iframes, and static gallery previews).
 *
 * Implements WCAG 2.2 SC 1.4.13 (Content on Hover or Focus):
 * - Sets `role="tooltip"` on `#fa-tip`.
 * - Keeps `#fa-tip` visible while the pointer crosses the gap and rests inside `#fa-tip`
 *   using a 120ms close delay.
 * - Anchors keyboard tooltips to the focused `[data-tip]` target, within the viewport.
 * - Dismisses on document-level `Escape` (stopping propagation only when visible) and
 *   suppresses immediate re-open until the pointer or focus leaves the dismissed target.
 */
export const WIDGET_TOOLTIP_CLOSE_DELAY_MS = 120;

export const widgetTooltipScript = String.raw`(function () {
  'use strict';
  var CLOSE_DELAY_MS = 120;
  var tip = null;
  var closeTimer = null;
  var activeTarget = null;
  var anchored = false;
  var focusTarget = null;
  var focusDismissed = false;
  var hoverTarget = null;
  var dismissedHover = null;
  var hoverX = 0, hoverY = 0;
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
      hoverTarget = null;
      pointerOverTip = true;
      clearCloseTimer();
    });
    tip.addEventListener('pointerleave', function () {
      pointerOverTip = false;
      syncTip(true);
    });
    document.body.appendChild(tip);
    return tip;
  }

  function targetOf(node) {
    return node && node.closest ? node.closest('[data-tip]') : null;
  }

  function clamp(value, size, viewport) {
    return Math.max(6, Math.min(value, viewport - size - 6));
  }

  function showTip(target, byFocus) {
    clearCloseTimer();
    if (activeTarget === target && anchored === byFocus) return;
    var text = target.getAttribute('data-tip');
    if (!text) return hideTip();
    var el = ensureTip();
    activeTarget = target;
    anchored = byFocus;
    el.textContent = text;
    el.style.left = '0';
    el.style.display = 'block';
    var w = el.offsetWidth;
    var h = el.offsetHeight;
    var rect = byFocus ? target.getBoundingClientRect() : null;
    var left = rect ? (rect.left + rect.right - w) / 2 : hoverX + 12;
    var above = (rect ? rect.top : hoverY) - h - 10;
    var below = rect ? rect.bottom + 10 : hoverY + 16;
    el.style.left = clamp(left, w, window.innerWidth) + 'px';
    el.style.top = clamp(above < 6 ? below : above, h, window.innerHeight) + 'px';
  }

  function syncTip(delay) {
    if (focusTarget && !focusDismissed) showTip(focusTarget, true);
    else if (hoverTarget && hoverTarget !== dismissedHover) showTip(hoverTarget, false);
    else if (activeTarget && !pointerOverTip) {
      if (delay) scheduleHide();
      else hideTip();
    }
  }

  document.addEventListener('pointermove', function (event) {
    if (tip && tip.contains(event.target)) {
      hoverTarget = null;
      pointerOverTip = true;
      clearCloseTimer();
      return;
    }
    pointerOverTip = false;
    hoverTarget = targetOf(event.target);
    if (hoverTarget !== dismissedHover) dismissedHover = null;
    hoverX = event.clientX;
    hoverY = event.clientY;
    syncTip(true);
  });

  document.addEventListener('pointerleave', function () {
    hoverTarget = null;
    dismissedHover = null;
    pointerOverTip = false;
    syncTip(false);
  });

  document.addEventListener('focusin', function (event) {
    var target = targetOf(event.target);
    if (!target || target === focusTarget) return;
    focusTarget = target;
    focusDismissed = false;
    syncTip(false);
  });

  document.addEventListener('focusout', function (event) {
    if (!focusTarget || targetOf(event.target) !== focusTarget ||
        targetOf(event.relatedTarget) === focusTarget) return;
    focusTarget = null;
    focusDismissed = false;
    syncTip(false);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !isTipVisible()) return;
    event.stopPropagation();
    if (focusTarget === activeTarget) focusDismissed = true;
    dismissedHover = activeTarget;
    hideTip();
  });

  window.__faHideTip = function () {
    focusTarget = null;
    focusDismissed = false;
    hoverTarget = null;
    dismissedHover = null;
    hideTip();
  };
})();`;
