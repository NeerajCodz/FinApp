import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '@finapp/ui/web';
import {
  ActivityActions,
  ActivitySummary,
  ActivityTransactionList,
  type ActivityTransactionItem,
} from '@finapp/ui/activity';

function renderWithTheme(node: React.ReactElement) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

const sampleItems: ActivityTransactionItem[] = [
  {
    id: 'tx-personal',
    title: 'Third Wave Coffee',
    category: 'Dining',
    account: 'HDFC Savings',
    date: 'Dec 12',
    amountMinor: 68000n,
    currency: 'INR',
    type: 'expense',
  },
  {
    id: 'tx-group',
    title: 'Burma Burma Dinner',
    category: 'Dining',
    account: 'Goa Trip Group',
    date: 'Dec 10',
    amountMinor: 320000n,
    currency: 'INR',
    type: 'expense',
  },
];

describe('unified Activity UI components', () => {
  it('renders prior-period deltas and subtitles in ActivitySummary', () => {
    const html = renderWithTheme(
      React.createElement(ActivitySummary, {
        metrics: [
          {
            label: 'Total Spent',
            value: '₹42,850',
            color: 'var(--finapp-expense)',
            spark: [40, 60, 80],
            icon: 'spent',
            delta: { label: '↓ 8% from last month', tone: 'positive' },
          },
          {
            label: 'Transactions',
            value: '24',
            color: 'var(--finapp-foreground)',
            spark: [50, 70],
            icon: 'transactions',
            subtitle: '18 expenses · 6 income',
          },
        ],
      }),
    );
    expect(html).toContain('↓ 8% from last month');
    expect(html).toContain('data-tone="positive"');
    expect(html).toContain('18 expenses · 6 income');
  });

  it('renders inline checkboxes with disabled group expenses and contextual batch bar', () => {
    const html = renderWithTheme(
      React.createElement(ActivityTransactionList, {
        items: sampleItems,
        loading: false,
        query: '',
        onSelect: () => {},
        selectableIds: new Set(['tx-personal']),
        selectedIds: ['tx-personal'],
        onToggleSelect: () => {},
        onClearSelection: () => {},
        onDeleteSelected: () => {},
      }),
    );
    expect(html).toContain('1 selected');
    expect(html).toContain('Clear selection');
    expect(html).toContain('Delete selected (1)');
    expect(html).toContain('aria-label="Select Third Wave Coffee"');
    expect(html).toContain('aria-label="Burma Burma Dinner cannot be selected"');
    expect(html).toContain('disabled=""');
  });

  it('hides the batch bar when nothing is selected and shows action errors', () => {
    const html = renderWithTheme(
      React.createElement(ActivityTransactionList, {
        items: sampleItems,
        loading: false,
        query: '',
        onSelect: () => {},
        selectableIds: new Set(['tx-personal']),
        selectedIds: [],
        onToggleSelect: () => {},
        onClearSelection: () => {},
        onDeleteSelected: () => {},
        actionError: 'Could not delete transactions.',
      }),
    );
    expect(html).toContain('2 records');
    expect(html).not.toContain('Clear selection');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Could not delete transactions.');
  });

  it('renders only Analytics in ActivityActions without a duplicate Transactions link', () => {
    const html = renderWithTheme(
      React.createElement(ActivityActions, { onOpenAnalytics: () => {} }),
    );
    expect(html).toContain('Analytics');
    expect(html).not.toContain('Transactions');
  });
});
