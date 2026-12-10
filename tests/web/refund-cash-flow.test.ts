import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '@finapp/ui/web';
import { CashFlowChart } from '../../packages/ui/src/analytics/web/CashFlowChart';

describe('cash flow chart with refunds', () => {
  it('shows refunds as negative net expenses, not income', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(CashFlowChart, {
          currency: 'USD',
          buckets: [
            {
              startAt: Date.UTC(2026, 0, 1),
              endAt: Date.UTC(2026, 0, 2),
              label: 'Jan 1',
              amountMinor: -3000n,
              incomeMinor: 5000n,
            },
          ],
        }),
      ),
    );

    expect(markup).toContain('Net expenses (outflow)');
    expect(markup).toContain('$30.00');
    expect(markup).toContain('$50.00');
    expect(markup).toContain('$80.00');
  });
});
