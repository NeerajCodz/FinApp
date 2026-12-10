import { describe, expect, it } from 'vitest';
import { CATALOG } from './catalog';
import { countByMaturity, getMaturityMeta, resolveMaturity } from './maturity';

describe('maturity', () => {
  it('resolves stable, beta and alpha from adoption and native parity', () => {
    expect(resolveMaturity({ slug: 'x', exports: ['Button'], native: true }).level).toBe('stable');
    expect(resolveMaturity({ slug: 'x', exports: ['Carousel'], native: true }).level).toBe('beta');
    expect(resolveMaturity({ slug: 'x', exports: ['Carousel'], native: false }).level).toBe(
      'alpha',
    );
    expect(
      resolveMaturity({ slug: 'x', exports: ['Carousel'], native: false }, new Set(['Carousel']))
        .level,
    ).toBe('stable');
  });

  it('counts every catalog entry exactly once', () => {
    const counts = countByMaturity(CATALOG);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(CATALOG.length);
  });

  it('colours badges with FinApp tokens and explains non-stable levels', () => {
    for (const level of ['stable', 'beta', 'alpha', 'deprecated'] as const) {
      const meta = getMaturityMeta(level);
      expect(meta.colorToken).toMatch(/^--finapp-/);
      expect(meta.advisory === null).toBe(level === 'stable');
    }
  });
});
