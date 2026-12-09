import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatHomeDateLabel,
  homeCopy,
  homeMetricOrder,
  homePeriodOptions,
  homePeriodRange,
  homeSectionOrder,
  parseHomeCustomDate,
} from '../../packages/ui/src/home/copy';

const home = new URL('../../packages/ui/src/home/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, home), 'utf8');
const platforms = ['web', 'native'] as const;

/** The copy keys each section component must render, on both platforms. */
const sectionFiles: Record<string, { file: string; keys: string[] }> = {
  header: { file: 'HomeHeader.tsx', keys: ['eyebrow', 'title', 'subtitle', 'allAccounts'] },
  metrics: { file: 'HomeMetrics.tsx', keys: ['balance', 'spent', 'income', 'net', 'bills'] },
  cashFlow: { file: 'HomeFlowLimits.tsx', keys: ['eyebrow', 'title', 'action'] },
  categoryLimits: {
    file: 'HomeFlowLimits.tsx',
    keys: ['eyebrow', 'title', 'action', 'emptyTitle', 'emptyDescription', 'emptyAction'],
  },
  people: {
    file: 'HomePeople.tsx',
    keys: ['eyebrow', 'title', 'loading', 'error', 'count', 'emptyTitle', 'emptyDescription'],
  },
  recent: {
    file: 'HomeRecent.tsx',
    keys: ['eyebrow', 'title', 'action', 'pending', 'emptyTitle', 'emptyDescription'],
  },
  groups: {
    file: 'HomeGroupsBills.tsx',
    keys: ['eyebrow', 'title', 'action', 'members', 'spent', 'emptyTitle', 'emptyAction'],
  },
  bills: {
    file: 'HomeGroupsBills.tsx',
    keys: ['eyebrow', 'title', 'action', 'emptyTitle', 'emptyDescription', 'emptyAction'],
  },
  goals: {
    file: 'HomeGoalsCategories.tsx',
    keys: ['eyebrow', 'title', 'action', 'emptyTitle', 'emptyDescription', 'emptyAction'],
  },
  categories: {
    file: 'HomeGoalsCategories.tsx',
    keys: ['eyebrow', 'title', 'action', 'emptyTitle', 'emptyDescription', 'emptyAction'],
  },
};

function copyAlias(source: string, section: string): string {
  if (section === 'header' || section === 'metrics') return 'copy';
  const alias = new RegExp(`const (\\w+) = homeCopy\\.${section};`).exec(source)?.[1];
  return alias ?? 'copy';
}

describe('home dashboard web/native parity', () => {
  it('renders the sections in the same order on web and native', () => {
    const order = (platform: string) =>
      [...read(`${platform}/HomeDashboard.tsx`).matchAll(/<(Home\w+)\b/g)].map((m) => m[1]);
    expect(order('native')).toEqual(order('web'));
    expect(order('web')).toEqual([
      'HomeHeader',
      'HomeMetrics',
      'HomeFlowLimits',
      'HomePeople',
      'HomeRecent',
      'HomeGroupsBills',
      'HomeGoalsCategories',
    ]);
    expect(homeSectionOrder).toHaveLength(Object.keys(sectionFiles).length);
  });

  it('draws every section’s copy from the shared homeCopy on both platforms', () => {
    const missing: string[] = [];
    for (const platform of platforms)
      for (const section of homeSectionOrder) {
        const { file, keys } = sectionFiles[section]!;
        const source = read(`${platform}/${file}`);
        const alias = copyAlias(source, section);
        for (const key of keys)
          if (!source.includes(`${alias}.${key}`))
            missing.push(`${platform}/${file}: ${section}.${key}`);
      }
    expect(missing).toEqual([]);
  });

  it('keeps visible strings out of the section components', () => {
    const literals = [
      'See all',
      'View all',
      'YEAR TO DATE',
      'No shared groups yet',
      'No category limits yet',
      'Spend by category',
    ];
    for (const platform of platforms)
      for (const { file } of Object.values(sectionFiles)) {
        const source = read(`${platform}/${file}`);
        for (const literal of literals)
          expect(source, `${platform}/${file}`).not.toContain(literal);
      }
  });

  it('shows five overview metrics in a fixed order', () => {
    expect(homeMetricOrder).toEqual(['balance', 'spent', 'income', 'net', 'bills']);
    expect(homeCopy.metrics.bills.note(3)).toBe('3 due in the next 30 days');
  });

  it('routes the Lists shortcut to the directory on web and native', () => {
    for (const platform of platforms) {
      expect(read(`${platform}/HomeDashboard.tsx`)).toContain('onOpenLists={props.onSeeAllLists}');
      expect(read(`${platform}/HomeMetrics.tsx`)).toMatch(
        /label: 'Lists'[^}]*onPress: onOpenLists/,
      );
    }
  });

  it('routes cash flow to Analytics on native', () => {
    expect(read('native/HomeFlowLimits.tsx')).toContain('onOpenAnalytics');
    expect(read('native/HomeDashboard.tsx')).toContain('onOpenAnalytics={props.onOpenAnalytics}');
  });
});

describe('home period helpers', () => {
  const now = new Date(2026, 5, 17, 15, 30).getTime(); // Wednesday, Jun 17 2026

  it('covers the current month by default and for an unapplied custom date', () => {
    const month = homePeriodRange('This month', now, null);
    expect(new Date(month.startAt)).toEqual(new Date(2026, 5, 1));
    expect(new Date(month.endAt)).toEqual(new Date(2026, 6, 1));
    expect(homePeriodRange('Custom date', now, null)).toEqual(month);
  });

  it('covers today, this week (from Monday) and one custom day', () => {
    const today = homePeriodRange('Today', now, null);
    expect(new Date(today.startAt)).toEqual(new Date(2026, 5, 17));
    expect(new Date(today.endAt)).toEqual(new Date(2026, 5, 18));
    const week = homePeriodRange('This week', now, null);
    expect(new Date(week.startAt)).toEqual(new Date(2026, 5, 15));
    expect(new Date(week.endAt)).toEqual(new Date(2026, 5, 22));
    const custom = homePeriodRange('Custom date', now, new Date(2026, 1, 3, 9));
    expect(new Date(custom.startAt)).toEqual(new Date(2026, 1, 3));
    expect(new Date(custom.endAt)).toEqual(new Date(2026, 1, 4));
  });

  it('offers the same period options as before', () => {
    expect(homePeriodOptions).toEqual(['Today', 'This week', 'This month', 'Custom date']);
  });

  it('parses only real YYYY-MM-DD dates', () => {
    expect(parseHomeCustomDate(' 2026-02-03 ')).toEqual(new Date(2026, 1, 3));
    expect(parseHomeCustomDate('2026-02-30')).toBeNull();
    expect(parseHomeCustomDate('03/02/2026')).toBeNull();
    expect(parseHomeCustomDate('')).toBeNull();
  });

  it('labels the range with an inclusive end date', () => {
    const { startAt, endAt } = homePeriodRange('This month', now, null);
    const label = formatHomeDateLabel(startAt, endAt);
    expect(label).toContain(' – ');
    expect(label).toContain('30');
  });
});
