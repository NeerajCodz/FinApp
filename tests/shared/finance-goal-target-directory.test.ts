import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatMinor } from '../../convex/shared/money';
import { buildGoalTargetPresentation } from '../../packages/ui/src/widgets/goals/targetPresentation';
import type { GoalWidgetContext, GoalWidgetSnapshot } from '../../packages/ui/src/widgets/goals/model';

const now = Date.UTC(2027, 0, 7, 12);
const day = 86_400_000;
const displayStamp = { scopeKey: 'synthetic-goal-profile-grant', generation: 'request-one' };
const scope = {
  kind: 'all-accounts', accountLabel: 'Synthetic profile', currency: { kind: 'mixed' },
  contributionWindow: { startAt: now - 10 * day, endAt: now - day },
} as const;
const current: GoalWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', scope, displayStamp,
  scopes: ['goals:read'],
};
const exact = 9_007_199_254_740_993n;
const targetAt = Date.UTC(2027, 0, 12, 23, 59);
const first = {
  id: 'PRIVATE_GOAL_ONE', name: 'Example travel', currency: 'INR',
  targetAmountMinor: exact.toString(), monthlyContributionMinor: '0', targetDate: targetAt,
};
const second = {
  id: 'PRIVATE_GOAL_TWO', name: 'Example books', currency: 'USD',
  targetAmountMinor: '1255', completedAt: 0, targetDate: 0,
};
function page(rows: readonly unknown[] = [first, second], patch: Partial<GoalWidgetSnapshot> = {}): GoalWidgetSnapshot {
  return {
    connection: 'connected', resource: 'goals', scope, displayStamp,
    status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 },
    coverage: 'complete', hasMore: false,
    items: rows.map(data => ({ data, displayStamp })), ...patch,
  };
}
const copy = (snapshot: unknown = page(), expected: unknown = current, clock = now) =>
  buildGoalTargetPresentation(expected, snapshot, clock);

