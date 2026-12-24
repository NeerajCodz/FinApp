'use client';

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

export const MENU_ITEM_SELECTOR = [
  '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])',
  '[role="menuitemradio"]:not([disabled]):not([aria-disabled="true"])',
  '[role="menuitemcheckbox"]:not([disabled]):not([aria-disabled="true"])',
].join(', ');

type InertHTMLElement = HTMLElement & { inert?: boolean };

type IsolationRecord = {
  refCount: number;
  prevInert: boolean;
  hadInertAttr: boolean;
  prevAriaHidden: string | null;
};

type OverlayStackEntry = {
  id: symbol;
  panel: HTMLElement | null;
};

const activeOverlayStack: OverlayStackEntry[] = [];
const isolationRecords = new Map<HTMLElement, IsolationRecord>();
let savedBodyOverflow: string | null = null;

export function pushActiveOverlay(id: symbol, panel: HTMLElement | null): void {
  activeOverlayStack.push({ id, panel });
}

export function popActiveOverlay(id: symbol): void {
  const stackIndex = activeOverlayStack.findIndex((entry) => entry.id === id);
  if (stackIndex >= 0) activeOverlayStack.splice(stackIndex, 1);
}

export function isTopmostActiveOverlay(id: symbol): boolean {
  return activeOverlayStack[activeOverlayStack.length - 1]?.id === id;
}

function isNodeInert(element: HTMLElement): boolean {
  return element.hasAttribute('inert') || (element as InertHTMLElement).inert === true;
}

export function isElementVisible(element: HTMLElement, boundary?: HTMLElement | null): boolean {
  if ((element as HTMLButtonElement).disabled) return false;
  let current: HTMLElement | null = element;
  while (current) {
    if (
      current.hasAttribute('hidden') ||
      current.getAttribute('aria-hidden') === 'true' ||
      isNodeInert(current)
    ) {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false;
      }
    }
    if (current === boundary) break;
    current = current.parentElement;
  }
  return true;
}

export function getVisibleFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) =>
    isElementVisible(element, container),
  );
}

function isolateElement(element: HTMLElement): void {
  const existing = isolationRecords.get(element);
  if (existing) {
    existing.refCount += 1;
    return;
  }
  const inertEl = element as InertHTMLElement;
  isolationRecords.set(element, {
    refCount: 1,
    prevInert: Boolean(inertEl.inert),
    hadInertAttr: element.hasAttribute('inert'),
    prevAriaHidden: element.getAttribute('aria-hidden'),
  });
  inertEl.inert = true;
  element.setAttribute('inert', '');
  element.setAttribute('aria-hidden', 'true');
}

function restoreElement(element: HTMLElement): void {
  const existing = isolationRecords.get(element);
  if (!existing) return;
  existing.refCount -= 1;
  if (existing.refCount > 0) return;
  isolationRecords.delete(element);

  const inertEl = element as InertHTMLElement;
  inertEl.inert = existing.prevInert;
  if (existing.hadInertAttr) {
    element.setAttribute('inert', '');
  } else {
    element.removeAttribute('inert');
  }
  if (existing.prevAriaHidden === null) {
    element.removeAttribute('aria-hidden');
  } else {
    element.setAttribute('aria-hidden', existing.prevAriaHidden);
  }
}

function isolateBackgroundSiblings(overlayElement: HTMLElement): HTMLElement[] {
  const root = overlayElement.closest('.finapp-ui-root') ?? document.body;
  const isolated: HTMLElement[] = [];
  let current: HTMLElement | null = overlayElement;

  while (current && current !== root && current.parentElement) {
    const parent: HTMLElement = current.parentElement;
    for (const child of Array.from(parent.children)) {
      if (child !== current && child instanceof HTMLElement) {
        isolateElement(child);
        isolated.push(child);
      }
    }
    current = parent;
  }
  return isolated;
}

export type ModalFocusTrapOptions = {
  overlayElement: HTMLElement;
  panelElement: HTMLElement;
  onClose: () => void;
  initialFocusElement?: HTMLElement | null;
};

