import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ColumnChart, DonutChart, Heatmap, LineChart, Meter } from '@finapp/ui/charts';
import { EntityActivityTable } from '../../../packages/ui/src/finance/web/EntityActivityTable';
import { Bar, ContributionTable } from '../../../packages/ui/src/finance/web/GoalsParts';
import { HomeCategoryLimits } from '../../../packages/ui/src/home/web/HomeCategoryLimits';
import {
  AccessibleTable,
  DataTable,
  Progress,
  Table,
  TableHead,
  TableHeaderCell,
  ThemeProvider,
} from '@finapp/ui/web';

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

// Compile-time type checks ensuring accessible names are required by TypeScript.
function _typeCheckAccessibleNameRequirements() {
  // @ts-expect-error Bar requires label, aria-label, or aria-labelledby
  React.createElement(Bar, { value: 50 });
  // @ts-expect-error Progress requires label, aria-label, or aria-labelledby
  React.createElement(Progress, { value: 50 });
  // @ts-expect-error Meter requires label when decorative is not true
  React.createElement(Meter, { value: 50, max: 100 });
  // @ts-expect-error Meter requires label when decorative is false
  React.createElement(Meter, { value: 50, max: 100, decorative: false });
  // @ts-expect-error Table requires a caption
  React.createElement(Table, { columns: [{ key: 'name', header: 'Name' }], rows: [{ name: 'A' }] });
  const TypedDataTable = DataTable<{ id: string; title: string }>;
  // @ts-expect-error DataTable requires a caption
  React.createElement(TypedDataTable, {
    columns: [{ key: 'title', header: 'Title' }],
    rows: [{ id: '1', title: 'Coffee' }],
  });
  // @ts-expect-error AccessibleTable requires a caption
  React.createElement(AccessibleTable, { children: null });
  // @ts-expect-error TableHeaderCell requires non-empty children
  React.createElement(TableHeaderCell, {});

  // Valid invocations
  React.createElement(Bar, { value: 50, label: 'Emergency fund progress' });
  React.createElement(Bar, { value: 50, 'aria-label': 'Emergency fund progress' });
  React.createElement(Bar, { value: 50, 'aria-labelledby': 'goal-heading' });
  React.createElement(Progress, { value: 50, label: 'Onboarding progress' });
  React.createElement(Progress, { value: 50, 'aria-label': 'Onboarding progress' });
  React.createElement(Progress, { value: 50, 'aria-labelledby': 'progress-heading' });
  React.createElement(Meter, { value: 50, max: 100, label: 'Dining budget' });
  React.createElement(Meter, { value: 50, max: 100, decorative: true });
  React.createElement(Table, {
    caption: 'Accounts',
    columns: [{ key: 'name', header: 'Name' }],
    rows: [{ name: 'Checking' }],
  });
  React.createElement(TypedDataTable, {
    caption: 'Transactions',
    captionHidden: true,
    columns: [
      { key: 'title', header: 'Title', sortable: true },
      { key: 'id', header: 'Actions', headerHidden: true },
    ],
    rows: [{ id: '1', title: 'Coffee' }],
  });
  React.createElement(AccessibleTable, {
    caption: 'Staff members',
    captionHidden: true,
    children: React.createElement(
      TableHead,
      null,
      React.createElement('tr', null, React.createElement(TableHeaderCell, { children: 'Member' })),
    ),
  });
}
void _typeCheckAccessibleNameRequirements;