describe('ordinary FinApp read-only goal target presentation', () => {
  it('retains exact targets and separate reported currencies, explicit zero plan, and UTC date metadata', () => {
    const view = copy();
    const formatted = formatMinor(exact, 'INR');
    expect(formatted.replace(/[^0-9.]/g, '')).toBe('90071992547409.93');
    expect(view).toEqual({
      scopeLabel: 'All accounts grant · Synthetic profile', status: 'ready', coverage: 'complete',
      message: 'All returned goal metadata pages received.', hasMore: false,
      rows: [
        { key: 0, name: first.name, completionLabel: 'Completion not reported',
          targetDateSuffix: ' · Target date: 2027-01-12 UTC', targetLabel: 'Target (INR): ' + formatted,
          monthlyLabel: 'Monthly plan (INR): ' + formatMinor(0n, 'INR') },
        { key: 1, name: second.name, completionLabel: 'Completion recorded: 1970-01-01 UTC',
          targetDateSuffix: ' · Target date: 1970-01-01 UTC', targetLabel: 'Target (USD): ' + formatMinor(1255n, 'USD'),
          monthlyLabel: 'Monthly plan (USD): Unavailable' },
      ],
    });
    expect(view.rows[0].monthlyLabel).not.toEqual(view.rows[1].monthlyLabel);
    const serialized = JSON.stringify(view);
    for (const value of [first.id, second.id, displayStamp.scopeKey, displayStamp.generation,
      'savedAmountMinor', 'remainingAmountMinor', 'progressBasisPoints', 'linkedAccount']) {
      expect(serialized).not.toContain(value);
    }
  });

  it('does not inspect or copy richer operational goal fields or infer completion from target dates', () => {
    let reads = 0;
    const excess = {
      ...first, targetDate: now - day,
      get savedAmountMinor() { reads++; throw Error('unreturned savings'); },
      get remainingAmountMinor() { reads++; throw Error('unreturned remainder'); },
      get progressBasisPoints() { reads++; throw Error('unreturned progress'); },
      get accountId() { reads++; throw Error('unreturned link'); },
      get notes() { reads++; throw Error('unreturned notes'); },
      get icon() { reads++; throw Error('unreturned icon'); },
      get color() { reads++; throw Error('unreturned color'); },
    };
    const view = copy(page([excess]));
    expect(reads).toBe(0);
    expect(view.rows[0].completionLabel).toBe('Completion not reported');
    expect(view.rows[0].targetDateSuffix).toBe(' · Target date: 2027-01-06 UTC');
    const serialized = JSON.stringify(view);
    for (const value of ['Past target date', 'Achieved', 'Active', 'unreturned', first.id]) {
      expect(serialized).not.toContain(value);
    }
  });

  it('keeps formatter failure and malformed required amounts unavailable without raw money fallback', () => {
    const unsupported = { ...first, currency: 'ZZZ', monthlyContributionMinor: '7' };
    const view = copy(page([unsupported]));
    expect(view.status).toBe('partial');
    expect(view.coverage).toBe('complete');
    expect(view.rows[0].targetLabel).toBe('Target (ZZZ): Unavailable');
    expect(view.rows[0].monthlyLabel).toBe('Monthly plan (ZZZ): Unavailable');
    expect(JSON.stringify(view)).not.toContain(exact.toString());
    const malformed = copy(page([{ ...first, targetAmountMinor: '0', monthlyContributionMinor: 'not-money' }]));
    expect(malformed.status).toBe('partial');
    expect(malformed.rows[0].targetLabel).toBe('Target (INR): Unavailable');
    expect(malformed.rows[0].monthlyLabel).toBe('Monthly plan (INR): Unavailable');
    expect(copy(page([{ ...first, targetDate: -1, completedAt: now + 1 }])).rows[0]).toMatchObject({
      completionLabel: 'Completion not reported', targetDateSuffix: ' · Target date: Unavailable',
    });
  });

  it('honors the model duplicate-identity rejection and never carries raw identities into display keys', () => {
    const repeated = { ...first, name: 'Conflicting goal' };
    const view = copy(page([first, repeated, second]));
    expect(view.status).toBe('partial');
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0].key).toBe(0);
    expect(view.rows[0].name).toBe(second.name);
    for (const value of [first.id, second.id, first.name, repeated.name]) {
      expect(JSON.stringify(view)).not.toContain(value);
    }
  });

  it('distinguishes complete-empty, unknown or partial coverage, loading, and unavailable from any overall goal count', () => {
    expect(copy(page([]))).toMatchObject({
      status: 'empty', coverage: 'complete', rows: [], message: 'No goal metadata returned in the complete response.',
    });
    expect(copy(page([], { coverage: 'unknown' }))).toMatchObject({ status: 'partial', coverage: 'unknown', rows: [] });
    expect(copy(page([first], { status: 'partial', coverage: 'page', hasMore: true }))).toMatchObject({
      status: 'partial', hasMore: true, rows: [{ key: 0, name: first.name,
        completionLabel: 'Completion not reported', targetDateSuffix: ' · Target date: 2027-01-12 UTC',
        targetLabel: 'Target (INR): ' + formatMinor(exact, 'INR'), monthlyLabel: 'Monthly plan (INR): ' + formatMinor(0n, 'INR') }],
    });
    expect(copy(page([first], { status: 'loading' }))).toMatchObject({ status: 'loading', hasMore: null, rows: [] });
    expect(copy(page([first], { status: 'error' }))).toMatchObject({ status: 'unavailable', hasMore: null, rows: [] });
  });

  it('hides stale, wrong generation or resource, selected-account and ungranted responses before old row labels', () => {
    let reads = 0;
    const hidden = { ...first, get name() { reads++; throw Error('old row'); } };
    for (const view of [
      copy(page([hidden]), null),
      copy(page([hidden]), { ...current, scopes: ['accounts:read'] }),
      copy(page([hidden], { resource: 'goal-contributions' })),
      copy(page([hidden], { displayStamp: { ...displayStamp, generation: 'older-request' } })),
      copy(page([hidden], { freshness: { status: 'unknown' } })),
      copy(page([hidden]), current, NaN),
    ]) {
      expect(view.status).toBe('unavailable');
      expect(view.rows).toEqual([]);
      expect(view.scopeLabel).toBeNull();
      expect(JSON.stringify(view)).not.toContain(first.id);
    }
    expect(copy(page([hidden], { freshness: { status: 'stale' } }))).toMatchObject({
      status: 'unavailable', rows: [], message: 'Goal metadata is stale; earlier rows are hidden.',
    });
    expect(copy(page([hidden]), { ...current, scope: {
      ...scope, kind: 'selected-account', accountId: 'synthetic-selected', currency: { kind: 'single', code: 'INR' },
    } })).toMatchObject({
      status: 'unavailable', rows: [], scopeLabel: null, message: 'Goal metadata is not supported for the selected account.',
    });
    expect(reads).toBe(0);
  });

  it('wires shared genuine row content and scopes the new web export without replacing prior source model or UI barrel', () => {
    const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
    const manifest = JSON.parse(read('packages/ui/package.json')) as { exports: Record<string, unknown>; sideEffects: string[] };
    expect(manifest.exports['./widgets/goals/model']).toBe('./src/widgets/goals/model.ts');
    expect(manifest.exports['./widgets/goals/web']).toBe('./src/widgets/goals/web/GoalTargetDirectory.tsx');
    expect(manifest.sideEffects).toContain('./src/finance/web/Goals.module.css');
    expect(manifest.sideEffects).toContain('./src/widgets/goals/web/GoalTargetDirectory.module.css');
    const original = read('packages/ui/src/finance/web/GoalsOverviewScreen.tsx');
    const widget = read('packages/ui/src/widgets/goals/web/GoalTargetDirectory.tsx');
    expect(original).toContain('<GoalRowIdentity');
    expect(original).toContain('<GoalRowBalance');
    expect(original).toContain('onClick={() => onOpen(goal.id)}');
    expect(original).toContain('{goal.percent}% saved');
    expect(widget).toContain('<GoalRowIdentity');
    expect(widget).toContain('<GoalRowBalance');
    expect(widget).not.toContain('onOpen');
  });
});