export function attachModalFocusTrap({
  overlayElement,
  panelElement,
  onClose,
  initialFocusElement,
}: ModalFocusTrapOptions): () => void {
  if (typeof document === 'undefined') return () => {};

  const entryId = Symbol('finapp-overlay');
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (activeOverlayStack.length === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  pushActiveOverlay(entryId, panelElement);

  const isolatedSiblings = isolateBackgroundSiblings(overlayElement);

  const focusableOnOpen = getVisibleFocusableElements(panelElement);
  if (
    initialFocusElement &&
    panelElement.contains(initialFocusElement) &&
    isElementVisible(initialFocusElement, panelElement)
  ) {
    initialFocusElement.focus();
  } else if (focusableOnOpen.length > 0) {
    focusableOnOpen[0]?.focus();
  } else {
    panelElement.focus();
  }

  const isTopmost = () => isTopmostActiveOverlay(entryId);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isTopmost()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = getVisibleFocusableElements(panelElement);
    if (focusable.length === 0) {
      event.preventDefault();
      panelElement.focus();
      return;
    }

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;

    if (!active || !panelElement.contains(active) || active === panelElement) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }

    if (event.shiftKey && active === first) {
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

    popActiveOverlay(entryId);

    for (const sibling of isolatedSiblings) {
      restoreElement(sibling);
    }

    if (activeOverlayStack.length === 0 && savedBodyOverflow !== null) {
      document.body.style.overflow = savedBodyOverflow;
      savedBodyOverflow = null;
    }

    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus();
      if (
        typeof requestAnimationFrame === 'function' &&
        (previousFocus as HTMLButtonElement).disabled
      ) {
        requestAnimationFrame(() => {
          if (
            activeOverlayStack.length === 0 &&
            previousFocus.isConnected &&
            !(previousFocus as HTMLButtonElement).disabled &&
            (document.activeElement === document.body || document.activeElement === null)
          ) {
            previousFocus.focus();
          }
        });
      }
    }
  };
}

export function useModalFocusTrap({
  visible,
  overlayRef,
  panelRef,
  onClose,
  initialFocusRef,
}: {
  visible: boolean;
  overlayRef: React.RefObject<HTMLElement | null>;
  panelRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const overlayElement = overlayRef.current;
    const panelElement = panelRef.current;
    if (!overlayElement || !panelElement) return;

    return attachModalFocusTrap({
      overlayElement,
      panelElement,
      onClose: () => onCloseRef.current(),
      initialFocusElement: initialFocusRef?.current ?? null,
    });
  }, [visible, overlayRef, panelRef, initialFocusRef]);
}

export type PopoverDismissOptions = {
  popoverElement: HTMLElement;
  onClose?: () => void;
  triggerElement?: HTMLElement | null;
  role?: React.AriaRole;
  autoFocus?: boolean;
  ignoreTriggerOutsideClick?: boolean;
};

export function attachPopoverDismiss({
  popoverElement,
  onClose,
  triggerElement,
  role,
  autoFocus = false,
  ignoreTriggerOutsideClick = true,
}: PopoverDismissOptions): () => void {
  if (typeof document === 'undefined') return () => {};

  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (autoFocus) {
    const focusable = getVisibleFocusableElements(popoverElement);
    if (focusable.length > 0) {
      focusable[0]?.focus();
    } else {
      popoverElement.focus();
    }
  }

  if (!onClose) return () => {};

  const restoreTriggerFocus = () => {
    const target = triggerElement ?? previousFocus;
    if (target && target.isConnected) {
      target.focus();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!target) return;
    if (popoverElement.contains(target)) return;
    if (ignoreTriggerOutsideClick && triggerElement?.contains(target)) return;
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      restoreTriggerFocus();
      return;
    }

    if (event.key !== 'Tab') return;

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (active && !popoverElement.contains(active) && active !== triggerElement) {
      return;
    }

    if (role === 'menu') {
      onClose();
      return;
    }

    const focusable = getVisibleFocusableElements(popoverElement);
    if (focusable.length === 0) {
      onClose();
      return;
    }

    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (!event.shiftKey && active === last) {
      onClose();
    } else if (event.shiftKey && (active === first || active === popoverElement)) {
      onClose();
    }
  };

  const onFocusOut = (event: FocusEvent) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget) return;
    if (popoverElement.contains(nextTarget)) return;
    if (ignoreTriggerOutsideClick && triggerElement?.contains(nextTarget)) return;
    onClose();
  };

  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onKeyDown);
  popoverElement.addEventListener('focusout', onFocusOut);

  return () => {
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('keydown', onKeyDown);
    popoverElement.removeEventListener('focusout', onFocusOut);
  };
}

export function usePopoverDismiss({
  open,
  popoverRef,
  onClose,
  triggerRef,
  role,
  autoFocus = false,
  ignoreTriggerOutsideClick = true,
}: {
  open: boolean;
  popoverRef: React.RefObject<HTMLElement | null>;
  onClose?: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  role?: React.AriaRole;
  autoFocus?: boolean;
  ignoreTriggerOutsideClick?: boolean;
}): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const hasOnClose = Boolean(onClose);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const popoverElement = popoverRef.current;
    if (!popoverElement) return;

    return attachPopoverDismiss({
      popoverElement,
      onClose: hasOnClose ? () => onCloseRef.current?.() : undefined,
      triggerElement: triggerRef?.current ?? null,
      role,
      autoFocus,
      ignoreTriggerOutsideClick,
    });
  }, [open, popoverRef, triggerRef, role, autoFocus, ignoreTriggerOutsideClick, hasOnClose]);
}

