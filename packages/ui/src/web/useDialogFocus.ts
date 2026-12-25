'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import {
  getVisibleFocusableElements,
  isTopmostActiveOverlay,
  popActiveOverlay,
  pushActiveOverlay,
} from './focus-hooks';

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return getVisibleFocusableElements(container);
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

// Resolve the ref when closing: a rerender may replace its element while the dialog is open.
function restoreDialogFocus(
  returnFocusRef: UseDialogFocusOptions['returnFocusRef'],
  previousFocus: HTMLElement | null,
): void {
  const current = returnFocusRef?.current;
  const target = current?.isConnected ? current : previousFocus;
  if (target?.isConnected) target.focus();
}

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
    pushActiveOverlay(dialogId, container);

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
      // Only the topmost open dialog/overlay handles Escape and Tab trapping.
      if (!isTopmostActiveOverlay(dialogId)) return;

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
      popActiveOverlay(dialogId);
      if (lockBodyScroll && previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
      }
      restoreDialogFocus(returnFocusRef, previousFocus);
    };
  }, [containerRef, initialFocus, initialFocusRef, lockBodyScroll, open, returnFocusRef]);
}
