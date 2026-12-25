import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FinaiAssistantScreen } from '@finapp/ui/ai';
import { AttachmentStrip, TransactionTable } from '@finapp/ui/finance';
import {
  Checkbox,
  HoverCard,
  IconButton,
  SearchField,
  ThemeProvider,
  Tooltip,
} from '@finapp/ui/web';
import { isNestedInteractiveTarget } from '../../../packages/ui/src/web/InteractiveTableRow';

const stylesCss = readFileSync(
  fileURLToPath(new URL('../../../packages/ui/src/web/styles.css', import.meta.url)),
  'utf8',
);

const quickFormCss = readFileSync(
  fileURLToPath(
    new URL('../../../packages/ui/src/finance/web/QuickForm.module.css', import.meta.url),
  ),
  'utf8',
);

const finaiCss = readFileSync(
  fileURLToPath(
    new URL('../../../packages/ui/src/ai/web/FinaiAssistantScreen.module.css', import.meta.url),
  ),
  'utf8',
);

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

class MockElement {
  tagName: string;
  parentElement: MockElement | null = null;
  children: MockElement[] = [];

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((child) => child.contains(node));
  }

  closest(selector: string): MockElement | null {
    const tags = selector
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    if (tags.includes(this.tagName)) return this;
    let current = this.parentElement;
    while (current) {
      if (tags.includes(current.tagName)) return current;
      current = current.parentElement;
    }
    return null;
  }
}

describe('WCAG 2.2 SC 2.5.8 target size floor for search and overlay triggers', () => {
  it('applies shared trigger and .finapp-target classes to Tooltip fallback buttons wrapping small icons', () => {
    const html = renderWithTheme(
      React.createElement(Tooltip, {
        label: 'Synced 2 minutes ago',
        triggerLabel: 'Sync status',
        children: React.createElement('svg', { width: 12, height: 12, 'aria-hidden': 'true' }),
      }),
    );

    expect(html).toContain('class="finapp-tooltip__trigger finapp-target"');
    expect(html).toContain('aria-label="Sync status"');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('role="tooltip"');
  });

  it('uses shared CSS classes without inline padding:0 on HoverCard fallback buttons wrapping small icons', () => {
    const html = renderWithTheme(
      React.createElement(HoverCard, {
        label: 'Account details',
        triggerLabel: 'Show account details',
        content: React.createElement('span', null, 'Details'),
        children: React.createElement('svg', { width: 16, height: 16, 'aria-hidden': 'true' }),
      }),
    );

    expect(html).toContain('class="finapp-hover-card__trigger finapp-target"');
    expect(html).toContain('aria-label="Show account details"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('padding:0');
  });

  it('renders SearchField input inside its 44px container with search semantics', () => {
    const html = renderWithTheme(
      React.createElement(SearchField, {
        placeholder: 'Search transactions',
        'aria-label': 'Search transactions',
      }),
    );

    expect(html).toContain('class="finapp-search-field"');
    expect(html).toContain('type="search"');
    expect(html).toContain('class="finapp-search-field__input"');
    expect(html).toContain('aria-label="Search transactions"');
  });

  it('enforces stretch and --finapp-target-min CSS rules on search inputs and overlay triggers', () => {
    const searchInputRule = stylesCss.match(/\.finapp-search-field__input\s*\{([^}]*)\}/)?.[1];
    expect(searchInputRule).toBeDefined();
    expect(searchInputRule).toContain('align-self: stretch;');
    expect(searchInputRule).toContain('min-height: var(--finapp-target-min, 24px);');

    const searchFieldRule = stylesCss.match(/\.finapp-search-field\s*\{([^}]*)\}/)?.[1];
    expect(searchFieldRule).toBeDefined();
    expect(searchFieldRule).toContain('min-height: 44px;');

    const overlayTriggerRule = stylesCss.match(
      /\.finapp-tooltip__trigger,\s*\.finapp-hover-card__trigger\s*\{([^}]*)\}/,
    )?.[1];
    expect(overlayTriggerRule).toBeDefined();
    expect(overlayTriggerRule).toContain('justify-content: center;');
    expect(overlayTriggerRule).toContain('min-width: var(--finapp-target-min, 24px);');
    expect(overlayTriggerRule).toContain('min-height: var(--finapp-target-min, 24px);');
  });
});