export function getVisibleMenuItems(
  menuElement: HTMLElement,
  itemSelector: string = MENU_ITEM_SELECTOR,
): HTMLElement[] {
  return Array.from(menuElement.querySelectorAll<HTMLElement>(itemSelector)).filter((item) =>
    isElementVisible(item, menuElement),
  );
}

export function focusInitialMenuItem(
  menuElement: HTMLElement,
  {
    itemSelector = MENU_ITEM_SELECTOR,
    initialFocusSelector,
  }: { itemSelector?: string; initialFocusSelector?: string } = {},
): HTMLElement | null {
  if (initialFocusSelector) {
    const preferred = menuElement.querySelector<HTMLElement>(initialFocusSelector);
    if (preferred && isElementVisible(preferred, menuElement)) {
      preferred.focus();
      return preferred;
    }
  }
  const items = getVisibleMenuItems(menuElement, itemSelector);
  const first = items[0] ?? null;
  if (first) {
    first.focus();
    return first;
  }
  return null;
}

export function handleRovingMenuKeyDown(
  event: Pick<KeyboardEvent, 'key' | 'preventDefault' | 'target'>,
  menuElement: HTMLElement | null,
  itemSelector: string = MENU_ITEM_SELECTOR,
): boolean {
  if (!menuElement) return false;
  if (
    event.key !== 'ArrowDown' &&
    event.key !== 'ArrowUp' &&
    event.key !== 'Home' &&
    event.key !== 'End'
  ) {
    return false;
  }

  const items = getVisibleMenuItems(menuElement, itemSelector);
  if (items.length === 0) return false;

  event.preventDefault();

  if (event.key === 'Home') {
    items[0]?.focus();
    return true;
  }
  if (event.key === 'End') {
    items[items.length - 1]?.focus();
    return true;
  }

  const active =
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : event.target instanceof HTMLElement
        ? event.target
        : null;
  const currentIndex = active ? items.indexOf(active) : -1;

  if (event.key === 'ArrowDown') {
    const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    items[nextIndex]?.focus();
    return true;
  }

  const prevIndex =
    currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
  items[prevIndex]?.focus();
  return true;
}

export function useRovingMenu({
  open,
  menuRef,
  itemSelector = MENU_ITEM_SELECTOR,
  initialFocusSelector,
}: {
  open: boolean;
  menuRef: React.RefObject<HTMLElement | null>;
  itemSelector?: string;
  initialFocusSelector?: string;
}): { onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void } {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const menuElement = menuRef.current;
    if (!menuElement) return;
    focusInitialMenuItem(menuElement, { itemSelector, initialFocusSelector });
  }, [open, menuRef, itemSelector, initialFocusSelector]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      handleRovingMenuKeyDown(event, menuRef.current, itemSelector);
    },
    [menuRef, itemSelector],
  );

  return { onKeyDown };
}

export function attachResponsiveDrawerInert(drawerElement: HTMLElement): () => void {
  isolateElement(drawerElement);
  return () => {
    restoreElement(drawerElement);
  };
}

export type UseResponsiveDrawerOptions = {
  open: boolean;
  onClose: () => void;
  drawerRef: React.RefObject<HTMLElement | null>;
  mediaQuery: string;
  overlayRef?: React.RefObject<HTMLElement | null>;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
};

export type UseResponsiveDrawerResult = {
  isMobile: boolean;
  isDrawerOpen: boolean;
  isDrawerCollapsed: boolean;
};

export function useResponsiveDrawer({
  open,
  onClose,
  drawerRef,
  mediaQuery,
  overlayRef,
  initialFocusRef,
}: UseResponsiveDrawerOptions): UseResponsiveDrawerResult {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(mediaQuery);
    const sync = () => setIsMobile(media.matches);
    sync();

    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', sync);
      return () => media.removeEventListener('change', sync);
    }
    media.addListener(sync);
    return () => media.removeListener(sync);
  }, [mediaQuery]);

  const isDrawerCollapsed = isMobile && !open;
  const isDrawerOpen = isMobile && open;

  useEffect(() => {
    if (!isDrawerCollapsed || typeof document === 'undefined') return;
    const drawerElement = drawerRef.current;
    if (!drawerElement) return;
    return attachResponsiveDrawerInert(drawerElement);
  }, [isDrawerCollapsed, drawerRef]);

  useModalFocusTrap({
    visible: isDrawerOpen,
    overlayRef: overlayRef ?? drawerRef,
    panelRef: drawerRef,
    onClose,
    initialFocusRef,
  });

  return { isMobile, isDrawerOpen, isDrawerCollapsed };
}
