import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CategoryAnalyticsScreen, CategoryDetailScreen } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';

const categories = Array.from({ length: 7 }, (_, index) => ({
  id: `category-${index + 1}`,
  name: `Category ${index + 1}`,
  kind: 'expense' as const,
  currency: 'USD',
}));

function renderScreen() {
  const now = new Date();
  const currentMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 10);
  const previousMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10);
  const transactions = categories.flatMap((category, index) =>
    index === 6
      ? [
          {
            id: `${category.id}-current`,
            categoryId: category.id,
            amountMinor: 10n,
            currency: 'USD',
            type: 'expense',
            title: category.name,
            occurredAt: currentMonth,
            status: 'posted',
          },
          {
            id: `${category.id}-previous`,
            categoryId: category.id,
            amountMinor: 20n,
            currency: 'USD',
            type: 'expense',
            title: category.name,
            occurredAt: previousMonth,
            status: 'posted',
          },
        ]
      : [
          {
            id: `${category.id}-current`,
            categoryId: category.id,
            amountMinor: BigInt(1000 - index * 100),
            currency: 'USD',
            type: 'expense',
            title: category.name,
            occurredAt: currentMonth,
            status: 'posted',
          },
        ],
  );

  return renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(CategoryAnalyticsScreen, {
        categories,
        accounts: [],
        transactions,
        defaultCurrency: 'USD',
        onOpenCategory: () => undefined,
      }),
    ),
  );
}

describe('monthly category chart', () => {
  it('aggregates omitted categories into Other separately for each month', () => {
    const markup = renderScreen();

    expect(markup).toContain('Other');
    expect(markup).toContain('$0.10');
    expect(markup).toContain('$0.20');
  });
});

describe('category refund spending', () => {
  const occurredAt = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const base = {
    categoryId: 'food',
    currency: 'USD',
    title: 'Food',
    merchant: 'Market',
    occurredAt,
    status: 'posted',
  };
  const transactions = [
    { ...base, id: 'expense', type: 'expense', amountMinor: 1000n },
    { ...base, id: 'refund', type: 'refund', amountMinor: 1500n, title: 'Returned food' },
    { ...base, id: 'income', type: 'income', amountMinor: 200n },
    { ...base, id: 'pending', type: 'refund', amountMinor: 9000n, status: 'pending' },
    { ...base, id: 'deleted', type: 'refund', amountMinor: 9000n, deletedAt: occurredAt },
  ];

  it('retains negative category and monthly spending without counting refunds as income', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(CategoryAnalyticsScreen, {
          categories: [
            {
              id: 'food',
              name: 'Food',
              kind: 'expense',
              currency: 'USD',
              monthlyLimitMinor: 1000n,
            },
          ],
          accounts: [],
          transactions,
          defaultCurrency: 'USD',
          onOpenCategory: () => undefined,
        }),
      ),
    );
    expect(markup).toMatch(/<span>Food<\/span>[\s\S]*?>-\$5<\/span>/);
    expect(markup).toContain('-50%');
    expect(markup).toContain('$2');
    expect(markup).not.toContain('$90');
    expect(markup).toContain('No positive net spending in this range');
  });

  it('nets refunds in category totals, chart and merchant breakdown while retaining the refund row', () => {
    const noop = () => undefined;
    const markup = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(CategoryDetailScreen, {
          category: { id: 'food', name: 'Food', kind: 'expense', monthlyLimitMinor: 1000n },
          transactions,
          currency: 'USD',
          limitValue: '',
          isDefaultExpense: false,
          isDefaultIncome: false,
          confirmingArchive: false,
          onBack: noop,
          onAddTransaction: noop,
          onOpenTransaction: noop,
          onEditName: noop,
          onIconChange: noop,
          onLimitChange: noop,
          onSaveLimit: noop,
          onClearLimit: noop,
          onToggleDefault: noop,
          onRequestArchive: noop,
          onConfirmArchive: noop,
          onCancelArchive: noop,
        }),
      ),
    );
    expect(markup).toContain('Returned food');
    expect(markup).toContain('Market');
    expect(markup).toContain('-$5');
    expect(markup).toContain('$2');
    expect(markup).toContain('$15');
    expect(markup).not.toContain('$90');
  });
});
