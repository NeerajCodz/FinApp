import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  InteractiveTableRow,
  InteractiveTableRowAction,
  ReorderableList,
  ThemeProvider,
} from '../../packages/ui/src/web/index';
import { isNestedInteractiveTarget } from '../../packages/ui/src/web/InteractiveTableRow';
import {
  dropReorderableItem,
  moveReorderableItem,
  resolveReorderFocusDirection,
} from '../../packages/ui/src/web/ReorderableList';
import { TransactionTable } from '../../packages/ui/src/finance/web/TransactionsScreen';
import { RecurringIndexView } from '../../packages/ui/src/finance/web/RecurringScreens';
import type { TransactionTableItem } from '../../packages/ui/src/finance/types';

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

function countMatches(html: string, pattern: RegExp): number {
  return (html.match(pattern) ?? []).length;
}

class MockNode extends EventTarget {
  tagName: string;
  parentElement: MockNode | null = null;
  children: MockNode[] = [];

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toUpperCase();
  }

  appendChild(child: MockNode): MockNode {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    return this.children.some((child) => child.contains(target));
  }

  closest(selector: string): MockNode | null {
    const tags = selector
      .split(',')
      .map((part) => part.trim().toUpperCase())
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

const sampleTransactions: TransactionTableItem[] = [
  {
    id: 'tx-1',
    title: 'Blue Bottle Coffee',
    category: 'Dining',
    account: 'Checking',
    date: '2026-04-01',
    amountMinor: 650n,
    currency: 'USD',
    type: 'expense',
    merchant: 'Blue Bottle',
    note: 'Morning latte',
  },
  {
    id: 'tx-2',
    title: 'Payroll Deposit',
    category: 'Salary',
    account: 'Checking',
    date: '2026-04-02',
    amountMinor: 350000n,
    currency: 'USD',
    type: 'income',
    merchant: 'Acme Corp',
  },
];

describe('InteractiveTableRow primitive', () => {
  it('renders a semantic tr without tabIndex and supports InteractiveTableRowAction', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        'table',
        null,
        React.createElement(
          'tbody',
          null,
          React.createElement(
            InteractiveTableRow,
            { onActivate: () => {}, selected: true },
            React.createElement(
              'td',
              null,
              React.createElement(
                InteractiveTableRowAction,
                { 'aria-pressed': true, 'aria-label': 'Inspect row 1' },
                'Row 1',
              ),
            ),
          ),
        ),
      ),
    );

    expect(html).toContain('data-interactive="true"');
    expect(html).toContain('data-selected="true"');
    expect(html).not.toContain('<tr tabindex');
    expect(html).toContain('<button aria-pressed="true" aria-label="Inspect row 1" type="button"');
  });

  it('detects nested interactive elements inside a row and ignores plain cells', () => {
    const tr = new MockNode('tr');
    const td = tr.appendChild(new MockNode('td'));
    const plainSpan = td.appendChild(new MockNode('span'));

    const link = td.appendChild(new MockNode('a'));
    const linkText = link.appendChild(new MockNode('span'));
    const btn = td.appendChild(new MockNode('button'));
    const btnIcon = btn.appendChild(new MockNode('svg'));
    const checkbox = td.appendChild(new MockNode('input'));
    const select = td.appendChild(new MockNode('select'));
    const textarea = td.appendChild(new MockNode('textarea'));

    expect(isNestedInteractiveTarget(td, tr)).toBe(false);
    expect(isNestedInteractiveTarget(plainSpan, tr)).toBe(false);
    expect(isNestedInteractiveTarget(link, tr)).toBe(true);
    expect(isNestedInteractiveTarget(linkText, tr)).toBe(true);
    expect(isNestedInteractiveTarget(btn, tr)).toBe(true);
    expect(isNestedInteractiveTarget(btnIcon, tr)).toBe(true);
    expect(isNestedInteractiveTarget(checkbox, tr)).toBe(true);
    expect(isNestedInteractiveTarget(select, tr)).toBe(true);
    expect(isNestedInteractiveTarget(textarea, tr)).toBe(true);
  });
});

