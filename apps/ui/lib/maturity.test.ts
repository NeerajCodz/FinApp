import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOG } from './catalog';
import { ADOPTED_EXPORTS, countByMaturity, getMaturityMeta, resolveMaturity } from './maturity';
import { listFiles } from './testing/source';

/** Product screens: the web app plus the shared web screens in packages/ui. */
const SCREEN_DIRS = [
  'apps/web',
  'packages/ui/src/finance/web',
  'packages/ui/src/home/web',
  'packages/ui/src/activity/web',
  'packages/ui/src/analytics/web',
  'packages/ui/src/chat/web',
  'packages/ui/src/ai/web',
  'packages/ui/src/mcp',
  'packages/ui/src/charts/web',
];

/** Charts.tsx defines private DataTable and Tooltip helpers with the same names. */
const LOCAL_SHADOWS: Record<string, string[]> = {
  DataTable: ['Charts.tsx'],
  Tooltip: ['Charts.tsx'],
};

function usedInScreens(name: string, sources: { path: string; text: string }[]): boolean {
  const pattern = new RegExp(`<${name}(\\s|/|>|$)`, 'm');
  return sources.some(
    (source) =>
      pattern.test(source.text) &&
      !(LOCAL_SHADOWS[name] ?? []).some((file) => source.path.endsWith(file)),
  );
}

describe('maturity', () => {
  it('keeps ADOPTED_EXPORTS in step with what product screens render', () => {
    const sources = SCREEN_DIRS.flatMap((dir) =>
      listFiles(dir, ['.tsx']).map((path) => ({ path, text: readFileSync(path, 'utf8') })),
    );
    const documented = [...new Set(CATALOG.flatMap((entry) => entry.exports))];
    const actual = documented.filter((name) => usedInScreens(name, sources)).sort();
    expect(actual).toEqual([...ADOPTED_EXPORTS].sort());
  }, 60_000);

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
