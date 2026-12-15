import { describe, expect, it } from 'vitest';
import * as sharedPresenter from '../../convex/shared/moneyPresent';
import * as finaiPresenter from '../../convex/ai/present';
import * as mcpPresenter from '../../packages/mcp/src/money';

const entryPoints = [
  ['convex/shared/moneyPresent', sharedPresenter],
  ['convex/ai/present', finaiPresenter],
  ['packages/mcp/src/money', mcpPresenter],
] as const;

describe('shared money presenter', () => {
  it('re-exports the canonical functions from FinAI and MCP entry points', () => {
    expect(finaiPresenter.currencyDigits).toBe(sharedPresenter.currencyDigits);
    expect(finaiPresenter.formatMinor).toBe(sharedPresenter.formatMinor);
    expect(finaiPresenter.presentMoney).toBe(sharedPresenter.presentMoney);

    expect(mcpPresenter.currencyDigits).toBe(sharedPresenter.currencyDigits);
    expect(mcpPresenter.formatMinor).toBe(sharedPresenter.formatMinor);
    expect(mcpPresenter.presentMoney).toBe(sharedPresenter.presentMoney);
  });

  for (const [label, { currencyDigits, formatMinor, presentMoney }] of entryPoints) {
    describe(label, () => {
      it('falls back to limitCurrency when currency is absent', () => {
        expect(presentMoney({ limitCurrency: 'USD', monthlyLimitMinor: 50_000n })).toEqual({
          limitCurrency: 'USD',
          monthlyLimitMinor: '50000',
          monthlyLimitFormatted: '$500.00',
        });
      });

      it('prefers currency over limitCurrency when both are present', () => {
        expect(
          presentMoney({
            currency: 'INR',
            limitCurrency: 'USD',
            monthlyLimitMinor: 50_000n,
          }),
        ).toEqual({
          currency: 'INR',
          limitCurrency: 'USD',
          monthlyLimitMinor: '50000',
          monthlyLimitFormatted: '₹500.00',
        });
      });

      it('inherits currency across nested objects and arrays and overrides locally', () => {
        expect(
          presentMoney({
            limitCurrency: 'USD',
            monthlyLimitMinor: 50_000n,
            breakdown: [{ spentMinor: 12_500n }, { currency: 'JPY', spentMinor: 1_500n }],
          }),
        ).toEqual({
          limitCurrency: 'USD',
          monthlyLimitMinor: '50000',
          monthlyLimitFormatted: '$500.00',
          breakdown: [
            { spentMinor: '12500', spentFormatted: '$125.00' },
            { currency: 'JPY', spentMinor: '1500', spentFormatted: '¥1,500' },
          ],
        });
      });

      it('stringifies bigints and formats values above Number.MAX_SAFE_INTEGER without rounding', () => {
        const beyondSafeInt = 9_007_199_254_740_993n;
        expect(presentMoney(beyondSafeInt)).toBe('9007199254740993');
        expect(formatMinor(beyondSafeInt, 'USD')).toBe('$90,071,992,547,409.93');
        expect(presentMoney({ currency: 'USD', totalMinor: beyondSafeInt })).toEqual({
          currency: 'USD',
          totalMinor: '9007199254740993',
          totalFormatted: '$90,071,992,547,409.93',
        });
      });

      it('resolves currency digits and preserves existing formatted siblings', () => {
        expect(currencyDigits('JPY')).toBe(0);
        expect(currencyDigits('usd')).toBe(2);
        expect(
          presentMoney({
            currency: 'USD',
            amountMinor: 500n,
            amountFormatted: 'custom',
          }),
        ).toEqual({
          currency: 'USD',
          amountMinor: '500',
          amountFormatted: 'custom',
        });
      });
    });
  }
});
