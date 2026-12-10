import { describe, expect, it } from 'vitest';
import { spendingContribution } from '../../apps/mobile/lib/analytics-spending';

describe('native analytics spending', () => {
  it('subtracts refunds without counting income or transfers as spending', () => {
    const rows = [
      { type: 'expense', amount: 100n },
      { type: 'refund', amount: 30n },
      { type: 'income', amount: 50n },
      { type: 'transfer', amount: 200n },
    ];
    const spent = rows.reduce((sum, row) => sum + spendingContribution(row.type, row.amount), 0n);
    const income = rows
      .filter((row) => row.type === 'income')
      .reduce((sum, row) => sum + row.amount, 0n);
    expect(spent).toBe(70n);
    expect(income - spent).toBe(-20n);
  });

  it('keeps refund-only spending negative', () => {
    expect(spendingContribution('refund', 30n)).toBe(-30n);
  });
});