describe('chart, progressbar, and meter accessibility primitives', () => {
  it('renders a visually hidden semantic DataTable and keyboard focus on legend-free DonutChart', () => {
    const html = renderWithTheme(
      React.createElement(DonutChart, {
        caption: 'Goal allocation',
        legend: false,
        onSelect: () => {},
        items: [
          { id: '1', label: 'Emergency fund', value: 60, display: '₹60,000' },
          { id: '2', label: 'Japan trip', value: 40, display: '₹40,000' },
        ],
      }),
    );

    expect(html).toContain('<svg');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="status"');
    expect(html).toContain('<caption>Goal allocation</caption>');
    expect(html).toContain('<th scope="col">Category</th>');
    expect(html).toContain('<th scope="col">Value</th>');
    expect(html).toContain('<th scope="col">Share</th>');
    expect(html).toContain('<th scope="row">Emergency fund</th>');
    expect(html).toContain('<td>₹60,000</td>');
    expect(html).toContain('<td>60%</td>');
    expect(html).toContain('<th scope="row">Japan trip</th>');
  });

  it('renders a visually hidden semantic DataTable and keyboard focus on Heatmap', () => {
    const html = renderWithTheme(
      React.createElement(Heatmap, {
        caption: 'Weekly spending',
        columns: ['9a', '12p'],
        rows: [
          { label: 'Mon', values: [120, 450] },
          { label: 'Tue', values: [0, 300] },
        ],
        format: (value: number) => `₹${value}`,
        onSelect: () => {},
      }),
    );

    expect(html).toContain('tabindex="0"');
    expect(html).toContain('<caption>Weekly spending</caption>');
    expect(html).toContain('<th scope="col">Row</th>');
    expect(html).toContain('<th scope="col">9a</th>');
    expect(html).toContain('<th scope="col">12p</th>');
    expect(html).toContain('<th scope="row">Mon</th>');
    expect(html).toContain('<td>₹120</td>');
    expect(html).toContain('<td>₹450</td>');
    expect(html).toContain('<th scope="row">Tue</th>');
    expect(html).toContain('<td>₹0</td>');
    expect(html).toContain('<td>₹300</td>');
  });

  it('renders focusable SVG and DataTable on LineChart and ColumnChart', () => {
    const lineHtml = renderWithTheme(
      React.createElement(LineChart, {
        caption: 'Net worth',
        labels: ['Jan', 'Feb'],
        series: [{ id: 's1', label: 'Balance', values: [1000, 1500] }],
        onSelect: () => {},
      }),
    );
    expect(lineHtml).toContain('tabindex="0"');
    expect(lineHtml).toContain('<caption>Net worth</caption>');

    const columnHtml = renderWithTheme(
      React.createElement(ColumnChart, {
        caption: 'Cash flow',
        labels: ['Jan', 'Feb'],
        series: [{ id: 'income', label: 'Income', values: [5000, 6000] }],
        onSelect: () => {},
      }),
    );
    expect(columnHtml).toContain('tabindex="0"');
    expect(columnHtml).toContain('<caption>Cash flow</caption>');
  });

  it('renders accessible names on Bar and Progress', () => {
    const barByLabel = renderWithTheme(
      React.createElement(Bar, { value: 42, label: 'Emergency fund progress' }),
    );
    expect(barByLabel).toContain('role="progressbar"');
    expect(barByLabel).toContain('aria-label="Emergency fund progress"');
    expect(barByLabel).toContain('aria-valuenow="42"');

    const barById = renderWithTheme(
      React.createElement(Bar, { value: 75, 'aria-labelledby': 'goal-1-title' }),
    );
    expect(barById).toContain('aria-labelledby="goal-1-title"');
    expect(barById).not.toContain('aria-label=');

    const progressByLabel = renderWithTheme(
      React.createElement(Progress, { value: 65, label: 'Laptop goal' }),
    );
    expect(progressByLabel).toContain('role="progressbar"');
    expect(progressByLabel).toContain('aria-label="Laptop goal"');

    const progressById = renderWithTheme(
      React.createElement(Progress, { value: 65, 'aria-labelledby': 'prog-title' }),
    );
    expect(progressById).toContain('aria-labelledby="prog-title"');
    expect(progressById).not.toContain('aria-label=');
  });

  it('supports standalone labeled Meter and decorative Meter without nested role="meter"', () => {
    const standalone = renderWithTheme(
      React.createElement(Meter, { value: 8400, max: 10000, label: 'Dining budget' }),
    );
    expect(standalone).toContain('role="meter"');
    expect(standalone).toContain('aria-label="Dining budget"');

    const decorative = renderWithTheme(
      React.createElement(Meter, { value: 8400, max: 10000, decorative: true, thin: true }),
    );
    expect(decorative).not.toContain('role="meter"');
    expect(decorative).toContain('aria-hidden="true"');

    const homeLimits = renderWithTheme(
      React.createElement(HomeCategoryLimits, {
        currency: 'INR',
        onOpenCategory: () => {},
        onSeeAllCategories: () => {},
        data: {
          headline: {
            netWorthMinor: 0n,
            monthlySpentMinor: 0n,
            monthlyIncomeMinor: 0n,
            deltaMinor: 0n,
            currency: 'INR',
          },
          cashFlow: [],
          categories: [],
          categoryLimits: [
            {
              id: 'cat-1',
              name: 'Dining',
              icon: '🍜',
              spentMinor: 840000n,
              limitMinor: 1000000n,
              alertPercent: 80,
              currency: 'INR',
            },
          ],
          recent: [],
          upcoming: [],
          goals: [],
          groups: [],
        } as never,
      }),
    );
    expect(homeLimits).toContain('<button');
    expect(homeLimits).toContain('Dining');
    expect(homeLimits).not.toContain('role="meter"');
  });
});

