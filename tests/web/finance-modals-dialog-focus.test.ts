import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { EntityColorPicker } from '../../packages/ui/src/finance/web/EntityColorPicker';
import {
  InvitationInbox,
  type IncomingInvitation,
} from '../../packages/ui/src/finance/web/IncomingInvitations';
import { getVisibleFocusableElements } from '../../packages/ui/src/web/focus-hooks';
import { ThemeProvider } from '../../packages/ui/src/web/ThemeProvider';

const require = createRequire(import.meta.url);
const domino = require('domino') as {
  createWindow: (html: string) => Window & {
    Event: typeof Event;
    HTMLElement: typeof HTMLElement;
    Element: typeof Element;
    Node: typeof Node;
  };
};

type MountedHarness = {
  container: HTMLElement;
  document: Document;
  click: (element: Element | null) => Promise<void>;
  keyDown: (target: EventTarget, key: string, options?: { shiftKey?: boolean }) => Promise<Event>;
  unmount: () => Promise<void>;
};

async function mountReactTree(initialElement: React.ReactElement): Promise<MountedHarness> {
  const win = domino.createWindow('<!doctype html><html><body><div id="root"></div></body></html>');

  const origCreateElement = win.document.createElement.bind(win.document);
  win.document.createElement = ((tagName: string, options?: ElementCreationOptions) => {
    const el = origCreateElement(tagName, options);
    Object.defineProperty(el, 'focus', {
      configurable: true,
      writable: true,
      value: function focus(this: HTMLElement) {
        Object.defineProperty(win.document, 'activeElement', {
          configurable: true,
          value: this,
        });
      },
    });
    return el;
  }) as typeof win.document.createElement;

  if (!('isConnected' in win.Node.prototype)) {
    Object.defineProperty(win.Node.prototype, 'isConnected', {
      configurable: true,
      get(this: Node) {
        return Boolean(this.ownerDocument?.contains(this));
      },
    });
  }

  if (typeof win.Element.prototype.closest !== 'function') {
    win.Element.prototype.closest = function closest(this: Element, selector: string) {
      if (this.matches(selector)) return this;
      let current: Element | null = this.parentElement;
      while (current) {
        if (current.matches(selector)) return current;
        current = current.parentElement;
      }
      return null;
    };
  }

  if (typeof win.getComputedStyle !== 'function') {
    (
      win as unknown as { getComputedStyle: (el: HTMLElement) => Record<string, string> }
    ).getComputedStyle = (el: HTMLElement) => ({
      display: el.style?.display || 'block',
      visibility: el.style?.visibility || 'visible',
    });
  }

  const prevGlobals = {
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Element: globalThis.Element,
    Node: globalThis.Node,
    Event: globalThis.Event,
  };

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: win.HTMLElement });
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: win.Element });
  Object.defineProperty(globalThis, 'Node', { configurable: true, value: win.Node });
  Object.defineProperty(globalThis, 'Event', { configurable: true, value: win.Event });

  const container = win.document.getElementById('root')!;
  let root: Root | null = createRoot(container);

  const flushAct = async (fn: () => void | Promise<void>) => {
    await React.act(async () => {
      await fn();
    });
  };

  await flushAct(() => {
    root!.render(React.createElement(ThemeProvider, null, initialElement));
  });

  return {
    container,
    document: win.document,
    click: async (element: Element | null) => {
      if (!element) {
        throw new Error('Expected element to click, received null');
      }
      await flushAct(() => {
        const event = new win.Event('click', { bubbles: true, cancelable: true });
        element.dispatchEvent(event);
      });
    },
    keyDown: async (target: EventTarget, key: string, options: { shiftKey?: boolean } = {}) => {
      const event = new win.Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'key', { value: key });
      Object.defineProperty(event, 'shiftKey', { value: Boolean(options.shiftKey) });
      await flushAct(() => {
        target.dispatchEvent(event);
      });
      return event;
    },
    unmount: async () => {
      try {
        if (root) {
          await flushAct(() => {
            root!.unmount();
          });
          root = null;
        }
      } finally {
        (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT =
          prevGlobals.IS_REACT_ACT_ENVIRONMENT;
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: prevGlobals.window,
        });
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: prevGlobals.document,
        });
        Object.defineProperty(globalThis, 'HTMLElement', {
          configurable: true,
          value: prevGlobals.HTMLElement,
        });
        Object.defineProperty(globalThis, 'Element', {
          configurable: true,
          value: prevGlobals.Element,
        });
        Object.defineProperty(globalThis, 'Node', { configurable: true, value: prevGlobals.Node });
        Object.defineProperty(globalThis, 'Event', {
          configurable: true,
          value: prevGlobals.Event,
        });
      }
    },
  };
}