describe('WCAG 2.2 SC 2.5.8 target size floor for authenticated finance and FinAI controls', () => {
  it('supports size="compact-icon" on IconButton and hideLabel on Checkbox', () => {
    const iconButtonHtml = renderWithTheme(
      React.createElement(IconButton, {
        label: 'Dismiss item',
        size: 'compact-icon',
        variant: 'ghost',
        children: React.createElement('span', { 'aria-hidden': 'true' }, '×'),
      }),
    );
    expect(iconButtonHtml).toContain('finapp-button--compact-icon');
    expect(iconButtonHtml).toContain('finapp-icon-button');
    expect(iconButtonHtml).toContain('aria-label="Dismiss item"');

    const checkboxHtml = renderWithTheme(
      React.createElement(Checkbox, {
        checked: true,
        hideLabel: true,
        label: 'Select Coffee',
        onChange: () => {},
      }),
    );
    expect(checkboxHtml).toContain('class="finapp-choice finapp-choice--icon-only"');
    expect(checkboxHtml).toContain('<span class="finapp-sr-only">Select Coffee</span>');
    expect(checkboxHtml).toContain('aria-label="Select Coffee"');
  });

  it('renders AttachmentStrip remove controls using compact IconButton', () => {
    const html = renderWithTheme(
      React.createElement(AttachmentStrip, {
        items: [
          {
            key: 'att-1',
            name: 'receipt.jpg',
            mimeType: 'image/jpeg',
            previewUrl: 'https://example.com/receipt.jpg',
          },
        ],
        onOpen: () => {},
        onRemove: () => {},
      }),
    );

    expect(html).toContain('finapp-button--compact-icon');
    expect(html).toContain('finapp-icon-button');
    expect(html).toContain('aria-label="Remove receipt.jpg"');
  });

  it('renders FinaiAssistantScreen pending attachment remove controls using compact IconButton', () => {
    const html = renderWithTheme(
      React.createElement(FinaiAssistantScreen, {
        available: true,
        conversations: [],
        activeId: null,
        onSelect: () => {},
        messages: [],
        loading: false,
        draft: '',
        onDraftChange: () => {},
        onSend: () => {},
        sending: false,
        onDecide: async () => {},
        attachments: [
          {
            key: 'file-1',
            name: 'statement.pdf',
            size: 4096,
            kind: 'pdf',
            status: 'ready',
          },
        ],
        onRemoveAttachment: () => {},
      }),
    );

    expect(html).toContain('finapp-button--compact-icon');
    expect(html).toContain('finapp-icon-button');
    expect(html).toContain('aria-label="Remove statement.pdf"');
  });

  it('renders TransactionTable row checkboxes using shared Checkbox with hidden label and disabled state', () => {
    const html = renderWithTheme(
      React.createElement(TransactionTable, {
        items: [
          {
            id: 'tx-1',
            title: 'Blue Bottle Coffee',
            merchant: 'Blue Bottle',
            category: 'Food',
            categoryIcon: 'coffee',
            account: 'Checking',
            date: '2026-04-01',
            amountMinor: 650n,
            currency: 'USD',
            type: 'expense',
          },
          {
            id: 'tx-2',
            title: 'Shared Rent',
            merchant: 'Landlord',
            category: 'Housing',
            categoryIcon: 'home',
            account: 'Checking',
            date: '2026-04-02',
            amountMinor: 180000n,
            currency: 'USD',
            type: 'expense',
          },
        ],
        onSelect: () => {},
        onToggleSelect: () => {},
        selectableIds: new Set(['tx-1']),
        selectedIds: ['tx-1'],
      }),
    );

    expect(html).toContain('class="finapp-choice finapp-choice--icon-only"');
    expect(html).toContain('class="finapp-choice finapp-choice--icon-only is-disabled"');
    expect(html).toContain('<span class="finapp-sr-only">Select Blue Bottle Coffee</span>');
    expect(html).toContain('<span class="finapp-sr-only">Select Shared Rent</span>');
    expect(html).toContain('class="finapp-choice__indicator"');
  });

  it('treats clicks on <label> elements and their children as nested interactive targets', () => {
    const tr = new MockElement('tr');
    const td = tr.appendChild(new MockElement('td'));
    const plainCellText = td.appendChild(new MockElement('span'));
    const label = td.appendChild(new MockElement('label'));
    const indicator = label.appendChild(new MockElement('span'));
    const srText = label.appendChild(new MockElement('span'));
    const input = label.appendChild(new MockElement('input'));

    expect(
      isNestedInteractiveTarget(td as unknown as EventTarget, tr as unknown as EventTarget),
    ).toBe(false);
    expect(
      isNestedInteractiveTarget(
        plainCellText as unknown as EventTarget,
        tr as unknown as EventTarget,
      ),
    ).toBe(false);
    expect(
      isNestedInteractiveTarget(label as unknown as EventTarget, tr as unknown as EventTarget),
    ).toBe(true);
    expect(
      isNestedInteractiveTarget(indicator as unknown as EventTarget, tr as unknown as EventTarget),
    ).toBe(true);
    expect(
      isNestedInteractiveTarget(srText as unknown as EventTarget, tr as unknown as EventTarget),
    ).toBe(true);
    expect(
      isNestedInteractiveTarget(input as unknown as EventTarget, tr as unknown as EventTarget),
    ).toBe(true);
  });

  it('enforces --finapp-target-min on compact icon buttons and choices and removes undersized screen overrides', () => {
    const compactIconRule = stylesCss.match(/\.finapp-button--compact-icon\s*\{([^}]*)\}/)?.[1];
    expect(compactIconRule).toBeDefined();
    expect(compactIconRule).toContain('min-width: var(--finapp-target-min, 24px);');
    expect(compactIconRule).toContain('min-height: var(--finapp-target-min, 24px);');

    const choiceRule = stylesCss.match(/\.finapp-choice\s*\{([^}]*)\}/)?.[1];
    expect(choiceRule).toBeDefined();
    expect(choiceRule).toContain('min-width: var(--finapp-target-min, 24px);');
    expect(choiceRule).toContain('min-height: 44px;');

    const thumbWrapRule = quickFormCss.match(/\.thumbWrap\s*\{([^}]*)\}/)?.[1];
    expect(thumbWrapRule).toBeDefined();
    expect(thumbWrapRule).toContain('display: inline-flex;');
    expect(quickFormCss).not.toMatch(/\.thumbRemove[^{]*\{[^}]*width:\s*20px/);
    expect(quickFormCss).not.toMatch(/\.thumbRemove[^{]*\{[^}]*top:\s*-6px/);

    expect(finaiCss).not.toMatch(/\.chipRemove[^{]*\{[^}]*width:\s*18px/);
    expect(finaiCss).not.toMatch(/\.chipRemove[^{]*\{[^}]*height:\s*18px/);
  });
});
