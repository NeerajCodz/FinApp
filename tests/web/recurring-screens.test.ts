import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecurringDetailView, RecurringIndexView } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';

function renderWithTheme(element: React.ReactNode) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

const accounts = [{ id: 'acc-1', name: 'Main Checking', currency: 'USD' }];
const categories = [
  { id: 'cat-housing', name: 'Housing', icon: 'home', kind: 'expense' as const },
  { id: 'cat-salary', name: 'Salary', icon: 'briefcase', kind: 'income' as const },
];

const expenseRule = {
  id: 'rule-rent',
  name: 'Apartment Rent',
  frequency: 'monthly' as const,
  interval: 1,
  nextOccurrence: Date.UTC(2027, 4, 1, 12, 0, 0),
  enabled: true,
  template: {
    type: 'expense' as const,
    accountId: 'acc-1',
    categoryId: 'cat-housing',
    amountMinor: 185000n,
    currency: 'USD',
    note: 'Pay via ACH transfer',
  },
};

const incomeRule = {
  id: 'rule-salary',
  name: 'Monthly Salary',
  frequency: 'monthly' as const,
  interval: 1,
  nextOccurrence: Date.UTC(2027, 4, 5, 12, 0, 0),
  enabled: true,
  template: {
    type: 'income' as const,
    accountId: 'acc-1',
    categoryId: 'cat-salary',
    amountMinor: 500000n,
    currency: 'USD',
  },
};

describe('web RecurringScreens', () => {
  it('renders resolved categories and income summary in RecurringIndexView', () => {
    const markup = renderWithTheme(
      React.createElement(RecurringIndexView, {
        rules: [expenseRule, incomeRule],
        accounts,
        categories,
        loading: false,
        connected: true,
        pending: false,
        onOpen: () => {},
        onAddAccount: () => {},
        onToggle: () => {},
        onCreate: async () => true,
      }),
    );

    expect(markup).toContain('Apartment Rent');
    expect(markup).toContain('Monthly Salary');
    expect(markup).toContain('Housing');
    expect(markup).toContain('Salary');
    expect(markup).toContain('Monthly income');
    expect(markup).not.toContain('Unassigned');
  });

  it('renders Record payment, Edit reminder, resolved category, and Transaction history in RecurringDetailView', () => {
    const markup = renderWithTheme(
      React.createElement(RecurringDetailView, {
        rule: expenseRule,
        accounts,
        categories,
        transactions: [
          {
            id: 'tx-1',
            title: 'Apartment Rent',
            type: 'expense',
            amountMinor: 185000n,
            currency: 'USD',
            accountId: 'acc-1',
            categoryId: 'cat-housing',
            recurringRuleId: 'rule-rent',
            occurredAt: Date.UTC(2027, 3, 1, 12, 0, 0),
            status: 'posted',
          },
        ],
        loading: false,
        connected: true,
        pending: false,
        onBack: () => {},
        onToggle: () => {},
        onRemove: () => {},
        onUpdate: async () => true,
        onRecord: async () => true,
        onOpenTransaction: () => {},
      }),
    );

    expect(markup).toContain('Back to Recurring');
    expect(markup).toContain('Record payment');
    expect(markup).toContain('Edit reminder');
    expect(markup).toContain('Pause reminder');
    expect(markup).toContain('Recurring details');
    expect(markup).toContain('Next reminders');
    expect(markup).toContain('Transaction history');
    expect(markup).toContain('Housing');
    expect(markup).toContain('Main Checking');
    expect(markup).toContain('Recorded');
  });

  it('renders Record income action label for income recurring rules', () => {
    const markup = renderWithTheme(
      React.createElement(RecurringDetailView, {
        rule: incomeRule,
        accounts,
        categories,
        transactions: [],
        loading: false,
        connected: true,
        pending: false,
        onBack: () => {},
        onToggle: () => {},
        onRemove: () => {},
        onUpdate: async () => true,
        onRecord: async () => true,
      }),
    );

    expect(markup).toContain('Record income');
    expect(markup).toContain('Salary');
    expect(markup).toContain('No recorded transactions linked to this reminder yet.');
  });
});