function findButtonByText(container: ParentNode, label: string): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll('button'));
  return (
    (buttons.find((button) => (button.textContent ?? '').trim() === label) as
      HTMLButtonElement | undefined) ?? null
  );
}

const SAMPLE_INVITATIONS: readonly IncomingInvitation[] = [
  {
    id: 'inv-1',
    groupId: 'grp-1',
    groupName: 'Weekend Cabin',
    currency: 'USD',
    inviter: { displayName: 'Alex Rivera', username: 'arivera' },
    createdAt: 1_700_000_000_000,
  },
];

describe('InvitationInbox Dialog migration', () => {
  it('enforces modal ARIA semantics, isolates background siblings, wraps Tab/Shift+Tab, and restores trigger focus on Escape and Close', async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return React.createElement(
        'div',
        { className: 'finapp-ui-root' },
        React.createElement('header', { 'data-testid': 'bg-header' }, 'Top nav'),
        React.createElement(
          'main',
          null,
          React.createElement(
            'button',
            {
              type: 'button',
              'data-testid': 'open-invitations',
              onClick: () => setOpen(true),
            },
            'Invitations',
          ),
          React.createElement(InvitationInbox, {
            invitations: SAMPLE_INVITATIONS,
            loading: false,
            onRespond: vi.fn(async () => {}),
            open,
            onClose: () => setOpen(false),
          }),
        ),
      );
    }

    const harness = await mountReactTree(React.createElement(Harness));
    try {
      const bgHeader = harness.container.querySelector('[data-testid="bg-header"]') as HTMLElement;
      const trigger = harness.container.querySelector(
        '[data-testid="open-invitations"]',
      ) as HTMLButtonElement;

      expect(harness.container.querySelectorAll('[role="dialog"]')).toHaveLength(0);

      trigger.focus();
      expect(harness.document.activeElement).toBe(trigger);

      await harness.click(trigger);

      const dialog = harness.container.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog).toBeTruthy();
      expect(dialog.getAttribute('aria-modal')).toBe('true');

      const labelledBy = dialog.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      const titleEl = harness.document.getElementById(labelledBy!);
      expect(titleEl?.textContent?.trim()).toBe('Group invitations');

      // Background siblings inside .finapp-ui-root are isolated while open.
      expect(bgHeader.hasAttribute('inert')).toBe(true);
      expect(bgHeader.getAttribute('aria-hidden')).toBe('true');
      expect(trigger.hasAttribute('inert')).toBe(true);
      expect(trigger.getAttribute('aria-hidden')).toBe('true');
      expect(harness.document.body.style.overflow).toBe('hidden');

      // Initial focus moves into the dialog on the first visible focusable control.
      const focusables = getVisibleFocusableElements(dialog);
      expect(focusables.length).toBeGreaterThanOrEqual(3);
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      expect(first.getAttribute('aria-label')).toBe('Close');
      expect(harness.document.activeElement).toBe(first);

      // Shift+Tab from first wraps to last; Tab from last wraps to first.
      const shiftTab = await harness.keyDown(harness.document, 'Tab', { shiftKey: true });
      expect(shiftTab.defaultPrevented).toBe(true);
      expect(harness.document.activeElement).toBe(last);

      const forwardTab = await harness.keyDown(harness.document, 'Tab');
      expect(forwardTab.defaultPrevented).toBe(true);
      expect(harness.document.activeElement).toBe(first);

      // Escape closes the dialog, restores background siblings, and returns focus to trigger.
      const esc = await harness.keyDown(harness.document, 'Escape');
      expect(esc.defaultPrevented).toBe(true);
      expect(harness.container.querySelectorAll('[role="dialog"]')).toHaveLength(0);
      expect(bgHeader.hasAttribute('inert')).toBe(false);
      expect(bgHeader.getAttribute('aria-hidden')).toBeNull();
      expect(trigger.hasAttribute('inert')).toBe(false);
      expect(trigger.getAttribute('aria-hidden')).toBeNull();
      expect(harness.document.body.style.overflow).toBe('');
      expect(harness.document.activeElement).toBe(trigger);

      // Re-open and dismiss via Close button; focus still returns to trigger.
      await harness.click(trigger);
      const closeBtn = harness.container.querySelector(
        '[role="dialog"] button[aria-label="Close"]',
      ) as HTMLButtonElement;
      expect(closeBtn).toBeTruthy();
      await harness.click(closeBtn);
      expect(harness.container.querySelectorAll('[role="dialog"]')).toHaveLength(0);
      expect(harness.document.activeElement).toBe(trigger);
    } finally {
      await harness.unmount();
    }
  });
});

