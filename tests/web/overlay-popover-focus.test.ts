import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../packages/ui/src/web/button';
import { ContextMenu } from '../../packages/ui/src/web/ContextMenu';
import { FilterOptionPopover } from '../../packages/ui/src/web/FilterOptionPopover';
import {
  attachModalFocusTrap,
  attachPopoverDismiss,
  attachResponsiveDrawerInert,
  focusInitialMenuItem,
  getVisibleFocusableElements,
  handleRovingMenuKeyDown,
  useResponsiveDrawer,
} from '../../packages/ui/src/web/focus-hooks';
import { AlertDialog, Dialog, Drawer, Popover, Sheet } from '../../packages/ui/src/web/overlay';
import { QuickFiltersPopover } from '../../packages/ui/src/web/QuickFiltersPopover';

type Listener = (event: any) => void;

class MockElement {
  tagName: string;
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  children: MockElement[] = [];
  parentElement: MockElement | null = null;
  disabled = false;
  inert = false;
  isConnected = true;
  private listeners = new Map<string, Set<Listener>>();
  private doc: MockDocument;

  constructor(doc: MockDocument, tagName: string, attrs: Record<string, string> = {}) {
    this.doc = doc;
    this.tagName = tagName.toUpperCase();
    for (const [key, value] of Object.entries(attrs)) {
      this.setAttribute(key, value);
    }
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === 'disabled') this.disabled = true;
    if (name === 'inert') this.inert = true;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === 'disabled') this.disabled = false;
    if (name === 'inert') this.inert = false;
  }

  getAttribute(name: string): string | null {
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    for (const child of this.children) {
      if (child.contains(target)) return true;
    }
    return false;
  }

  closest(selector: string): MockElement | null {
    if (this.matches(selector)) return this;
    let current = this.parentElement;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parentElement;
    }
    return null;
  }

  matches(selector: string): boolean {
    return selector
      .split(',')
      .map((part) => part.trim())
      .some((part) => this.matchesSingle(part));
  }

  private matchesSingle(selector: string): boolean {
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      const classes = (this.getAttribute('class') ?? '').split(/\s+/);
      return classes.includes(cls);
    }

    let rest = selector;
    const tagMatch = rest.match(/^[a-zA-Z]+/);
    if (tagMatch) {
      if (this.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }

    const negations = [...rest.matchAll(/:not\(([^)]+)\)/g)];
    for (const match of negations) {
      if (this.matchesSingle(match[1]!)) return false;
      rest = rest.replace(match[0], '');
    }

    const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    for (const match of attrMatches) {
      const attrName = match[1]!;
      const expected = match[2];
      if (expected === undefined) {
        if (!this.hasAttribute(attrName) && !(attrName === 'disabled' && this.disabled)) {
          return false;
        }
      } else if (this.getAttribute(attrName) !== expected) {
        return false;
      }
    }
    return true;
  }

  querySelectorAll<T = MockElement>(selector: string): T[] {
    const results: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results as T[];
  }

  querySelector<T = MockElement>(selector: string): T | null {
    return this.querySelectorAll<T>(selector)[0] ?? null;
  }

  focus(): void {
    this.doc.activeElement = this;
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(type: string, event: Record<string, unknown>): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

class MockDocument {
  body: MockElement;
  activeElement: MockElement | null = null;
  private listeners = new Map<string, Set<Listener>>();

  constructor() {
    this.body = new MockElement(this, 'body');
    this.body.style.overflow = '';
  }

  createElement(tagName: string, attrs: Record<string, string> = {}): MockElement {
    return new MockElement(this, tagName, attrs);
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(type: string, event: Record<string, unknown>): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

function installMockDom() {
  const doc = new MockDocument();
  vi.stubGlobal('HTMLElement', MockElement);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {
    getComputedStyle: (el: MockElement) => ({
      display: el.style.display ?? 'block',
      visibility: el.style.visibility ?? 'visible',
    }),
  });
  return doc;
}

function createKeyboardEvent(key: string, options: { shiftKey?: boolean; target?: unknown } = {}) {
  let defaultPrevented = false;
  return {
    key,
    shiftKey: Boolean(options.shiftKey),
    target: (options.target ?? null) as EventTarget | null,
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault() {
      defaultPrevented = true;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('modal focus trap and overlay isolation', () => {
  it('isolates background siblings inside .finapp-ui-root, traps Tab/Shift+Tab across visible descendants, and restores focus', () => {
    const doc = installMockDom();
    const uiRoot = doc.body.appendChild(doc.createElement('div', { class: 'finapp-ui-root' }));
    const header = uiRoot.appendChild(doc.createElement('header'));
    const main = uiRoot.appendChild(doc.createElement('main'));
    const trigger = main.appendChild(doc.createElement('button'));
    trigger.focus();

    const overlay = main.appendChild(doc.createElement('div', { class: 'finapp-overlay' }));
    const panel = overlay.appendChild(
      doc.createElement('div', { class: 'finapp-overlay__panel', tabindex: '-1' }),
    );
    const hiddenBtn = panel.appendChild(doc.createElement('button', { hidden: '' }));
    const invisibleBtn = panel.appendChild(doc.createElement('button'));
    invisibleBtn.style.display = 'none';
    const firstBtn = panel.appendChild(doc.createElement('button'));
    const lastBtn = panel.appendChild(doc.createElement('button'));

    const onClose = vi.fn();
    const cleanup = attachModalFocusTrap({
      overlayElement: overlay as unknown as HTMLElement,
      panelElement: panel as unknown as HTMLElement,
      onClose,
    });

    // Focuses first visible interactive control, skipping hidden and display:none elements.
    expect(doc.activeElement).toBe(firstBtn);
    expect(getVisibleFocusableElements(panel as unknown as HTMLElement)).toEqual([
      firstBtn,
      lastBtn,
    ]);
    expect(hiddenBtn).not.toBe(doc.activeElement);

    // Isolates siblings inside .finapp-ui-root (both header and trigger sibling inside main).
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');
    expect(trigger.inert).toBe(true);
    expect(trigger.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.inert).toBe(false);
    expect(doc.body.style.overflow).toBe('hidden');

    // Shift+Tab on first focusable wraps to last.
    const shiftTab = createKeyboardEvent('Tab', { shiftKey: true });
    doc.dispatchEvent('keydown', shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(lastBtn);

    // Tab on last focusable wraps to first.
    const forwardTab = createKeyboardEvent('Tab');
    doc.dispatchEvent('keydown', forwardTab);
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(firstBtn);

    // Stray focus outside panel is pulled back into the active panel on Tab.
    doc.activeElement = header;
    const strayTab = createKeyboardEvent('Tab');
    doc.dispatchEvent('keydown', strayTab);
    expect(strayTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(firstBtn);

    // Escape invokes onClose.
    const escapeEvent = createKeyboardEvent('Escape');
    doc.dispatchEvent('keydown', escapeEvent);
    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Cleanup removes inert/aria-hidden and restores focus to trigger.
    cleanup();
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();
    expect(trigger.inert).toBe(false);
    expect(trigger.getAttribute('aria-hidden')).toBeNull();
    expect(doc.body.style.overflow).toBe('');
    expect(doc.activeElement).toBe(trigger);
  });

  it('tracks an active overlay stack so nested modals only handle topmost Escape/Tab and cleanly restore background isolation', () => {
    const doc = installMockDom();
    const uiRoot = doc.body.appendChild(doc.createElement('div', { class: 'finapp-ui-root' }));
    const background = uiRoot.appendChild(doc.createElement('main'));
    const triggerA = background.appendChild(doc.createElement('button'));
    triggerA.focus();

    const overlayA = uiRoot.appendChild(doc.createElement('div', { class: 'finapp-overlay' }));
    const panelA = overlayA.appendChild(doc.createElement('div', { tabindex: '-1' }));
    const btnA = panelA.appendChild(doc.createElement('button'));

    const onCloseA = vi.fn();
    const cleanupA = attachModalFocusTrap({
      overlayElement: overlayA as unknown as HTMLElement,
      panelElement: panelA as unknown as HTMLElement,
      onClose: onCloseA,
    });
    expect(doc.activeElement).toBe(btnA);

    const overlayB = uiRoot.appendChild(doc.createElement('div', { class: 'finapp-overlay' }));
    const panelB = overlayB.appendChild(doc.createElement('div', { tabindex: '-1' }));
    const cancelB = panelB.appendChild(doc.createElement('button'));
    const confirmB = panelB.appendChild(doc.createElement('button'));

    const onCloseB = vi.fn();
    const cleanupB = attachModalFocusTrap({
      overlayElement: overlayB as unknown as HTMLElement,
      panelElement: panelB as unknown as HTMLElement,
      onClose: onCloseB,
      initialFocusElement: cancelB as unknown as HTMLElement,
    });

    expect(doc.activeElement).toBe(cancelB);
    expect(overlayA.inert).toBe(true);
    expect(background.inert).toBe(true);
    expect(confirmB).not.toBe(doc.activeElement);

    // Escape only closes topmost modal B.
    doc.dispatchEvent('keydown', createKeyboardEvent('Escape'));
    expect(onCloseB).toHaveBeenCalledTimes(1);
    expect(onCloseA).not.toHaveBeenCalled();

    // Closing modal B restores overlay A but keeps background isolated.
    cleanupB();
    expect(overlayA.inert).toBe(false);
    expect(background.inert).toBe(true);
    expect(doc.body.style.overflow).toBe('hidden');
    expect(doc.activeElement).toBe(btnA);

    // Closing modal A restores background and original trigger focus.
    cleanupA();
    expect(background.inert).toBe(false);
    expect(background.getAttribute('aria-hidden')).toBeNull();
    expect(doc.body.style.overflow).toBe('');
    expect(doc.activeElement).toBe(triggerA);
  });
});

describe('popover dismissal and roving menu keyboard navigation', () => {
  it('handles autoFocus, Escape focus restoration, outside pointerdown, and Tab-out for dialog popovers', () => {
    const doc = installMockDom();
    const trigger = doc.body.appendChild(doc.createElement('button'));
    const popover = doc.body.appendChild(
      doc.createElement('div', { role: 'dialog', tabindex: '-1' }),
    );
    const firstOption = popover.appendChild(doc.createElement('button'));
    const lastOption = popover.appendChild(doc.createElement('button'));
    const outsideButton = doc.body.appendChild(doc.createElement('button'));
    trigger.focus();

    const onClose = vi.fn();
    const cleanup = attachPopoverDismiss({
      popoverElement: popover as unknown as HTMLElement,
      triggerElement: trigger as unknown as HTMLElement,
      role: 'dialog',
      autoFocus: true,
      onClose,
    });

    // Opening enters the dialog container on the first interactive control.
    expect(doc.activeElement).toBe(firstOption);

    // Tabbing from first option stays inside dialog (does not close).
    doc.dispatchEvent('keydown', createKeyboardEvent('Tab'));
    expect(onClose).not.toHaveBeenCalled();

    // Tabbing past last option closes without preventing default.
    lastOption.focus();
    const tabOut = createKeyboardEvent('Tab');
    doc.dispatchEvent('keydown', tabOut);
    expect(tabOut.defaultPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Focusout to an outside element closes cleanly.
    popover.dispatchEvent('focusout', { relatedTarget: outsideButton });
    expect(onClose).toHaveBeenCalledTimes(2);

    // Outside pointerdown closes without stealing focus back to trigger.
    outsideButton.focus();
    doc.dispatchEvent('pointerdown', { target: outsideButton });
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(doc.activeElement).toBe(outsideButton);

    // Escape closes and restores focus to trigger.
    firstOption.focus();
    const esc = createKeyboardEvent('Escape');
    doc.dispatchEvent('keydown', esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(4);
    expect(doc.activeElement).toBe(trigger);

    cleanup();
  });

  it('focuses checked menuitemradio, cycles ArrowDown/ArrowUp/Home/End skipping disabled items, and closes menu on Tab', () => {
    const doc = installMockDom();
    const trigger = doc.body.appendChild(doc.createElement('button'));
    const menu = doc.body.appendChild(doc.createElement('div', { role: 'menu' }));
    const item1 = menu.appendChild(
      doc.createElement('button', { role: 'menuitemradio', 'aria-checked': 'false' }),
    );
    const item2 = menu.appendChild(
      doc.createElement('button', { role: 'menuitemradio', 'aria-checked': 'true' }),
    );
    const disabledItem = menu.appendChild(
      doc.createElement('button', {
        role: 'menuitemradio',
        'aria-checked': 'false',
        disabled: '',
      }),
    );
    const item3 = menu.appendChild(
      doc.createElement('button', { role: 'menuitemradio', 'aria-checked': 'false' }),
    );
    trigger.focus();

    const onClose = vi.fn();
    const cleanup = attachPopoverDismiss({
      popoverElement: menu as unknown as HTMLElement,
      triggerElement: trigger as unknown as HTMLElement,
      role: 'menu',
      onClose,
    });

    const initial = focusInitialMenuItem(menu as unknown as HTMLElement, {
      initialFocusSelector: '[role="menuitemradio"][aria-checked="true"]:not([disabled])',
    });
    expect(initial).toBe(item2);
    expect(doc.activeElement).toBe(item2);

    // ArrowDown skips disabledItem and lands on item3.
    const down1 = createKeyboardEvent('ArrowDown', { target: item2 });
    handleRovingMenuKeyDown(down1, menu as unknown as HTMLElement);
    expect(down1.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(item3);
    expect(doc.activeElement).not.toBe(disabledItem);

    // ArrowDown wraps to item1.
    handleRovingMenuKeyDown(
      createKeyboardEvent('ArrowDown', { target: item3 }),
      menu as unknown as HTMLElement,
    );
    expect(doc.activeElement).toBe(item1);

    // ArrowUp wraps to item3.
    handleRovingMenuKeyDown(
      createKeyboardEvent('ArrowUp', { target: item1 }),
      menu as unknown as HTMLElement,
    );
    expect(doc.activeElement).toBe(item3);

    // Home and End jump to first and last enabled items.
    handleRovingMenuKeyDown(
      createKeyboardEvent('Home', { target: item3 }),
      menu as unknown as HTMLElement,
    );
    expect(doc.activeElement).toBe(item1);

    handleRovingMenuKeyDown(
      createKeyboardEvent('End', { target: item1 }),
      menu as unknown as HTMLElement,
    );
    expect(doc.activeElement).toBe(item3);

    // Tab closes the menu without preventing default or stealing focus to trigger.
    const tab = createKeyboardEvent('Tab', { target: item3 });
    doc.dispatchEvent('keydown', tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(doc.activeElement).toBe(item3);

    cleanup();
  });
});

describe('shared web component ARIA contracts and styles', () => {
  it('links AlertDialog aria-describedby to description when provided and omits it when absent', () => {
    const withDesc = renderToStaticMarkup(
      React.createElement(AlertDialog, {
        visible: true,
        onClose: () => {},
        title: 'Delete account?',
        description: 'This permanently removes the account.',
      }),
    );
    expect(withDesc).toContain('role="alertdialog"');
    expect(withDesc).toContain('aria-modal="true"');
    const describedByMatch = withDesc.match(/aria-describedby="([^"]+)"/);
    expect(describedByMatch?.[1]).toBeTruthy();
    expect(withDesc).toContain(`id="${describedByMatch![1]}"`);
    expect(withDesc).toContain('This permanently removes the account.');

    const withoutDesc = renderToStaticMarkup(
      React.createElement(AlertDialog, {
        visible: true,
        onClose: () => {},
        title: 'Confirm?',
      }),
    );
    expect(withoutDesc).toContain('role="alertdialog"');
    expect(withoutDesc).not.toContain('aria-describedby=');
  });

  it('renders Dialog, Sheet, and Drawer with role="dialog", aria-modal, and aria-labelledby', () => {
    for (const Component of [Dialog, Sheet, Drawer]) {
      const markup = renderToStaticMarkup(
        React.createElement(Component, {
          visible: true,
          onClose: () => {},
          title: 'Settings',
          children: React.createElement('p', null, 'Body'),
        }),
      );
      expect(markup).toContain('role="dialog"');
      expect(markup).toContain('aria-modal="true"');
      expect(markup).toContain('aria-labelledby=');
    }
  });

  it('renders Popover with optional role, aria-label, and tabIndex when autoFocus is enabled', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Popover, {
        visible: true,
        role: 'dialog',
        ariaLabel: 'Filters',
        autoFocus: true,
        children: React.createElement('button', { type: 'button' }, 'All'),
      }),
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-label="Filters"');
    expect(markup).toContain('tabindex="-1"');
  });

  it('renders FilterOptionPopover and QuickFiltersPopover with expected trigger and popover ARIA roles', () => {
    const filterMarkup = renderToStaticMarkup(
      React.createElement(FilterOptionPopover, {
        label: 'Chart',
        options: [
          { label: 'Bar', value: 'bar' },
          { label: 'Line', value: 'line' },
        ],
        value: 'bar',
        onChange: () => {},
      }),
    );
    expect(filterMarkup).toContain('aria-haspopup="menu"');
    expect(filterMarkup).toContain('aria-expanded="false"');

    const quickMarkup = renderToStaticMarkup(
      React.createElement(QuickFiltersPopover, {
        groups: [
          {
            id: 'type',
            label: 'Type',
            value: 'all',
            options: [{ label: 'All', value: 'all' }],
            onChange: () => {},
          },
        ],
      }),
    );
    expect(quickMarkup).toContain('aria-haspopup="dialog"');
    expect(quickMarkup).toContain('aria-expanded="false"');
  });

  it('attaches aria-haspopup="menu" and aria-expanded to a single focusable ContextMenu trigger only', () => {
    const focusableMarkup = renderToStaticMarkup(
      React.createElement(ContextMenu, {
        defaultOpen: true,
        menuLabel: 'Row actions',
        items: [{ label: 'Edit', onSelect: () => {} }],
        children: React.createElement(Button, { variant: 'outline' }, 'Row trigger'),
      }),
    );
    expect(focusableMarkup).toContain('aria-haspopup="menu"');
    expect(focusableMarkup).toContain('aria-expanded="true"');
    expect(focusableMarkup).toContain('role="menu"');
    expect(focusableMarkup).toContain('aria-label="Row actions"');

    const nonFocusableMarkup = renderToStaticMarkup(
      React.createElement(ContextMenu, {
        items: [{ label: 'Edit', onSelect: () => {} }],
        children: React.createElement('div', { className: 'row-card' }, 'Non-focusable card'),
      }),
    );
    expect(nonFocusableMarkup).not.toContain('aria-haspopup="menu"');
    expect(nonFocusableMarkup).not.toContain('aria-expanded=');
  });

  it('preserves visible focus rings on .finapp-overlay__panel via :focus-visible in styles.css', () => {
    const css = readFileSync(
      new URL('../../packages/ui/src/web/styles.css', import.meta.url),
      'utf8',
    );
    expect(css).not.toMatch(/\.finapp-overlay__panel:focus\s*\{\s*outline:\s*none;/);
    expect(css).toMatch(/\.finapp-overlay__panel:focus-visible\s*\{[^}]*var\(--finapp-ring\)/);
  });
});

describe('responsive mobile drawer inert and focus trap behavior', () => {
  it('marks collapsed mobile drawers inert and aria-hidden, excluding off-screen links from focusable elements, and restores on open', () => {
    const doc = installMockDom();
    const shell = doc.body.appendChild(doc.createElement('div', { class: 'admin-shell' }));
    const drawer = shell.appendChild(doc.createElement('aside', { class: 'admin-sidebar' }));
    const navLink = drawer.appendChild(doc.createElement('a', { href: '/users' }));
    const mainWrap = shell.appendChild(doc.createElement('div'));
    const menuButton = mainWrap.appendChild(doc.createElement('button'));
    menuButton.focus();

    // Collapsed on mobile: drawer is inert and skipped from Tab order.
    const cleanupCollapsed = attachResponsiveDrawerInert(drawer as unknown as HTMLElement);
    expect(drawer.inert).toBe(true);
    expect(drawer.hasAttribute('inert')).toBe(true);
    expect(drawer.getAttribute('aria-hidden')).toBe('true');
    expect(getVisibleFocusableElements(shell as unknown as HTMLElement)).toEqual([menuButton]);

    // Opening on mobile: cleanup collapsed inert first, then attach modal focus trap.
    cleanupCollapsed();
    expect(drawer.inert).toBe(false);
    expect(drawer.hasAttribute('inert')).toBe(false);
    expect(drawer.getAttribute('aria-hidden')).toBeNull();

    const onClose = vi.fn();
    const cleanupTrap = attachModalFocusTrap({
      overlayElement: drawer as unknown as HTMLElement,
      panelElement: drawer as unknown as HTMLElement,
      onClose,
    });
    expect(doc.activeElement).toBe(navLink);
    expect(mainWrap.inert).toBe(true);
    expect(mainWrap.getAttribute('aria-hidden')).toBe('true');

    // Escape closes drawer and restores focus to menu toggle button.
    const escapeEvent = createKeyboardEvent('Escape');
    doc.dispatchEvent('keydown', escapeEvent);
    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    cleanupTrap();
    expect(mainWrap.inert).toBe(false);
    expect(mainWrap.getAttribute('aria-hidden')).toBeNull();
    expect(doc.activeElement).toBe(menuButton);
  });

  it('renders useResponsiveDrawer safely during SSR without accessing window.matchMedia', () => {
    function DrawerHarness() {
      const ref = React.useRef<HTMLElement>(null);
      const { isMobile, isDrawerOpen, isDrawerCollapsed } = useResponsiveDrawer({
        open: false,
        onClose: () => {},
        drawerRef: ref,
        mediaQuery: '(max-width: 900px)',
      });
      return React.createElement(
        'aside',
        {
          ref,
          'data-mobile': String(isMobile),
          'data-open': String(isDrawerOpen),
          'data-collapsed': String(isDrawerCollapsed),
        },
        'Nav',
      );
    }

    const html = renderToStaticMarkup(React.createElement(DrawerHarness));
    expect(html).toContain('data-mobile="false"');
    expect(html).toContain('data-open="false"');
    expect(html).toContain('data-collapsed="false"');
  });
});

describe('migrated overlays, menus, view toggles, and mobile drawers across surfaces', () => {
  it('migrates People Requests modal to shared Dialog without a window Escape listener', () => {
    const source = readFileSync(
      new URL('../../apps/web/app/(finance)/people/screen.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain("import { Button, Dialog, Input } from '@finapp/ui/web'");
    expect(source).toContain('<Dialog');
    expect(source).not.toContain('people-requests-backdrop');
    expect(source).not.toContain("window.addEventListener('keydown'");
  });

  it('migrates ChatThread lightbox to useModalFocusTrap and emoji picker to Popover', () => {
    const source = readFileSync(
      new URL('../../packages/ui/src/chat/web/ChatThread.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain("import { useModalFocusTrap } from '../../web/focus-hooks'");
    expect(source).toContain("import { Popover } from '../../web/overlay'");
    expect(source).toContain('useModalFocusTrap({');
    expect(source).toContain('aria-label="Image attachment preview"');
    expect(source).toContain('aria-label="Close image preview"');
    expect(source).toContain('<Popover');
    expect(source).toContain('triggerRef={emojiButtonRef}');
    expect(source).toContain('ariaLabel="Emoji"');
    expect(source).toContain('autoFocus');
  });

  it('migrates Docs Search dialog to useModalFocusTrap while preserving Cmd/Ctrl+K', () => {
    const source = readFileSync(
      new URL('../../apps/docs/components/Search.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toMatch(
      /import\s*\{[^}]*\buseModalFocusTrap\b[^}]*\}\s*from\s*'@finapp\/ui\/web'/,
    );
    expect(source).toContain('useModalFocusTrap({');
    expect(source).toContain('initialFocusRef: input');
    expect(source).not.toContain("event.key === 'Escape'");
    expect(source).toContain("(event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'");
  });

  it('migrates ListScreens MoreMenu to usePopoverDismiss and useRovingMenu', () => {
    const source = readFileSync(
      new URL('../../apps/web/components/finance/lists/ListScreens.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('usePopoverDismiss');
    expect(source).toContain('useRovingMenu');
    expect(source).toContain("role: 'menu'");
    expect(source).toContain('onKeyDown={onMenuKeyDown}');
  });

  it('manages keyboard focus across chat and history view toggles in FinaiAssistantScreen', () => {
    const source = readFileSync(
      new URL('../../packages/ui/src/ai/web/FinaiAssistantScreen.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('historyButtonRef');
    expect(source).toContain('backButtonRef');
    expect(source).toContain('backButtonRef.current?.focus()');
    expect(source).toContain('historyButtonRef.current?.focus()');
  });

  it('migrates Admin and Docs mobile drawers to useResponsiveDrawer with aria-expanded and aria-controls', () => {
    const adminSource = readFileSync(
      new URL('../../apps/admin/components/Shell.tsx', import.meta.url),
      'utf8',
    );
    expect(adminSource).toContain('useResponsiveDrawer');
    expect(adminSource).toContain("mediaQuery: '(max-width: 900px)'");
    expect(adminSource).toContain('aria-expanded={open}');
    expect(adminSource).toContain('aria-controls={drawerId}');

    const docsSidebar = readFileSync(
      new URL('../../apps/docs/components/Sidebar.tsx', import.meta.url),
      'utf8',
    );
    expect(docsSidebar).toContain('DocsNavProvider');
    expect(docsSidebar).toContain('useResponsiveDrawer');
    expect(docsSidebar).toContain("mediaQuery: '(max-width: 860px)'");
    expect(docsSidebar).toContain('aria-expanded={open}');
    expect(docsSidebar).toContain('aria-controls={sidebarId}');
    expect(docsSidebar).not.toContain('document.body.classList');

    const docsLayout = readFileSync(
      new URL('../../apps/docs/app/layout.tsx', import.meta.url),
      'utf8',
    );
    expect(docsLayout).toContain('<DocsNavProvider>');

    const docsCss = readFileSync(new URL('../../apps/docs/app/docs.css', import.meta.url), 'utf8');
    expect(docsCss).toContain(".sidebar[data-open='true']");
    expect(docsCss).not.toContain('body.nav-open');
  });
});
