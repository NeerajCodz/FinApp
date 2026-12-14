import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TransactionRow } from '@finapp/ui/finance';
import { Button, HoverCard, IconButton, ThemeProvider, Tooltip } from '@finapp/ui/web';
import {
  createHoverFocusPopupController,
  DEFAULT_HOVER_CLOSE_DELAY_MS,
} from '../../packages/ui/src/web/useHoverFocusPopup';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function renderWithTheme(element: React.ReactNode) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function readPackageFile(relativePath: string) {
  return readFileSync(`${REPO_ROOT}${relativePath}`, 'utf8');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useHoverFocusPopup controller', () => {
  it('opens on pointer enter, keeps open across a brief hover gap, and closes after the delay', () => {
    vi.useFakeTimers();
    let open = false;
    const onOpenChange = vi.fn();
    const controller = createHoverFocusPopupController({
      isControlled: false,
      getOpen: () => open,
      setOpenState: (next) => {
        open = next;
      },
      onOpenChange,
      getTriggerElement: () => null,
      getPopupElement: () => null,
    });

    controller.handlePointerEnter();
    expect(open).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(true);

    // Leaving starts the 120ms close timer; re-entering before it elapses keeps the popup open.
    controller.handlePointerLeave();
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS - 20);
    expect(open).toBe(true);

    controller.handlePointerEnter();
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS + 50);
    expect(open).toBe(true);

    // Leaving and staying outside closes after the delay.
    controller.handlePointerLeave();
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS);
    expect(open).toBe(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    controller.dispose();
  });

  it('stays open while keyboard focus is inside and closes after blur outside', () => {
    vi.useFakeTimers();
    let open = false;
    const controller = createHoverFocusPopupController({
      isControlled: false,
      getOpen: () => open,
      setOpenState: (next) => {
        open = next;
      },
      getTriggerElement: () => null,
      getPopupElement: () => null,
    });

    controller.handleFocus();
    expect(open).toBe(true);

    // Pointer leaving while focus remains inside does not close the popup.
    controller.handlePointerLeave();
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS + 50);
    expect(open).toBe(true);

    // Blur moving to another element inside the container keeps it open.
    controller.handleBlur(true);
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS + 50);
    expect(open).toBe(true);

    // Blur leaving the container closes after the delay.
    controller.handleBlur(false);
    vi.advanceTimersByTime(DEFAULT_HOVER_CLOSE_DELAY_MS);
    expect(open).toBe(false);

    controller.dispose();
  });

  it('dismisses on Escape without moving focus when focus is outside the popup', () => {
    let open = true;
    const triggerFocus = vi.fn();
    const stopPropagation = vi.fn();
    const trigger = { focus: triggerFocus } as unknown as HTMLElement;
    const popup = { contains: () => false } as unknown as HTMLElement;

    const controller = createHoverFocusPopupController({
      isControlled: false,
      getOpen: () => open,
      setOpenState: (next) => {
        open = next;
      },
      getTriggerElement: () => trigger,
      getPopupElement: () => popup,
      getActiveElement: () => trigger,
    });

    controller.handleDocumentKeyDown({ key: 'Escape', stopPropagation });
    expect(open).toBe(false);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(triggerFocus).not.toHaveBeenCalled();

    controller.dispose();
  });

  it('restores focus to the trigger on Escape or explicit close when focus is inside the popup without reopening', () => {
    let open = true;
    const stopPropagation = vi.fn();
    const closeBtn = {} as Element;
    const popup = {
      contains: (node: Node | null) => node === (closeBtn as unknown as Node),
    } as unknown as HTMLElement;

    const triggerRefObj: { onFocus?: () => void } = {};
    const triggerFocus = vi.fn(() => {
      // Simulate the browser synchronously firing focus on the trigger when restored.
      triggerRefObj.onFocus?.();
    });
    const trigger = { focus: triggerFocus } as unknown as HTMLElement;

    const controller = createHoverFocusPopupController({
      isControlled: false,
      getOpen: () => open,
      setOpenState: (next) => {
        open = next;
      },
      getTriggerElement: () => trigger,
      getPopupElement: () => popup,
      getActiveElement: () => closeBtn,
    });
    triggerRefObj.onFocus = () => controller.handleFocus();

    // Escape while focus is inside the popup closes and restores focus without reopening.
    controller.handleDocumentKeyDown({ key: 'Escape', stopPropagation });
    expect(open).toBe(false);
    expect(triggerFocus).toHaveBeenCalledTimes(1);

    // Reopen via toggle, then close via close button with restoreFocus: true.
    controller.toggle();
    expect(open).toBe(true);

    controller.close({ restoreFocus: true });
    expect(open).toBe(false);
    expect(triggerFocus).toHaveBeenCalledTimes(2);

    controller.dispose();
  });

  it('supports controlled open state and toggle without mutating internal state', () => {
    let controlledOpen = false;
    const setOpenState = vi.fn();
    const onOpenChange = vi.fn((next: boolean) => {
      controlledOpen = next;
    });
    const controller = createHoverFocusPopupController({
      isControlled: true,
      getOpen: () => controlledOpen,
      setOpenState,
      onOpenChange,
      getTriggerElement: () => null,
      getPopupElement: () => null,
    });

    controller.toggle();
    expect(setOpenState).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(true);

    controller.toggle();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    controller.dispose();
  });
});

