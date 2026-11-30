import { describe, expect, it } from 'vitest';
import {
  computeLineItems,
  emptyLineItem,
  lineItemsSummary,
  stepLineItemQuantity,
} from '../../packages/ui/src/finance/lineItems';

describe('line item summary and quantity stepper', () => {
  it('splits the subtotal from tax and tip rows and keeps the same total', () => {
    const rows = [
      { ...emptyLineItem('Starters'), amount: '200' },
      { ...emptyLineItem('Mains'), amount: '300' },
      { ...emptyLineItem('Tax / tip'), amount: '50' },
    ];
    const summary = lineItemsSummary(rows, 'INR');
    expect(summary).toEqual({ subtotalMinor: 50000n, extrasMinor: 5000n });
    expect(summary.subtotalMinor + summary.extrasMinor).toBe(
      computeLineItems(rows, 'INR').totalMinor,
    );
  });

  it('scales the line total with the quantity and never goes below one', () => {
    const row = { ...emptyLineItem('Coffee'), amount: '120' };
    const two = stepLineItemQuantity([row], row.id, 1, 'INR')[0]!;
    expect(two).toMatchObject({ quantity: '2', amount: '240.00' });
    const one = stepLineItemQuantity([two], row.id, -1, 'INR')[0]!;
    expect(one).toMatchObject({ quantity: '', amount: '120.00' });
    expect(stepLineItemQuantity([one], row.id, -1, 'INR')[0]).toBe(one);
  });
});
