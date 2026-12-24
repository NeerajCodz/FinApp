import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Heading,
  PageHeader,
  SectionHeader,
  ThemeProvider,
  Typography,
  type HeadingLevel,
} from '@finapp/ui/web';
import { ActivityHeader } from '@finapp/ui/activity';
import {
  AccountFormScreen,
  AccountsIndexView,
  CategoriesOverview,
  CategoryAnalyticsScreen,
  CategoryDetailScreen,
  CategoryFormScreen,
  MetricPair,
  TransactionDetailScreen,
} from '@finapp/ui/finance';

vi.mock('next/navigation', () => ({
  useParams: () => ({ dimension: 'category' }),
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('../../apps/web/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync: () => ({
    userId: 'user-1',
    fetchTransactionRange: vi.fn(),
    isConnected: false,
  }),
}));

vi.mock('../../apps/web/lib/offline/hooks', () => ({
  useLocalRecords: (table: string) => {
    if (table === 'profile') {
      return {
        records: [{ _id: 'prof-1', userId: 'user-1', defaultCurrency: 'INR', timezone: 'UTC' }],
        loading: false,
        error: null,
      };
    }
    if (table === 'category') {
      return {
        records: [{ _id: 'cat-1', userId: 'user-1', name: 'Food & Dining', icon: '🍽️' }],
        loading: false,
        error: null,
      };
    }
    if (table === 'account') {
      return {
        records: [{ _id: 'acc-1', userId: 'user-1', name: 'Primary Bank' }],
        loading: false,
        error: null,
      };
    }
    if (table === 'transaction') {
      return {
        records: [
          {
            _id: 'tx-1',
            userId: 'user-1',
            type: 'expense',
            amountMinor: 125000n,
            currency: 'INR',
            categoryId: 'cat-1',
            accountId: 'acc-1',
            merchant: 'Cafe Mocha',
            title: 'Lunch',
            occurredAt: Date.UTC(2026, 3, 10, 12, 0, 0),
            status: 'posted',
          },
        ],
        loading: false,
        error: null,
      };
    }
    return { records: [], loading: false, error: null };
  },
}));

import AnalyticsBreakdownPage from '../../apps/web/app/(finance)/analytics/breakdown/[dimension]/page';

type ExtractedHeading = {
  level: number;
  text: string;
};

function renderWithTheme(element: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function extractHeadings(markup: string): ExtractedHeading[] {
  const headings: ExtractedHeading[] = [];
  const regex = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markup)) !== null) {
    const level = Number(match[1]);
    const text = match[2]!
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    headings.push({ level, text });
  }
  return headings;
}

function assertValidHeadingOutline(markup: string, routeLabel: string) {
  const headings = extractHeadings(markup);
  const h1s = headings.filter((heading) => heading.level === 1);
  expect(h1s, `${routeLabel}: expected exactly one <h1>`).toHaveLength(1);
  expect(headings[0]!.level, `${routeLabel}: first heading should be <h1>`).toBe(1);

  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i]!;
    expect(current.text.length, `${routeLabel}: heading #${i} should be non-empty`).toBeGreaterThan(
      0,
    );
    expect(
      current.text,
      `${routeLabel}: heading "${current.text}" should not be a bare numeric KPI`,
    ).not.toMatch(/^[₹$€£¥+\-.,\d\s%]+$/);
    if (i > 0) {
      const previous = headings[i - 1]!;
      expect(
        current.level - previous.level,
        `${routeLabel}: skipped heading level from h${previous.level} ("${previous.text}") to h${current.level} ("${current.text}")`,
      ).toBeLessThanOrEqual(1);
    }
  }
  return headings;
}