describe('Tooltip accessibility and deduplication', () => {
  it('places aria-describedby on a focusable trigger child rather than the outer wrapper span', () => {
    const markup = renderWithTheme(
      React.createElement(Tooltip, {
        label: 'Synced 2 minutes ago',
        children: React.createElement(Button, { variant: 'outline' }, 'Hover or focus me'),
      }),
    );

    const tooltipIdMatch = markup.match(/id="([^"]+)"[^>]*role="tooltip"/);
    expect(tooltipIdMatch).not.toBeNull();
    const tooltipId = tooltipIdMatch![1]!;

    // Outer span should not carry aria-describedby.
    const outerSpanMatch = markup.match(/<span[^>]*class="finapp-tooltip"[^>]*>/);
    expect(outerSpanMatch).not.toBeNull();
    expect(outerSpanMatch![0]).not.toContain('aria-describedby=');

    // Focusable button trigger carries aria-describedby matching the tooltip id.
    expect(markup).toContain(`aria-describedby="${tooltipId}"`);
    expect(markup).toMatch(new RegExp(`<button[^>]*aria-describedby="${tooltipId}"`));
  });

  it('forwards ref through Button and IconButton and recognizes IconButton inside Tooltip', () => {
    expect(typeof Button).toBe('function');
    expect(Button.name).toBe('Button');
    expect(typeof IconButton).toBe('function');
    expect(IconButton.name).toBe('IconButton');

    const buttonRef = React.createRef<HTMLButtonElement>();
    const iconButtonRef = React.createRef<HTMLButtonElement>();

    // IconButton forwards its ref prop directly to Button.
    const iconButtonElement = IconButton({
      ref: iconButtonRef,
      label: 'More actions',
      children: '⋯',
    });
    expect(iconButtonElement.type).toBe(Button);
    expect((iconButtonElement.props as { ref?: React.Ref<HTMLButtonElement> }).ref).toBe(
      iconButtonRef,
    );

    // Button forwards its ref prop directly to the underlying <button> element.
    vi.spyOn(React, 'useState').mockReturnValueOnce([false, vi.fn()]);
    vi.spyOn(React, 'useRef').mockReturnValueOnce({ current: false });
    const buttonElement = Button({
      ref: buttonRef,
      variant: 'outline',
      children: 'Save',
    });
    expect(buttonElement.type).toBe('button');
    expect((buttonElement.props as { ref?: React.Ref<HTMLButtonElement> }).ref).toBe(buttonRef);

    // IconButton inside Tooltip is recognized as a focusable trigger without an extra wrapper button.
    const markup = renderWithTheme(
      React.createElement(Tooltip, {
        label: 'More actions',
        children: React.createElement(IconButton, {
          ref: iconButtonRef,
          label: 'More actions',
          children: '⋯',
        }),
      }),
    );

    const tooltipIdMatch = markup.match(/id="([^"]+)"[^>]*role="tooltip"/);
    expect(tooltipIdMatch).not.toBeNull();
    const tooltipId = tooltipIdMatch![1]!;

    expect(markup).not.toContain('finapp-tooltip__trigger');
    const buttonMatch = markup.match(/<button\b[^>]*>/);
    expect(buttonMatch).not.toBeNull();
    expect(buttonMatch![0]).toContain(`aria-describedby="${tooltipId}"`);
    expect(buttonMatch![0]).toContain('aria-label="More actions"');
    expect(buttonMatch![0]).toContain('finapp-icon-button');
  });

  it('wraps non-focusable children in a native button trigger with aria-describedby', () => {
    const markup = renderWithTheme(
      React.createElement(Tooltip, {
        label: React.createElement('strong', null, 'Rich label'),
        placement: 'bottom',
        children: React.createElement('span', null, 'Info'),
      }),
    );

    const tooltipIdMatch = markup.match(/id="([^"]+)"[^>]*role="tooltip"/);
    expect(tooltipIdMatch).not.toBeNull();
    const tooltipId = tooltipIdMatch![1]!;

    expect(markup).toContain('data-placement="bottom"');
    expect(markup).toContain('class="finapp-tooltip__trigger finapp-target"');
    expect(markup).toMatch(
      new RegExp(`<button[^>]*type="button"[^>]*aria-describedby="${tooltipId}"`),
    );
    expect(markup).toContain('<strong>Rich label</strong>');
  });

  it('maintains a single canonical Tooltip implementation and hover-bridge CSS', () => {
    const miscSource = readPackageFile('packages/ui/src/web/misc.tsx');
    const indexSource = readPackageFile('packages/ui/src/web/index.tsx');
    const stylesSource = readPackageFile('packages/ui/src/web/styles.css');

    expect(miscSource).not.toContain('export function Tooltip');
    expect(indexSource).toContain("from './Tooltip'");
    expect(stylesSource).toContain('.finapp-tooltip__content::before');
    expect(stylesSource).toMatch(
      /\.finapp-tooltip\[data-open\] \.finapp-tooltip__content\s*\{[^}]*pointer-events:\s*auto;/,
    );
  });
});

