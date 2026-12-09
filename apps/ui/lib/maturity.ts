import type { CatalogEntry } from './catalog';

export type MaturityLevel = 'stable' | 'beta' | 'alpha' | 'deprecated';

export interface MaturityMeta {
  level: MaturityLevel;
  label: string;
  shortNote: string;
  /** Shown on the entry page for anything below stable. */
  advisory: string | null;
  /** FinApp token (CSS variable) that colours the badge. */
  colorToken: string;
}

/**
 * Exports used by a product screen today (apps/web or a shared screen in packages/ui). Kept as
 * data so the badge renders anywhere; `maturity.test.ts` rescans the repo so this never drifts.
 */
export const ADOPTED_EXPORTS: ReadonlySet<string> = new Set([
  'AlertDialog',
  'Avatar',
  'AvatarStack',
  'BarChart',
  'BreakdownDonut',
  'Button',
  'Calendar',
  'Card',
  'CashFlowChart',
  'ChartLegend',
  'Checkbox',
  'ColumnChart',
  'CustomSelect',
  'Dialog',
  'DonutChart',
  'Empty',
  'FilterOptionPopover',
  'HeroCard',
  'IconButton',
  'IconTile',
  'Input',
  'InputGroup',
  'InputOTP',
  'Label',
  'LineChart',
  'ListSkeleton',
  'Meter',
  'OnboardingAvatarPicker',
  'PasswordField',
  'ProfilePreview',
  'RankedBars',
  'RingProgress',
  'SectionHeader',
  'Select',
  'Sheet',
  'SpendingLineChart',
  'StatTile',
  'StatusPill',
  'Switch',
  'Table',
  'Tabs',
  'Text',
  'Textarea',
  'ThemeProvider',
  'ThinkingOrb',
  'Typography',
]);

/** Explicit lifecycle overrides (for example an export scheduled for removal). */
export const MATURITY_OVERRIDES: Readonly<Record<string, MaturityLevel>> = {};

const META: Readonly<Record<MaturityLevel, MaturityMeta>> = {
  stable: {
    level: 'stable',
    label: 'Stable',
    shortNote: 'In production screens',
    advisory: null,
    colorToken: '--finapp-positive',
  },
  beta: {
    level: 'beta',
    label: 'Beta',
    shortNote: 'Shipped, awaiting adoption',
    advisory:
      'Beta: shipped on web and native, but no product screen uses it yet. The API may still be adjusted when it is first adopted.',
    colorToken: '--finapp-split',
  },
  alpha: {
    level: 'alpha',
    label: 'Alpha',
    shortNote: 'Web only, unadopted',
    advisory:
      'Alpha: web only and not yet used by a product screen. Expect props to change before it gains a native counterpart.',
    colorToken: '--finapp-warning',
  },
  deprecated: {
    level: 'deprecated',
    label: 'Deprecated',
    shortNote: 'Scheduled for removal',
    advisory: 'Deprecated: scheduled for removal. Prefer the replacement named in the description.',
    colorToken: '--finapp-destructive',
  },
};

export const MATURITY_LEVELS: readonly MaturityLevel[] = ['stable', 'beta', 'alpha', 'deprecated'];

export function getMaturityMeta(level: MaturityLevel): MaturityMeta {
  return META[level];
}

/**
 * Resolution order: explicit override, then adoption (any documented export used by a product
 * screen is stable), then native parity (beta), else alpha.
 */
export function resolveMaturity(
  entry: Pick<CatalogEntry, 'slug' | 'exports' | 'native'>,
  adopted: ReadonlySet<string> = ADOPTED_EXPORTS,
): MaturityMeta {
  const override = MATURITY_OVERRIDES[entry.slug];
  if (override) return META[override];
  if (entry.exports.some((name) => adopted.has(name))) return META.stable;
  return entry.native ? META.beta : META.alpha;
}

export function countByMaturity(
  entries: readonly Pick<CatalogEntry, 'slug' | 'exports' | 'native'>[],
): Record<MaturityLevel, number> {
  const counts: Record<MaturityLevel, number> = { stable: 0, beta: 0, alpha: 0, deprecated: 0 };
  for (const entry of entries) counts[resolveMaturity(entry).level] += 1;
  return counts;
}