describe('Typography, Heading, PageHeader, SectionHeader, and MetricPair primitives', () => {
  it('renders Heading with explicit levels 1–6 and decoupled visual variants', () => {
    const levels: HeadingLevel[] = [1, 2, 3, 4, 5, 6];
    for (const level of levels) {
      const markup = renderToStaticMarkup(
        React.createElement(Heading, { level, variant: 'title' }, `Level ${level}`),
      );
      expect(markup).toContain(`<h${level} `);
      expect(markup).toContain('finapp-typography--title');
      expect(markup).toContain(`>Level ${level}</h${level}>`);
    }
  });

  it('renders PageHeader with an h1 title and optional subtitle, leading, and actions', () => {
    const markup = renderToStaticMarkup(
      React.createElement(PageHeader, {
        title: 'Categories',
        subtitle: 'Manage spending groups',
        leading: React.createElement('span', { className: 'lead' }, 'Back'),
        actions: React.createElement('button', { type: 'button' }, 'Add'),
      }),
    );
    expect(markup).toContain('<header class="finapp-page-header"');
    expect(markup).toContain(
      '<h1 class="finapp-typography finapp-typography--title">Categories</h1>',
    );
    expect(markup).toContain('Manage spending groups');
    expect(markup).toContain('>Back</span>');
    expect(markup).toContain('>Add</button>');
  });

  it('renders Typography variant="metric" as a <p> element with metric class', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Typography, { variant: 'metric' }, '42'),
    );
    expect(markup).toMatch(/^<p\b[^>]*class="[^"]*finapp-typography--metric[^"]*"[^>]*>42<\/p>$/);
  });

  it('renders SectionHeader as h2 by default and supports custom heading levels', () => {
    const defaultMarkup = renderToStaticMarkup(
      React.createElement(SectionHeader, { title: 'Recent activity' }),
    );
    expect(defaultMarkup).toContain('<h2 class="finapp-typography finapp-typography--heading">');
    const level3Markup = renderToStaticMarkup(
      React.createElement(SectionHeader, { title: 'Details', level: 3 }),
    );
    expect(level3Markup).toContain('<h3 class="finapp-typography finapp-typography--heading">');
  });

  it('renders MetricPair values as <p> elements instead of heading elements', () => {
    const markup = renderToStaticMarkup(
      React.createElement(MetricPair, {
        left: { label: 'Income', value: '₹1.2L' },
        right: { label: 'Saved', value: '₹38k' },
      }),
    );
    expect(extractHeadings(markup)).toEqual([]);
    expect(markup).toContain('<p class="finapp-typography finapp-typography--metric">₹1.2L</p>');
    expect(markup).toContain('<p class="finapp-typography finapp-typography--metric">₹38k</p>');
  });
});