describe('HoverCard accessibility', () => {
  it('renders a native button trigger for non-interactive children and paddingTop hover bridge when open', () => {
    const markup = renderWithTheme(
      React.createElement(HoverCard, {
        label: 'Priya Nair',
        defaultOpen: true,
        content: React.createElement('span', null, '3 shared groups'),
        children: '@priya',
      }),
    );

    expect(markup).not.toContain('role="button"');
    const dialogIdMatch = markup.match(/id="([^"]+)"[^>]*role="dialog"/);
    expect(dialogIdMatch).not.toBeNull();
    const dialogId = dialogIdMatch![1]!;

    expect(markup).toMatch(
      new RegExp(
        `<button[^>]*type="button"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="true"[^>]*aria-controls="${dialogId}"`,
      ),
    );
    expect(markup).toContain('padding-top:8px');
    expect(markup).not.toContain('margin-top:8px');
    expect(markup).toContain('aria-label="Close additional information"');
  });

  it('clones ARIA dialog trigger attributes onto interactive children without nesting interactive controls', () => {
    const markup = renderWithTheme(
      React.createElement(HoverCard, {
        label: 'Priya Nair',
        defaultOpen: true,
        content: React.createElement('span', null, 'Profile details'),
        children: React.createElement('a', { href: '/profile/priya' }, '@priya'),
      }),
    );

    expect(markup).not.toContain('role="button"');
    const dialogIdMatch = markup.match(/id="([^"]+)"[^>]*role="dialog"/);
    expect(dialogIdMatch).not.toBeNull();
    const dialogId = dialogIdMatch![1]!;

    expect(markup).toMatch(
      new RegExp(
        `<a[^>]*href="/profile/priya"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="true"[^>]*aria-controls="${dialogId}"`,
      ),
    );
    // Only the dialog close button should be a <button>, never a wrapper around <a>.
    const buttonMatches = markup.match(/<button\b/g) ?? [];
    expect(buttonMatches).toHaveLength(1);
  });
});

describe('TransactionRow category tooltip', () => {
  it('wires aria-describedby on the category button to a bottom-placed shared Tooltip', () => {
    const markup = renderWithTheme(
      React.createElement(TransactionRow, {
        title: 'Blue Tokai',
        category: 'Coffee',
        merchant: 'Blue Tokai Coffee Roasters',
        account: 'Everyday card',
        date: 'Dec 11',
        amountMinor: 450n,
        currency: 'USD',
        type: 'expense',
      }),
    );

    const tooltipIdMatch = markup.match(/id="([^"]+)"[^>]*role="tooltip"/);
    expect(tooltipIdMatch).not.toBeNull();
    const tooltipId = tooltipIdMatch![1]!;

    expect(markup).toContain('data-placement="bottom"');
    expect(markup).toMatch(
      new RegExp(
        `<button[^>]*type="button"[^>]*aria-label="Show category details for Coffee"[^>]*aria-describedby="${tooltipId}"`,
      ),
    );
    expect(markup).toContain('<strong>Category</strong>');
    expect(markup).toContain('Coffee');
    expect(markup).toContain('<strong>Merchant</strong>');
    expect(markup).toContain('Blue Tokai Coffee Roasters');
    expect(markup).toContain('<strong>Account</strong>');
    expect(markup).toContain('Everyday card');
  });

  it('omits tooltip and aria-describedby when no category metadata is provided', () => {
    const markup = renderWithTheme(
      React.createElement(TransactionRow, {
        title: 'Cash transfer',
        date: 'Dec 11',
        amountMinor: 1000n,
        currency: 'USD',
        type: 'transfer',
      }),
    );

    expect(markup).not.toContain('role="tooltip"');
    expect(markup).not.toContain('aria-describedby=');
  });
});