describe('table accessibility primitives', () => {
  it('renders Table with caption, caption-linked scroll region, scope="col", and hidden action header', () => {
    const html = renderWithTheme(
      React.createElement(Table, {
        caption: 'Account balances',
        columns: [
          { key: 'name', header: 'Account' },
          { key: 'id', header: 'Actions', headerHidden: true, render: () => 'Edit' },
        ],
        rows: [{ id: '1', name: 'Checking' }],
      }),
    );

    const captionIdMatch = html.match(/<caption id="([^"]+)"/);
    expect(captionIdMatch).not.toBeNull();
    const captionId = captionIdMatch![1];
    expect(html).toContain(`role="region" aria-labelledby="${captionId}"`);
    expect(html).not.toContain('aria-label="Table"');
    expect(html).toContain('>Account balances</caption>');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<span class="finapp-sr-only">Actions</span></th>');
  });

  it('renders DataTable with captionHidden, caption-linked scroll region, and hidden action header', () => {
    const TypedDataTable = DataTable<{ id: string; title: string }>;
    const html = renderWithTheme(
      React.createElement(TypedDataTable, {
        caption: 'Recent transactions',
        captionHidden: true,
        columns: [
          { key: 'title', header: 'Title', sortable: true },
          { key: 'id', header: 'Actions', headerHidden: true, render: () => 'Open' },
        ],
        rows: [{ id: '1', title: 'Groceries' }],
      }),
    );

    const captionIdMatch = html.match(/<caption id="([^"]+)" class="finapp-sr-only"/);
    expect(captionIdMatch).not.toBeNull();
    const captionId = captionIdMatch![1];
    expect(html).toContain(`role="region" aria-labelledby="${captionId}"`);
    expect(html).not.toContain('aria-label="Data table"');
    expect(html).toContain('>Recent transactions</caption>');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<span class="finapp-sr-only">Actions</span></th>');
  });

  it('renders AccessibleTable with caption, scope="col" defaults, and visually hidden headers', () => {
    const html = renderWithTheme(
      React.createElement(AccessibleTable, {
        caption: 'Staff members',
        captionHidden: true,
        className: 'admin-table',
        children: [
          React.createElement(
            TableHead,
            { key: 'head' },
            React.createElement(
              'tr',
              null,
              React.createElement(TableHeaderCell, { children: 'Member' }),
              React.createElement(TableHeaderCell, { visuallyHidden: true, children: 'Actions' }),
            ),
          ),
          React.createElement(
            'tbody',
            { key: 'body' },
            React.createElement(
              'tr',
              null,
              React.createElement('td', null, 'Ada Lovelace'),
              React.createElement('td', null, 'Remove'),
            ),
          ),
        ],
      }),
    );

    const captionIdMatch = html.match(/<caption id="([^"]+)" class="finapp-sr-only"/);
    expect(captionIdMatch).not.toBeNull();
    expect(html).toContain(`role="region" aria-labelledby="${captionIdMatch![1]}"`);
    expect(html).toContain('>Staff members</caption>');
    expect(html).toContain('<th scope="col">Member</th>');
    expect(html).toContain('<th scope="col"><span class="finapp-sr-only">Actions</span></th>');
  });

  it('renders semantic captions and headers on migrated finance tables', () => {
    const activityHtml = renderWithTheme(
      React.createElement(EntityActivityTable, {
        rows: [
          {
            id: 'tx-1',
            title: 'Coffee',
            category: 'Dining',
            account: 'Checking',
            date: '2026-05-01',
            amountMinor: 450n,
            currency: 'USD',
            type: 'expense',
          },
        ],
        onOpen: () => {},
      }),
    );

    expect(activityHtml).toContain('class="finapp-sr-only">Recent activity</caption>');
    expect(activityHtml).toContain('<th scope="col">Description</th>');
    expect(activityHtml).toContain(
      '<th scope="col"><span class="finapp-sr-only">Actions</span></th>',
    );

    const contributionHtml = renderWithTheme(
      React.createElement(ContributionTable, {
        history: [{ id: 'c-1', occurredAt: Date.UTC(2026, 4, 1), amount: 10000n }],
        currency: 'USD',
      }),
    );

    expect(contributionHtml).toContain('class="finapp-sr-only">Goal contributions</caption>');
    expect(contributionHtml).toContain('<th scope="col">Date</th>');
    expect(contributionHtml).toContain('<th scope="col">Source / Account</th>');
    expect(contributionHtml).toContain('<th scope="col">Amount</th>');
  });
});