describe('finance route heading outlines (11 routes)', () => {
  const now = Date.now();

  it('1. /activity (ActivityHeader)', () => {
    const markup = renderWithTheme(
      React.createElement(ActivityHeader, {
        query: '',
        onQueryChange: vi.fn(),
        onClearQuery: vi.fn(),
        onOpenAnalytics: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/activity');
    expect(headings).toEqual([{ level: 1, text: 'Activity' }]);
  });

  it('2. /categories (CategoriesOverview)', () => {
    const markup = renderWithTheme(
      React.createElement(CategoriesOverview, {
        defaultCurrency: 'INR',
        items: [
          {
            id: 'cat-1',
            name: 'Food',
            kind: 'expense',
            currency: 'INR',
            monthSpentMinor: 50000n,
            monthReceivedMinor: 0n,
            recentSpendMinor: 50000n,
            monthlyLimitMinor: 100000n,
            transactionCount: 3,
            lastActivityAt: now,
          },
        ],
        onOpenCategory: vi.fn(),
        onAddCategory: vi.fn(),
        onOpenAnalytics: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/categories');
    expect(headings).toEqual([
      { level: 1, text: 'Categories' },
      { level: 2, text: 'Your categories' },
    ]);
  });

  it('3. /category/[id] (CategoryDetailScreen)', () => {
    const markup = renderWithTheme(
      React.createElement(CategoryDetailScreen, {
        category: {
          id: 'cat-1',
          name: 'Groceries',
          kind: 'expense',
          updatedAt: now,
        },
        profile: { timezone: 'UTC' },
        currency: 'INR',
        isDefaultExpense: false,
        isDefaultIncome: false,
        transactions: [
          {
            id: 'tx-1',
            title: 'Supermarket',
            merchant: 'FreshMart',
            account: 'Primary Bank',
            type: 'expense',
            amountMinor: 25000n,
            currency: 'INR',
            occurredAt: now,
            status: 'posted',
          },
        ],
        limitValue: '',
        pending: false,
        confirmingArchive: false,
        onBack: vi.fn(),
        onEditName: vi.fn(),
        onIconChange: vi.fn(),
        onAddTransaction: vi.fn(),
        onOpenTransaction: vi.fn(),
        onLimitChange: vi.fn(),
        onSaveLimit: vi.fn(),
        onClearLimit: vi.fn(),
        onToggleDefault: vi.fn(),
        onRequestArchive: vi.fn(),
        onConfirmArchive: vi.fn(),
        onCancelArchive: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/category/[id]');
    expect(headings).toEqual([
      { level: 1, text: 'Groceries' },
      { level: 2, text: 'Category analytics' },
      { level: 2, text: 'Limit usage' },
      { level: 2, text: 'Category details' },
      { level: 2, text: 'Top merchants' },
      { level: 2, text: 'Recent transactions' },
    ]);
  });

  it('4. /categories/new (CategoryFormScreen create)', () => {
    const markup = renderWithTheme(
      React.createElement(CategoryFormScreen, {
        mode: 'create',
        name: '',
        kind: 'expense',
        onNameChange: vi.fn(),
        onIconChange: vi.fn(),
        onKindChange: vi.fn(),
        onColorChange: vi.fn(),
        onSubmit: vi.fn(),
        onBack: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/categories/new');
    expect(headings).toEqual([{ level: 1, text: 'New category' }]);
  });

  it('5. /category/[id]/edit (CategoryFormScreen edit)', () => {
    const markup = renderWithTheme(
      React.createElement(CategoryFormScreen, {
        mode: 'edit',
        name: 'Groceries',
        kind: 'expense',
        onNameChange: vi.fn(),
        onIconChange: vi.fn(),
        onKindChange: vi.fn(),
        onColorChange: vi.fn(),
        onSubmit: vi.fn(),
        onBack: vi.fn(),
        onOpenAnalytics: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/category/[id]/edit');
    expect(headings).toEqual([
      { level: 1, text: 'Edit Category' },
      { level: 2, text: 'Category details' },
      { level: 2, text: 'Limit usage' },
      { level: 2, text: 'Category analytics' },
      { level: 2, text: 'Category settings' },
      { level: 2, text: 'Recent transactions' },
      { level: 2, text: 'No posted transactions yet' },
    ]);
  });

  it('6. /categories/analytics (CategoryAnalyticsScreen)', () => {
    const markup = renderWithTheme(
      React.createElement(CategoryAnalyticsScreen, {
        defaultCurrency: 'INR',
        categories: [{ id: 'cat-1', name: 'Food', kind: 'expense', currency: 'INR' }],
        accounts: [{ id: 'acc-1', name: 'Primary Bank' }],
        transactions: [
          {
            id: 'tx-1',
            title: 'Groceries',
            type: 'expense',
            amountMinor: 35000n,
            currency: 'INR',
            occurredAt: now,
            categoryId: 'cat-1',
            accountId: 'acc-1',
            status: 'posted',
          },
        ],
        onOpenCategory: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/categories/analytics');
    expect(headings[0]).toEqual({ level: 1, text: 'Category analytics' });
    expect(headings.slice(1).every((h) => h.level === 2)).toBe(true);
  });

  it('7. /accounts/new (AccountFormScreen create)', () => {
    const markup = renderWithTheme(
      React.createElement(AccountFormScreen, {
        mode: 'create',
        title: 'New account',
        subtitle: 'Create an account to track balances and transactions.',
        submitLabel: 'Create account',
        currencies: ['INR', 'USD'],
        value: {
          name: '',
          type: 'bank',
          customType: '',
          currency: 'INR',
          openingBalance: '',
          isIncludedInTotal: true,
          color: '#7cd947',
          icon: 'landmark',
        },
        onChange: vi.fn(),
        onSubmit: vi.fn(),
        onBack: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/accounts/new');
    expect(headings).toEqual([
      { level: 1, text: 'New account' },
      { level: 2, text: 'About account types' },
    ]);
  });

  it('8. /account/[id]/edit (AccountFormScreen edit)', () => {
    const markup = renderWithTheme(
      React.createElement(AccountFormScreen, {
        mode: 'edit',
        title: 'Primary Bank',
        subtitle: 'Update details and settings for this account.',
        submitLabel: 'Save changes',
        currencies: ['INR', 'USD'],
        value: {
          name: 'Primary Bank',
          type: 'bank',
          customType: '',
          currency: 'INR',
          openingBalance: '1000',
          isIncludedInTotal: true,
          color: '#7cd947',
          icon: 'landmark',
        },
        onChange: vi.fn(),
        onSubmit: vi.fn(),
        onBack: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/account/[id]/edit');
    expect(headings).toEqual([
      { level: 1, text: 'Primary Bank' },
      { level: 2, text: 'Basic information' },
      { level: 2, text: 'Account icon' },
      { level: 2, text: 'Settings' },
      { level: 2, text: 'Metadata' },
      { level: 2, text: 'Recent transactions' },
      { level: 2, text: 'No posted transactions yet' },
    ]);
  });

  it('9. /analytics/breakdown/[dimension] (AnalyticsBreakdownPage)', () => {
    const originalUseState = React.useState;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial?: unknown) => {
      if (initial === null) {
        return [
          {
            dimension: 'category',
            key: 'cat-1',
            period: 'month',
            startAt: String(Date.UTC(2026, 3, 1, 0, 0, 0)),
            endAt: String(Date.UTC(2026, 4, 1, 0, 0, 0)),
            currency: 'INR',
            account: 'all',
            category: 'all',
            type: 'all',
          },
          vi.fn(),
        ];
      }
      return originalUseState(initial as never);
    }) as typeof React.useState);

    try {
      const markup = renderWithTheme(React.createElement(AnalyticsBreakdownPage));
      const headings = assertValidHeadingOutline(markup, '/analytics/breakdown/[dimension]');
      expect(headings).toEqual([
        { level: 1, text: 'Category' },
        { level: 2, text: 'Food & Dining' },
      ]);
      expect(markup).toContain('finapp-typography--metric');
      expect(markup).not.toMatch(/<h[1-6][^>]*>₹/);
    } finally {
      useStateSpy.mockRestore();
    }
  });

  it('10. /transaction/[id] (TransactionDetailScreen)', () => {
    const markup = renderWithTheme(
      React.createElement(TransactionDetailScreen, {
        title: 'Cafe Mocha',
        amountMinor: 45000n,
        currency: 'INR',
        type: 'expense',
        semanticType: 'expense',
        date: 'Apr 15, 2026',
        category: 'Food',
        account: 'Primary Bank',
        note: 'Client catch-up coffee',
        relatedTransactions: [
          {
            id: 'tx-2',
            title: 'Morning Espresso',
            category: 'Food',
            account: 'Primary Bank',
            amountMinor: 20000n,
            currency: 'INR',
            type: 'expense',
            date: 'Apr 14, 2026',
          },
        ],
        onBack: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/transaction/[id]');
    expect(headings).toEqual([
      { level: 1, text: 'Cafe Mocha' },
      { level: 2, text: 'Transaction notes' },
      { level: 2, text: 'Transaction metadata' },
      { level: 2, text: 'Related transactions' },
    ]);
  });

  it('11. /accounts (AccountsIndexView)', () => {
    const markup = renderWithTheme(
      React.createElement(AccountsIndexView, {
        loading: false,
        accounts: [
          {
            id: 'acc-1',
            name: 'Primary Bank',
            type: 'bank',
            currency: 'INR',
            balanceMinor: 500000n,
            isIncludedInTotal: true,
          },
          {
            id: 'acc-2',
            name: 'Emergency Vault',
            type: 'cash',
            currency: 'INR',
            balanceMinor: 100000n,
            isIncludedInTotal: false,
          },
        ],
        totals: [{ currency: 'INR', amountMinor: 500000n }],
        onOpenAccount: vi.fn(),
        onAddAccount: vi.fn(),
        onRetry: vi.fn(),
      }),
    );
    const headings = assertValidHeadingOutline(markup, '/accounts');
    expect(headings).toEqual([
      { level: 1, text: 'Accounts' },
      { level: 2, text: 'Your accounts' },
    ]);
    expect(markup).toMatch(/<p\b[^>]*finapp-typography--metric[^>]*>2<\/p>/);
    expect(markup).toMatch(/<p\b[^>]*finapp-typography--metric[^>]*>1<\/p>/);

    const emptyTotalsMarkup = renderWithTheme(
      React.createElement(AccountsIndexView, {
        loading: false,
        accounts: [],
        totals: [],
        onOpenAccount: vi.fn(),
        onAddAccount: vi.fn(),
        onRetry: vi.fn(),
      }),
    );
    assertValidHeadingOutline(emptyTotalsMarkup, '/accounts (empty)');
    expect(emptyTotalsMarkup).toMatch(/<p\b[^>]*>No included balance<\/p>/);
  });
});
