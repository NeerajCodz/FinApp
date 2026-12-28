import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TextProps } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import { Money } from '../../packages/ui/src/finance/native/Money';
import { Money as WebMoney } from '../../packages/ui/src/finance/web/Money';

vi.mock('@finapp/ui/native', () => ({
  Text: ({ children, accessibilityLabel }: TextProps) => (
    <span aria-label={accessibilityLabel}>{children}</span>
  ),
  useTheme: () => ({ tokens: { primary: '#000000', foreground: '#000000' } }),
}));

describe('Money presentation', () => {
  it('announces the same signed major-unit amount that native and web display', () => {
    const props = { amountMinor: 900719925474099301n, currency: 'INR', type: 'expense' as const };
    const native = renderToStaticMarkup(<Money {...props} />);
    const web = renderToStaticMarkup(<WebMoney {...props} />);
    const amount = '-₹9,00,71,99,25,47,40,993.01';
    expect(native).toContain(`aria-label="expense ${amount} INR"`);
    expect(native).toContain(`>${amount}</span>`);
    expect(web).toContain(`>${amount}</span>`);
    expect(native).not.toContain('900719925474099301');
  });

  it('preserves a positive refund amount and announces its refund context', () => {
    const props = { amountMinor: 345n, currency: 'INR', type: 'refund' as const };
    const native = renderToStaticMarkup(<Money {...props} />);
    const web = renderToStaticMarkup(<WebMoney {...props} />);
    expect(native).toContain('aria-label="refund ₹3.45 INR"');
    expect(native).toContain('>₹3.45</span>');
    expect(web).toContain('>₹3.45</span>');
    expect(native).not.toContain('-₹3.45');
    expect(web).not.toContain('-₹3.45');
  });

  it('announces a real zero rather than an unavailable or masked amount', () => {
    const native = renderToStaticMarkup(<Money amountMinor={0n} currency="INR" />);
    expect(native).toContain('aria-label="income ₹0 INR"');
    expect(native).toContain('>₹0</span>');
  });

  it('does not expose hidden balances in visible or assistive content', () => {
    const props = { amountMinor: 900719925474099301n, currency: 'INR', hidden: true };
    for (const markup of [
      renderToStaticMarkup(<Money {...props} />),
      renderToStaticMarkup(<WebMoney {...props} />),
    ]) {
      expect(markup).toContain('Balance hidden');
      expect(markup).toContain('₹••••••');
      expect(markup).not.toContain('900719925474099301');
      expect(markup).not.toContain('9,00,71,99,25,47,40,993.01');
    }
  });
});
