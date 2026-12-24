import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeDashboard, buildHomeDashboard } from '../../packages/ui/src/home/web';
import { ActivityFilters } from '../../packages/ui/src/activity/web/ActivityFilters';
import { TransactionsScreen } from '../../packages/ui/src/finance/web/TransactionsScreen';

const noop = () => {};
const now = Date.UTC(2026, 11, 13, 12);

const emptyHomeData = buildHomeDashboard({
  now,
  startAt: now - 30 * 86_400_000,
  endAt: now + 1,
  currency: 'USD',
  accounts: [],
  transactions: [],
  categories: [],
  groups: [],
  groupMembers: [],
  recurringRules: [],
  goals: [],
  goalContributions: [],
});

describe('multi-currency UI visibility across Home, Activity, and Transactions', () => {
  it('hides currency controls for single-currency users on Home, Activity, and Transactions', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeDashboard, {
        data: emptyHomeData,
        accounts: [{ id: 'a1', name: 'Checking', currency: 'INR' }],
        selectedAccountId: '',
        search: '',
        dateLabel: 'Dec 1 – Dec 31',
        currency: 'INR',
        currencies: ['INR'],
        onCurrencyChange: noop,
        otherCurrencyAccounts: [],
        onSearchChange: noop,
        onAccountChange: noop,
        onChooseDate: noop,
        onOpenTransaction: noop,
        onSeeAllTransactions: noop,
        onOpenCategory: noop,
        onSeeAllCategories: noop,
        onSeeAllBills: noop,
      }),
    );
    expect(homeHtml).not.toContain('Currency switcher');
    expect(homeHtml).not.toContain('also available');
    expect(homeHtml).toContain('All accounts');

    const activityHtml = renderToStaticMarkup(
      React.createElement(ActivityFilters, {
        rangeLabel: 'Dec 1 – Dec 31',
        rangeStartDate: '2026-12-01',
        rangeEndDate: '2026-12-31',
        presets: [{ value: 'period:month', label: 'Month' }],
        period: 'period:month',
        onPresetSelect: noop,
        onRangeApply: noop,
        filters: [{ value: 'All', label: 'All' }],
        filter: 'All',
        onFilterChange: noop,
        accounts: [{ id: 'a1', label: 'Checking' }],
        account: 'all',
        onAccountChange: noop,
        categories: [],
        category: 'all',
        onCategoryChange: noop,
        currencies: ['INR'],
        currency: 'INR',
        onCurrencyChange: noop,
      }),
    );
    expect(activityHtml).not.toContain('activity-currency-switch');

    const transactionsHtml = renderToStaticMarkup(
      React.createElement(TransactionsScreen, {
        items: [],
        query: '',
        month: '2026-12',
        typeFilter: 'all',
        currency: 'INR',
        currencies: ['INR'],
        currencyScope: 'INR',
        onCurrencyChange: noop,
        totalExpense: 0n,
        totalIncome: 0n,
        transactionCount: 0,
        expenseCount: 0,
        incomeCount: 0,
        onQueryChange: noop,
        onMonthChange: noop,
        onTypeFilterChange: noop,
        onSelect: noop,
        onCreate: noop,
      }),
    );
    expect(transactionsHtml).not.toContain('Currency switcher');
    expect(transactionsHtml).not.toContain('Totals stay separate');
  });

  it('renders currency switcher and scope notices for multi-currency users', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeDashboard, {
        data: emptyHomeData,
        accounts: [{ id: 'usd-1', name: 'Travel Card', currency: 'USD' }],
        selectedAccountId: '',
        search: '',
        dateLabel: 'Dec 1 – Dec 31',
        currency: 'USD',
        currencies: ['INR', 'USD'],
        onCurrencyChange: noop,
        otherCurrencyAccounts: [{ currency: 'INR', count: 2 }],
        onSearchChange: noop,
        onAccountChange: noop,
        onChooseDate: noop,
        onOpenTransaction: noop,
        onSeeAllTransactions: noop,
        onOpenCategory: noop,
        onSeeAllCategories: noop,
        onSeeAllBills: noop,
      }),
    );
    expect(homeHtml).toContain('Currency switcher');
    expect(homeHtml).toContain('All USD accounts');
    expect(homeHtml).toContain('Showing USD accounts and activity. 2 INR accounts also available.');
    expect(homeHtml).toContain('Switch to INR');

    const activityHtml = renderToStaticMarkup(
      React.createElement(ActivityFilters, {
        rangeLabel: 'Dec 1 – Dec 31',
        rangeStartDate: '2026-12-01',
        rangeEndDate: '2026-12-31',
        presets: [{ value: 'period:month', label: 'Month' }],
        period: 'period:month',
        onPresetSelect: noop,
        onRangeApply: noop,
        filters: [{ value: 'All', label: 'All' }],
        filter: 'All',
        onFilterChange: noop,
        accounts: [
          { id: 'a1', label: 'HDFC (INR)' },
          { id: 'a2', label: 'Travel Card (USD)' },
        ],
        account: 'all',
        onAccountChange: noop,
        categories: [],
        category: 'all',
        onCategoryChange: noop,
        currencies: ['INR', 'USD'],
        currency: 'USD',
        onCurrencyChange: noop,
      }),
    );
    expect(activityHtml).toContain('activity-currency-switch');
    expect(activityHtml).toContain('INR');
    expect(activityHtml).toContain('USD');

    const transactionsAllHtml = renderToStaticMarkup(
      React.createElement(TransactionsScreen, {
        items: [],
        query: '',
        month: '2026-12',
        typeFilter: 'all',
        currency: 'USD',
        currencies: ['INR', 'USD'],
        currencyScope: 'ALL',
        currencyNote:
          'Totals stay separate across currencies. Select a currency to view monthly totals.',
        onCurrencyChange: noop,
        totalExpense: 0n,
        totalIncome: 0n,
        transactionCount: 4,
        expenseCount: 3,
        incomeCount: 1,
        onQueryChange: noop,
        onMonthChange: noop,
        onTypeFilterChange: noop,
        onSelect: noop,
        onCreate: noop,
      }),
    );
    expect(transactionsAllHtml).toContain('Currency switcher');
    expect(transactionsAllHtml).toContain('Totals stay separate across currencies.');
    expect(transactionsAllHtml).toContain('Totals stay separate');
  });
});