describe('TransactionTable accessibility', () => {
  it('aligns thead th[scope="col"] count with tbody td count with and without onToggleSelect', () => {
    for (const compact of [false, true]) {
      for (const withSelect of [false, true]) {
        const html = renderWithTheme(
          React.createElement(TransactionTable, {
            items: sampleTransactions,
            compact,
            onSelect: vi.fn(),
            onToggleSelect: withSelect ? vi.fn() : undefined,
            selectableIds: withSelect ? new Set(['tx-1', 'tx-2']) : undefined,
            selectedIds: withSelect ? ['tx-1'] : undefined,
          }),
        );

        const theadHtml = html.match(/<thead>([\s\S]*?)<\/thead>/)?.[1] ?? '';
        const firstRowHtml = html.match(/<tbody><tr[\s\S]*?>([\s\S]*?)<\/tr>/)?.[1] ?? '';
        const thCount = countMatches(theadHtml, /<th\b[^>]*scope="col"/g);
        const totalThCount = countMatches(theadHtml, /<th\b/g);
        const tdCount = countMatches(firstRowHtml, /<td\b/g);

        expect(thCount).toBe(totalThCount);
        expect(thCount).toBe(tdCount);

        if (withSelect) {
          expect(theadHtml).toContain('<span class="finapp-sr-only">Select</span>');
          expect(html).toContain('type="checkbox"');
          expect(html).toContain('aria-label="Select Blue Bottle Coffee"');
        } else {
          expect(theadHtml).not.toContain('>Select<');
        }

        // No focusable <tr> elements
        expect(html).not.toMatch(/<tr\b[^>]*tabindex=/i);
        // Native row action button with descriptive aria-label
        expect(html).toContain('aria-label="Open Blue Bottle Coffee"');
        expect(html).toContain('type="button"');
        // Trailing chevron is hidden from assistive technology
        expect(html).toContain('aria-hidden="true"');
      }
    }
  });
});

describe('RecurringOverviewScreen accessibility', () => {
  it('renders scope="col" headers, native row buttons, independent pause/resume buttons, and no focusable tr', () => {
    const html = renderWithTheme(
      React.createElement(RecurringIndexView, {
        rules: [
          {
            id: 'rec-1',
            name: 'Rent',
            frequency: 'monthly',
            interval: 1,
            nextOccurrence: Date.UTC(2026, 4, 1),
            enabled: true,
            template: {
              type: 'expense',
              amountMinor: 180000n,
              currency: 'USD',
              accountId: 'acc-1',
            },
          },
        ],
        accounts: [{ id: 'acc-1', name: 'Checking', currency: 'USD' }],
        onOpen: vi.fn(),
        onCreate: vi.fn(),
        onToggle: vi.fn(),
      }),
    );

    const theadHtml = html.match(/<thead>([\s\S]*?)<\/thead>/)?.[1] ?? '';
    const firstRowHtml = html.match(/<tbody><tr[\s\S]*?>([\s\S]*?)<\/tr>/)?.[1] ?? '';
    const thCount = countMatches(theadHtml, /<th\b[^>]*scope="col"/g);
    const totalThCount = countMatches(theadHtml, /<th\b/g);
    const tdCount = countMatches(firstRowHtml, /<td\b/g);

    expect(thCount).toBe(totalThCount);
    expect(thCount).toBe(tdCount);
    expect(html).not.toMatch(/<tr\b[^>]*tabindex=/i);
    expect(html).toContain('aria-label="Open Rent"');
    expect(html).toContain('aria-label="Pause Rent"');
  });
});

