import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GoalDetailScreen, GoalsOverviewScreen } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';

function renderWithTheme(element: React.ReactNode) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

describe('web GoalDetailScreen and GoalsOverviewScreen', () => {
  it('renders contribution account labels, inline Edit/Remove actions, and Weekly reminder label', () => {
    const markup = renderWithTheme(
      React.createElement(GoalDetailScreen, {
        goal: {
          id: 'g1',
          name: 'Emergency Fund',
          notes: 'Six months of living expenses',
          saved: 34000000n,
          target: 50000000n,
          currency: 'INR',
          percent: 68,
          completed: false,
          accountId: 'acc-hdfc',
          reminderFrequency: 'weekly',
          priority: 'high',
          goalType: 'Emergency Fund',
        },
        available: true,
        history: [
          { id: 'c1', occurredAt: Date.UTC(2026, 11, 12), amount: 2500000n, accountId: 'acc-hdfc' },
          { id: 'c2', occurredAt: Date.UTC(2026, 10, 2), amount: 2000000n },
        ],
        accounts: [
          { id: 'acc-hdfc', name: 'HDFC Savings' },
          { id: 'acc-icici', name: 'ICICI Salary' },
        ],
        accountOptions: [
          { id: 'acc-hdfc', name: 'HDFC Savings' },
          { id: 'acc-icici', name: 'ICICI Salary' },
        ],
        loading: false,
        saving: false,
        onContribute: () => true,
        onUpdateContribution: () => true,
        onRemoveContribution: () => true,
        onIconChange: () => {},
        onEdit: () => {},
        onAnalytics: () => {},
        onRetry: () => {},
      }),
    );

    expect(markup).toContain('HDFC Savings');
    expect(markup).toContain('Manual contribution');
    expect(markup).toContain('>Edit<');
    expect(markup).toContain('>Remove<');
    expect(markup).toContain('Weekly reminder');
    expect(markup).toContain('2 entries');
  });

  it('formats Weekly reminder, Monthly reminder, and No reminder cleanly in GoalsOverviewScreen', () => {
    const markup = renderWithTheme(
      React.createElement(GoalsOverviewScreen, {
        goals: [
          {
            id: 'g1',
            name: 'Emergency Fund',
            saved: 100000n,
            target: 500000n,
            currency: 'INR',
            percent: 20,
            completed: false,
            monthlyContributionMinor: 25000n,
            reminderFrequency: 'weekly',
          },
          {
            id: 'g2',
            name: 'Laptop',
            saved: 50000n,
            target: 150000n,
            currency: 'INR',
            percent: 33,
            completed: false,
            monthlyContributionMinor: 15000n,
            reminderFrequency: 'monthly',
          },
          {
            id: 'g3',
            name: 'Holiday',
            saved: 10000n,
            target: 80000n,
            currency: 'INR',
            percent: 12,
            completed: false,
            monthlyContributionMinor: 5000n,
            reminderFrequency: 'none',
          },
        ],
        totalSaved: 160000n,
        currencyCount: 1,
        loading: false,
        connected: true,
        defaultCurrency: 'INR',
        onAdd: () => {},
        onOpen: () => {},
        onRetry: () => {},
        onSetCurrency: () => {},
      }),
    );

    expect(markup).toContain('Weekly reminder');
    expect(markup).toContain('Monthly reminder');
    expect(markup).toContain('No reminder');
    expect(markup).not.toContain('No reminder reminder');
    expect(markup).not.toContain('none reminder');
  });
});