describe('EntityColorPicker Dialog migration', () => {
  it('enforces modal ARIA semantics, traps focus, hands off focus between preset and custom views, preserves grid arrow navigation, and restores trigger focus', async () => {
    const onChange = vi.fn();

    function Harness() {
      const [color, setColor] = React.useState<string | undefined>(undefined);
      return React.createElement(
        'div',
        { className: 'finapp-ui-root' },
        React.createElement('header', { 'data-testid': 'bg-header' }, 'Form header'),
        React.createElement(
          'main',
          null,
          React.createElement(EntityColorPicker, {
            value: color,
            onChange: (next) => {
              onChange(next);
              setColor(next);
            },
          }),
        ),
      );
    }

    const harness = await mountReactTree(React.createElement(Harness));
    try {
      const bgHeader = harness.container.querySelector('[data-testid="bg-header"]') as HTMLElement;
      const trigger = findButtonByText(harness.container, 'Choose color')!;
      expect(trigger).toBeTruthy();

      trigger.focus();
      expect(harness.document.activeElement).toBe(trigger);

      await harness.click(trigger);

      const dialog = harness.container.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog).toBeTruthy();
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.getAttribute('class')).toContain('finapp-overlay__panel--compact');

      const labelledBy = dialog.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(harness.document.getElementById(labelledBy!)?.textContent?.trim()).toBe(
        'Choose a color',
      );

      // Background siblings are isolated while the picker dialog is open.
      expect(bgHeader.hasAttribute('inert')).toBe(true);
      expect(bgHeader.getAttribute('aria-hidden')).toBe('true');
      expect(trigger.hasAttribute('inert')).toBe(true);
      expect(trigger.getAttribute('aria-hidden')).toBe('true');

      // Focus enters the dialog and wraps on Shift+Tab / Tab.
      const focusables = getVisibleFocusableElements(dialog);
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      expect(harness.document.activeElement).toBe(first);

      await harness.keyDown(harness.document, 'Tab', { shiftKey: true });
      expect(harness.document.activeElement).toBe(last);

      await harness.keyDown(harness.document, 'Tab');
      expect(harness.document.activeElement).toBe(first);

      // Roving grid navigation still works inside the 4-column preset swatch grid.
      const swatchGrid = dialog.querySelector('[role="grid"][aria-label="Color swatches"]')!;
      const swatchButtons = Array.from(
        swatchGrid.querySelectorAll('button'),
      ) as HTMLButtonElement[];
      expect(swatchButtons.length).toBeGreaterThanOrEqual(5);
      swatchButtons[0]!.focus();
      await harness.keyDown(swatchButtons[0]!, 'ArrowRight');
      expect(harness.document.activeElement).toBe(swatchButtons[1]);
      await harness.keyDown(swatchButtons[1]!, 'ArrowDown');
      expect(harness.document.activeElement).toBe(swatchButtons[5]);

      // Switching to Custom color updates the heading and hands off focus to Back.
      const customButton = findButtonByText(dialog, 'Custom…')!;
      expect(customButton).toBeTruthy();
      customButton.focus();
      await harness.click(customButton);

      expect(harness.document.getElementById(labelledBy!)?.textContent?.trim()).toBe(
        'Custom color',
      );
      const backButton = dialog.querySelector(
        'button[aria-label="Back to color choices"]',
      ) as HTMLButtonElement;
      expect(backButton).toBeTruthy();
      expect(harness.document.activeElement).toBe(backButton);

      // Roving grid navigation still works inside the 6-column tone grid.
      const toneGrid = dialog.querySelector('[role="grid"][aria-label="Color tones"]')!;
      const toneButtons = Array.from(toneGrid.querySelectorAll('button')) as HTMLButtonElement[];
      expect(toneButtons.length).toBeGreaterThanOrEqual(7);
      toneButtons[0]!.focus();
      await harness.keyDown(toneButtons[0]!, 'ArrowRight');
      expect(harness.document.activeElement).toBe(toneButtons[1]);
      await harness.keyDown(toneButtons[1]!, 'ArrowDown');
      expect(harness.document.activeElement).toBe(toneButtons[7]);

      // Switching back to presets updates the heading and hands off focus to Custom….
      backButton.focus();
      await harness.click(backButton);

      expect(harness.document.getElementById(labelledBy!)?.textContent?.trim()).toBe(
        'Choose a color',
      );
      const restoredCustomButton = findButtonByText(dialog, 'Custom…')!;
      expect(restoredCustomButton).toBeTruthy();
      expect(harness.document.activeElement).toBe(restoredCustomButton);

      // Pressing Escape dismisses the dialog, removes inert, and restores focus to trigger.
      const esc = await harness.keyDown(harness.document, 'Escape');
      expect(esc.defaultPrevented).toBe(true);
      expect(harness.container.querySelectorAll('[role="dialog"]')).toHaveLength(0);
      expect(bgHeader.hasAttribute('inert')).toBe(false);
      expect(bgHeader.getAttribute('aria-hidden')).toBeNull();
      expect(trigger.hasAttribute('inert')).toBe(false);
      expect(harness.document.activeElement).toBe(trigger);

      // Re-open, select a preset swatch, and confirm onChange + trigger focus restoration.
      await harness.click(trigger);
      const reopenedSwatch = harness.container.querySelector(
        '[role="dialog"] [role="grid"][aria-label="Color swatches"] button',
      ) as HTMLButtonElement;
      expect(reopenedSwatch).toBeTruthy();
      await harness.click(reopenedSwatch);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(harness.container.querySelectorAll('[role="dialog"]')).toHaveLength(0);
      expect(harness.document.activeElement).toBe(trigger);
    } finally {
      await harness.unmount();
    }
  });
});

describe('finance modal migration source contracts', () => {
  it('uses shared Dialog in IncomingInvitations without custom fixed backdrop markup', () => {
    const source = readFileSync(
      new URL('../../packages/ui/src/finance/web/IncomingInvitations.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain("import { Button, Dialog, useTheme } from '@finapp/ui/web'");
    expect(source).toContain('<Dialog visible={open} onClose={onClose} title="Group invitations">');
    expect(source).not.toContain("position: 'fixed'");
    expect(source).not.toContain('role="dialog"');
  });

  it('uses shared Dialog in EntityColorPicker without manual window Escape listener', () => {
    const source = readFileSync(
      new URL('../../packages/ui/src/finance/web/EntityColorPicker.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain(
      "import { Button, Dialog, Text, useGridNavigation, useTheme } from '@finapp/ui/web'",
    );
    expect(source).toContain('<Dialog');
    expect(source).toContain('className="finapp-overlay__panel--compact"');
    expect(source).not.toContain("window.addEventListener('keydown'");
    expect(source).not.toContain("position: 'fixed'");
    expect(source).not.toContain('role="dialog"');
  });
});
