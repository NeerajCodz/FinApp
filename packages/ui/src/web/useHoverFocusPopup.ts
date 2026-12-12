'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export const DEFAULT_HOVER_CLOSE_DELAY_MS = 120;

export type ClosePopupOptions = {
  restoreFocus?: boolean;
};

export type HoverFocusPopupControllerConfig = {
  isControlled: boolean;
  getOpen: () => boolean;
  setOpenState: (next: boolean) => void;
  onOpenChange?: (open: boolean) => void;
  closeDelayMs?: number;
  disabled?: boolean;
  getTriggerElement: () => HTMLElement | null;
  getPopupElement: () => HTMLElement | null;
  getActiveElement?: () => Element | null;
};

export type HoverFocusPopupController = {
  setOpen: (next: boolean) => void;
  openNow: () => void;
  close: (options?: ClosePopupOptions) => void;
  toggle: () => void;
  handlePointerEnter: () => void;
  handlePointerLeave: () => void;
  handleFocus: () => void;
  handleBlur: (containsRelatedTarget: boolean) => void;
  handleDocumentKeyDown: (event: Pick<KeyboardEvent, 'key' | 'stopPropagation'>) => void;
  dispose: () => void;
};

export function createHoverFocusPopupController(
  config: HoverFocusPopupControllerConfig,
): HoverFocusPopupController {
  const closeDelayMs = config.closeDelayMs ?? DEFAULT_HOVER_CLOSE_DELAY_MS;
  let pointerInside = false;
  let focusInside = false;
  let suppressNextFocusOpen = false;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  const clearCloseTimer = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  };

  const commitOpen = (next: boolean) => {
    const effectiveNext = config.disabled ? false : next;
    const current = config.getOpen();
    if (!config.isControlled) {
      config.setOpenState(effectiveNext);
    }
    if (effectiveNext !== current) {
      config.onOpenChange?.(effectiveNext);
    }
  };

  const openNow = () => {
    if (config.disabled) return;
    clearCloseTimer();
    commitOpen(true);
  };

  const close = (options?: ClosePopupOptions) => {
    clearCloseTimer();
    const shouldRestoreFocus = Boolean(options?.restoreFocus);
    commitOpen(false);
    if (shouldRestoreFocus) {
      const trigger = config.getTriggerElement();
      if (trigger) {
        suppressNextFocusOpen = true;
        trigger.focus();
      }
    }
  };

  const scheduleCloseIfOutside = () => {
    clearCloseTimer();
    if (pointerInside || focusInside) return;
    if (closeDelayMs <= 0) {
      commitOpen(false);
      return;
    }
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!pointerInside && !focusInside) {
        commitOpen(false);
      }
    }, closeDelayMs);
  };

  const toggle = () => {
    if (config.disabled) return;
    clearCloseTimer();
    commitOpen(!config.getOpen());
  };

  const handlePointerEnter = () => {
    pointerInside = true;
    openNow();
  };

  const handlePointerLeave = () => {
    pointerInside = false;
    scheduleCloseIfOutside();
  };

  const handleFocus = () => {
    focusInside = true;
    clearCloseTimer();
    if (suppressNextFocusOpen) {
      suppressNextFocusOpen = false;
      return;
    }
    openNow();
  };

  const handleBlur = (containsRelatedTarget: boolean) => {
    if (!containsRelatedTarget) {
      focusInside = false;
      suppressNextFocusOpen = false;
      scheduleCloseIfOutside();
    }
  };

  const handleDocumentKeyDown = (event: Pick<KeyboardEvent, 'key' | 'stopPropagation'>) => {
    if (event.key !== 'Escape' || !config.getOpen()) return;
    event.stopPropagation();
    const activeElement =
      config.getActiveElement?.() ??
      (typeof document !== 'undefined' ? document.activeElement : null);
    const popup = config.getPopupElement();
    const focusInsidePopup = Boolean(popup && activeElement && popup.contains(activeElement));
    close({ restoreFocus: focusInsidePopup });
  };

  const dispose = () => {
    clearCloseTimer();
  };

  return {
    setOpen: (next: boolean) => {
      clearCloseTimer();
      commitOpen(next);
    },
    openNow,
    close,
    toggle,
    handlePointerEnter,
    handlePointerLeave,
    handleFocus,
    handleBlur,
    handleDocumentKeyDown,
    dispose,
  };
}

export type UseHoverFocusPopupOptions = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  closeDelayMs?: number;
  disabled?: boolean;
};

export type UseHoverFocusPopupResult = {
  open: boolean;
  setOpen: (next: boolean) => void;
  openNow: () => void;
  close: (options?: ClosePopupOptions) => void;
  toggle: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  popupRef: React.RefObject<HTMLElement | null>;
  containerProps: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onFocus: () => void;
    onBlur: (event: React.FocusEvent<HTMLElement>) => void;
  };
};

export function useHoverFocusPopup({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  closeDelayMs = DEFAULT_HOVER_CLOSE_DELAY_MS,
  disabled = false,
}: UseHoverFocusPopupOptions = {}): UseHoverFocusPopupResult {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = disabled ? false : isControlled ? controlledOpen : uncontrolledOpen;

  const triggerRef = useRef<HTMLElement | null>(null);
  const popupRef = useRef<HTMLElement | null>(null);

  const latestRef = useRef({
    isControlled,
    open,
    onOpenChange,
    closeDelayMs,
    disabled,
  });

  useEffect(() => {
    latestRef.current = {
      isControlled,
      open,
      onOpenChange,
      closeDelayMs,
      disabled,
    };
  });

  const controllerRef = useRef<HoverFocusPopupController | null>(null);
  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = createHoverFocusPopupController({
        get isControlled() {
          return latestRef.current.isControlled;
        },
        getOpen: () => latestRef.current.open,
        setOpenState: setUncontrolledOpen,
        onOpenChange: (next) => latestRef.current.onOpenChange?.(next),
        closeDelayMs,
        get disabled() {
          return latestRef.current.disabled;
        },
        getTriggerElement: () => triggerRef.current,
        getPopupElement: () => popupRef.current,
      });
    }
    return controllerRef.current;
  }, [closeDelayMs]);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      getController().handleDocumentKeyDown(event);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, getController]);

  const setOpen = useCallback((next: boolean) => getController().setOpen(next), [getController]);
  const openNow = useCallback(() => getController().openNow(), [getController]);
  const close = useCallback(
    (options?: ClosePopupOptions) => getController().close(options),
    [getController],
  );
  const toggle = useCallback(() => getController().toggle(), [getController]);
  const onPointerEnter = useCallback(() => getController().handlePointerEnter(), [getController]);
  const onPointerLeave = useCallback(() => getController().handlePointerLeave(), [getController]);
  const onFocus = useCallback(() => getController().handleFocus(), [getController]);
  const onBlur = useCallback(
    (event: React.FocusEvent<HTMLElement>) => {
      const containsRelated = event.currentTarget.contains(event.relatedTarget as Node | null);
      getController().handleBlur(containsRelated);
    },
    [getController],
  );

  return {
    open,
    setOpen,
    openNow,
    close,
    toggle,
    triggerRef,
    popupRef,
    containerProps: {
      onPointerEnter,
      onPointerLeave,
      onFocus,
      onBlur,
    },
  };
}

export function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>): React.RefCallback<T> {
  return (value) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') {
        ref(value);
      } else {
        (ref as React.MutableRefObject<T | null>).current = value;
      }
    }
  };
}