describe('ReorderableList primitive', () => {
  type TestRole = { id: string; name: string; manageable: boolean };
  const roles: TestRole[] = [
    { id: 'owner', name: 'Owner', manageable: false },
    { id: 'mod', name: 'Moderator', manageable: true },
    { id: 'helper', name: 'Helper', manageable: true },
    { id: 'triage', name: 'Triage', manageable: true },
  ];

  it('renders semantic ul/li, aria-live status region, and boundary-disabled Move Up/Down buttons', () => {
    const html = renderWithTheme(
      React.createElement(ReorderableList<TestRole>, {
        items: roles,
        getId: (role) => role.id,
        getLabel: (role) => role.name,
        canReorder: (role) => role.manageable,
        ariaLabel: 'Roles, highest first',
        onReorder: vi.fn(),
        renderItem: (role) =>
          React.createElement('button', { type: 'button', className: 'role-btn' }, role.name),
      }),
    );

    expect(html).toContain(
      '<ul class="finapp-reorderable-list" aria-label="Roles, highest first">',
    );
    expect(countMatches(html, /<li\b/g)).toBe(4);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain('role="listitem"');

    // Locked role has no Move Up / Move Down buttons
    expect(html).not.toContain('aria-label="Move Owner up"');
    expect(html).not.toContain('aria-label="Move Owner down"');

    // First manageable role (Moderator): Move Up disabled, Move Down enabled
    expect(html).toMatch(/aria-label="Move Moderator up"[^>]*disabled=""/);
    expect(html).not.toMatch(/aria-label="Move Moderator down"[^>]*disabled=""/);

    // Middle manageable role (Helper): both enabled
    expect(html).not.toMatch(/aria-label="Move Helper up"[^>]*disabled=""/);
    expect(html).not.toMatch(/aria-label="Move Helper down"[^>]*disabled=""/);

    // Last manageable role (Triage): Move Up enabled, Move Down disabled
    expect(html).not.toMatch(/aria-label="Move Triage up"[^>]*disabled=""/);
    expect(html).toMatch(/aria-label="Move Triage down"[^>]*disabled=""/);
  });

  it('moves manageable items up and down without disturbing locked items', () => {
    const movedUp = moveReorderableItem(
      roles,
      (r) => r.id,
      'helper',
      'up',
      (r) => r.manageable,
    );
    expect(movedUp?.items.map((r) => r.id)).toEqual(['owner', 'helper', 'mod', 'triage']);
    expect(movedUp?.meta).toEqual({ movedId: 'helper', fromIndex: 2, toIndex: 1 });

    // Boundary: first manageable role cannot move up into locked Owner
    expect(
      moveReorderableItem(
        roles,
        (r) => r.id,
        'mod',
        'up',
        (r) => r.manageable,
      ),
    ).toBeNull();
    // Boundary: last manageable role cannot move down
    expect(
      moveReorderableItem(
        roles,
        (r) => r.id,
        'triage',
        'down',
        (r) => r.manageable,
      ),
    ).toBeNull();
    // Locked role cannot move
    expect(
      moveReorderableItem(
        roles,
        (r) => r.id,
        'owner',
        'down',
        (r) => r.manageable,
      ),
    ).toBeNull();
  });

  it('supports drag-and-drop reordering among manageable items only', () => {
    const dropped = dropReorderableItem(
      roles,
      (r) => r.id,
      'triage',
      'mod',
      (r) => r.manageable,
    );
    expect(dropped?.items.map((r) => r.id)).toEqual(['owner', 'triage', 'mod', 'helper']);

    // Cannot drop onto locked item
    expect(
      dropReorderableItem(
        roles,
        (r) => r.id,
        'triage',
        'owner',
        (r) => r.manageable,
      ),
    ).toBeNull();
  });

  it('keeps focus on the activated direction or shifts to the sibling at a boundary', () => {
    expect(resolveReorderFocusDirection('up', true, true)).toBe('up');
    expect(resolveReorderFocusDirection('up', false, true)).toBe('down');
    expect(resolveReorderFocusDirection('down', true, true)).toBe('down');
    expect(resolveReorderFocusDirection('down', true, false)).toBe('up');
    expect(resolveReorderFocusDirection('up', false, false)).toBeNull();
  });
});

describe('Admin console adoption checks', () => {
  it('adopts InteractiveTableRow with aria-pressed and scope="col" in crash occurrences table', () => {
    const source = readFileSync(
      resolve(__dirname, '../../apps/admin/app/(console)/crashes/[groupId]/page.tsx'),
      'utf8',
    );
    expect(source).toContain('InteractiveTableRow');
    expect(source).toContain('InteractiveTableRowAction');
    expect(source).toContain('aria-pressed={selected === row.id}');
    expect(source).toContain('<th scope="col">When</th>');
    expect(source).not.toMatch(/<tr[^>]*onClick=/);
  });

  it('adopts ReorderableList without role="listitem" in admin roles page', () => {
    const source = readFileSync(
      resolve(__dirname, '../../apps/admin/app/(console)/roles/page.tsx'),
      'utf8',
    );
    expect(source).toContain('ReorderableList');
    expect(source).toContain('api.admin.roles.reorderRoles');
    expect(source).not.toContain('role="listitem"');
    expect(source).not.toContain('role="list"');
  });
});
