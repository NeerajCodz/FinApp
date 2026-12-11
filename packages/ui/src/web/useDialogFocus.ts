'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const activeDialogStack: symbol[] = [];

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true',
  );
}

export type UseDialogFocusOptions = {
  open: boolean;
  containerRef: React.RefObject<HTMLElement | null>;
  onClose?: () => void;
  initialFocus?: 'container' | 'first-focusable';
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  lockBodyScroll?: boolean;
};

export function useDialogFocus({
  open,
  containerRef,
  onClose,
  initialFocus = 'container',
  initialFocusRef,
  returnFocusRef,
  lockBodyScroll = false,
}: UseDialogFocusOptions): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const container = containerRef.current;
    const dialogId = Symbol('dialog');
    activeDialogStack.push(dialogId);

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = lockBodyScroll ? document.body.style.overflow : null;
    if (lockBodyScroll) {
      document.body.style.overflow = 'hidden';
    }

    const explicitTarget = initialFocusRef?.current;
    if (explicitTarget && container?.contains(explicitTarget)) {
      explicitTarget.focus();
    } else if (initialFocus === 'first-focusable' && container) {
      const focusable = getFocusableElements(container);
      (focusable[0] ?? container).focus();
    } else {
      container?.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      // Only the topmost open dialog handles Escape and Tab trapping.
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogId) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab' || !container) return;
      const focusable = getFocusableElements(container);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (active === container || (active instanceof Node && !container.contains(active))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const stackIndex = activeDialogStack.lastIndexOf(dialogId);
      if (stackIndex >= 0) {
        activeDialogStack.splice(stackIndex, 1);
      }
      if (lockBodyScroll && previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
      }
      const restoreTarget = returnFocusRef?.current ?? previousFocus;
      restoreTarget?.focus();
    };
  }, [containerRef, initialFocus, initialFocusRef, lockBodyScroll, open, returnFocusRef]);
}
