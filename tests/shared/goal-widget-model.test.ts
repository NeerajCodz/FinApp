import { describe, expect, it } from 'vitest';
import { buildGoalWidgetModel, type GoalWidgetContext, type GoalWidgetSnapshot } from '../../packages/ui/src/widgets/goals/model';

const now = 1_800_000_000_000;
const day = 86_400_000;
const range = { startAt: now - 10 * day, endAt: now - day };
const stamp = { scopeKey: 'actor-profile-connection-grant-receipt-a', generation: 'generation-1' };
const context: GoalWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  scope: { kind: 'all-accounts', accountLabel: 'FinApp', currency: { kind: 'mixed' }, contributionWindow: range },
  displayStamp: stamp, scopes: ['goals:read', 'accounts:read'],
};
const goal = { id: 'goal-a', name: 'Travel', currency: 'INR', targetAmountMinor: '9007199254740993',
  monthlyContributionMinor: '0', targetDate: now + 10 * day };
const goalB = { id: 'goal-b', name: 'Books', currency: 'USD', targetAmountMinor: '10000', completedAt: now - 2 * day };
const account = { id: 'account-a', currency: 'INR', eligibility: 'verified-active-owned-account' };
const accountB = { id: 'account-b', currency: 'USD', eligibility: 'verified-active-owned-account' };
const contribution = { id: 'contribution-a', goalId: 'goal-a', currency: 'INR', amountMinor: '9007199254740993',
  occurredAt: range.startAt, accountId: 'account-a' };
const unlinked = { id: 'contribution-b', goalId: 'goal-a', currency: 'INR', amountMinor: '17',
  occurredAt: range.endAt - 1 };
const contributionB = { id: 'contribution-c', goalId: 'goal-b', currency: 'USD', amountMinor: '11',
  accountId: 'account-b', occurredAt: range.startAt + 1 };

function snapshot(resource: GoalWidgetSnapshot['resource'], values: readonly unknown[],
  overrides: Partial<GoalWidgetSnapshot> = {}, expected: GoalWidgetContext = context): GoalWidgetSnapshot {
  return { resource, connection: 'connected', scope: expected.scope, displayStamp: expected.displayStamp,
    status: 'ready', freshness: { status: 'fresh', asOfMs: now - 5 }, coverage: 'complete', hasMore: false,
    ...(resource === 'goal-contributions' ? { contributionWindow: expected.scope.contributionWindow } : {}),
    items: values.map(data => ({ data, displayStamp: expected.displayStamp })), ...overrides };
}
function model(goals: unknown = snapshot('goals', [goal, goalB]),
  contributions: unknown = snapshot('goal-contributions', [contribution, unlinked, contributionB]),
  accounts: unknown = snapshot('accounts', [account, accountB]), expected: unknown = context, clock = now) {
  return buildGoalWidgetModel(expected, goals, contributions, accounts, clock);
}

describe('normal goal/contribution widget model', () => {
  it('projects exact authorized metadata and separately returned allocation records; no savings or progress inference', () => {
    const result = model(snapshot('goals', [{ ...goal, savedAmountMinor: '123', remainingAmountMinor: '456',
      accountId: 'unverified', progressBasisPoints: 10000 }, goalB]));
    expect(result.goals.status).toBe('ready');
    expect(result.goals.rows[0]).toEqual({ id: 'goal-a', name: 'Travel', currency: 'INR',
      targetAmountMinor: 9007199254740993n, monthlyContributionMinor: 0n, targetDate: goal.targetDate,
      completedAt: null, linkedAccount: 'unknown', savedAmountMinor: null,
      remainingAmountMinor: null, progressBasisPoints: null });
    expect(result.goals.rows[1].completedAt).toBe(goalB.completedAt);
    expect(result.goals.rows[1].monthlyContributionMinor).toBeNull();
    expect(result.contributions.status).toBe('ready');
    expect(result.contributions.rows[0]).toEqual({ id: contribution.id, goalId: goal.id, goalName: goal.name,
      currency: 'INR', amountMinor: 9007199254740993n, occurredAt: range.startAt, accountLink: 'verified' });
    expect(result.contributions.rows[1].accountLink).toBe('unlinked');
    expect(result.listedContributionSubtotals).toEqual([
      { goalId: 'goal-a', currency: 'INR', listedAmountMinor: 9007199254741010n, listedCount: 2, coverage: 'complete' },
      { goalId: 'goal-b', currency: 'USD', listedAmountMinor: 11n, listedCount: 1, coverage: 'complete' },
    ]);
    expect(result.progressStatus).toBe('unavailable-authoritative-progress-not-provided');
    expect(Object.keys(result.contributions.rows[0])).not.toContain('accountId');
  });

  it('keeps selected account, unknown grant, legacy broad token and offline context unavailable', () => {
    for (const expected of [
      { ...context, scope: { ...context.scope, kind: 'selected-account', accountId: 'account-a', currency: { kind: 'single', code: 'INR' } } },
      { ...context, proof: 'legacy-broad-token' }, { ...context, connection: 'offline' },
      { ...context, proof: undefined }, { ...context, scopes: ['goals:read', 'goals:read'] },
      { ...context, scope: { ...context.scope, accountId: 'not-explicit-all' } }, null,
    ]) {
      const result = model(undefined, undefined, undefined, expected);
      expect(result.scope).toBeNull();
      expect(result.goals.rows).toEqual([]);
      expect(result.contributions.rows).toEqual([]);
      expect(result.listedContributionSubtotals).toEqual([]);
    }
  });

  it('respects actual goals and accounts permission independence, and never projects commands', () => {
    const onlyAccounts = model(undefined, undefined, undefined, { ...context, scopes: ['accounts:read'] });
    expect(onlyAccounts.goals.reason).toBe('resource-scope-not-granted');
    expect(onlyAccounts.contributions.reason).toBe('resource-scope-not-granted');
    const onlyGoals = model(undefined, undefined, undefined, { ...context, scopes: ['goals:read'] });
    expect(onlyGoals.goals.status).toBe('ready');
    expect(onlyGoals.contributions.status).toBe('partial');
    expect(onlyGoals.contributions.rows.map(row => row.id)).toEqual(['contribution-b']);
    expect(onlyGoals.listedContributionSubtotals[0].listedAmountMinor).toBe(17n);
    expect(onlyGoals.listedContributionSubtotals[1].listedAmountMinor).toBeNull();
    const written = model(undefined, undefined, undefined, { ...context, scopes: ['goals:write', 'accounts:write'] });
    expect(written.contributions.status).toBe('ready');
    expect(written.goals.rows[0].savedAmountMinor).toBeNull();
  });

  it('rejects other profile/actor binding, scope, generation, resource and A→B→A old observations', () => {
    for (const overrides of [
      { displayStamp: { ...stamp, scopeKey: 'other-actor' } },
      { displayStamp: { ...stamp, generation: 'generation-3' } },
      { scope: { ...context.scope, accountLabel: 'Other' } },
      { resource: 'accounts' as const },
    ]) {
      const result = model(snapshot('goals', [goal], overrides));
      expect(result.goals.status).toBe('unavailable');
      expect(result.contributions.rows).toEqual([]);
      expect(result.listedContributionSubtotals).toEqual([]);
    }
    const after = { ...context, displayStamp: { ...stamp, generation: 'generation-3' } };
    expect(model(undefined, undefined, undefined, after).contributions.rows).toEqual([]);
    const rows = snapshot('goals', [], { items: [{ displayStamp: { ...stamp, generation: 'generation-3' }, data: goal }] });
    expect(model(rows).goals.rows).toEqual([]);
    const staleContribution = snapshot('goal-contributions', [], { items: [{ displayStamp: { ...stamp, scopeKey: 'other' }, data: contribution }] });
    expect(model(undefined, staleContribution).contributions.rows).toEqual([]);
  });

  it('freshness and resource errors are independent; stale or unknown cannot appear as empty or zero', () => {
    for (const freshness of [{ status: 'stale' as const, asOfMs: now - 5 }, { status: 'unknown' as const },
      { status: 'fresh' as const, asOfMs: now + 1 }, { status: 'fresh' as const, asOfMs: NaN }]) {
      const result = model(undefined, snapshot('goal-contributions', [], { freshness }));
      expect(result.goals.status).toBe('ready');
      expect(result.contributions.status).toBe('unavailable');
      expect(result.listedContributionSubtotals[0].listedAmountMinor).toBeNull();
    }
    expect(model(undefined, snapshot('goal-contributions', [], { status: 'loading' })).contributions.status).toBe('loading');
    expect(model(undefined, snapshot('goal-contributions', [], { status: 'error' })).contributions.status).toBe('unavailable');
    expect(model(undefined, undefined, undefined, context, NaN).scope).toBeNull();
  });

  it('requires same current authorized account evidence and matching currency without exposing unresolved IDs', () => {
    for (const evidence of [
      snapshot('accounts', [{ ...account, eligibility: 'unknown' }, accountB]),
      snapshot('accounts', [accountB]),
      snapshot('accounts', [{ ...account, currency: 'USD' }, accountB]),
      snapshot('accounts', [account, accountB], { freshness: { status: 'stale', asOfMs: now - 5 } }),
      snapshot('accounts', [account, accountB], { displayStamp: { ...stamp, generation: 'previous' } }),
      snapshot('accounts', [], { items: [{ data: account, displayStamp: { ...stamp, scopeKey: 'foreign' } }] }),
      snapshot('accounts', [account, { ...account, currency: 'USD' }, accountB]),
    ]) {
      const result = model(undefined, undefined, evidence);
      expect(result.contributions.status).toBe('partial');
      expect(result.contributions.rows.map(row => row.id)).not.toContain(contribution.id);
      expect(result.contributions.rows.map(row => row.id)).toContain(unlinked.id);
      expect(result.listedContributionSubtotals[0].listedAmountMinor).toBe(17n);
    }
    const knownPage = model(undefined, undefined, snapshot('accounts', [account, accountB], { coverage: 'page', hasMore: true }));
    expect(knownPage.contributions.rows).toHaveLength(3);
  });

  it('requires the referenced goal from the authorized current list and rejects a foreign or wrong-currency relationship', () => {
    const result = model(snapshot('goals', [goal], { coverage: 'page', hasMore: true }),
      snapshot('goal-contributions', [contribution, contributionB,
        { ...unlinked, goalId: 'foreign-goal', id: 'foreign-contribution' },
        { ...unlinked, currency: 'USD', id: 'wrong-currency' }]));
    expect(result.goals.status).toBe('partial');
    expect(result.contributions.status).toBe('partial');
    expect(result.contributions.rows.map(row => row.id)).toEqual([contribution.id]);
    expect(result.listedContributionSubtotals).toHaveLength(1);
    expect(result.listedContributionSubtotals[0].coverage).toBe('partial');
    expect(model(snapshot('goals', [goal, goal], {})).goals.rows).toEqual([]);
  });

  it('supports explicitly requested historical contribution windows without representing goal metadata as historical balances', () => {
    const result = model();
    expect(result.scope?.contributionWindow).toEqual(range);
    expect(result.goals.asOfMs).toBe(now - 5);
    expect(result.contributions.rows.map(row => row.occurredAt)).toEqual([range.startAt, range.endAt - 1, range.startAt + 1]);
    expect(model(undefined, snapshot('goal-contributions', [contribution],
      { contributionWindow: { startAt: range.startAt + 1, endAt: range.endAt } })).contributions.reason)
      .toBe('contribution-window-mismatch');
    const boundary = model(undefined, snapshot('goal-contributions', [contribution,
      { ...unlinked, occurredAt: range.endAt }, { ...unlinked, id: 'too-early', occurredAt: range.startAt - 1 }]));
    expect(boundary.contributions.rows.map(row => row.id)).toEqual([contribution.id]);
    expect(boundary.contributions.coverage).toBe('partial');
    expect(model(undefined, undefined, undefined, { ...context, scope: { ...context.scope, contributionWindow: { startAt: now, endAt: now } } }).scope).toBeNull();
  });

  it('bounds the actual REST contribution window and displayed times at exact provider limits', () => {
    const maxTimestamp = 8_640_000_000_000;
    const maxWindow = 366 * day;
    const bounded = { ...context, scope: { ...context.scope,
      contributionWindow: { startAt: maxTimestamp - maxWindow, endAt: maxTimestamp } } };
    const g = { ...goal, targetDate: maxTimestamp };
    const c = { ...unlinked, occurredAt: maxTimestamp - 1 };
    const observed = { freshness: { status: 'fresh' as const, asOfMs: maxTimestamp - 1 } };
    const result = model(snapshot('goals', [g], observed, bounded),
      snapshot('goal-contributions', [c], observed, bounded), snapshot('accounts', [], observed, bounded), bounded, maxTimestamp);
    expect(result.scope?.contributionWindow.endAt).toBe(maxTimestamp);
    expect(result.goals.rows[0].targetDate).toBe(maxTimestamp);
    expect(result.contributions.rows[0].occurredAt).toBe(maxTimestamp - 1);
    expect(result.listedContributionSubtotals[0].listedAmountMinor).toBe(17n);
    for (const contributionWindow of [{ startAt: maxTimestamp - maxWindow - 1, endAt: maxTimestamp },
      { startAt: maxTimestamp - 1, endAt: maxTimestamp + 1 }, { startAt: -1, endAt: 1 }]) {
      const impossible = { ...context, scope: { ...context.scope, contributionWindow } };
      const state = model(snapshot('goals', [], {}, impossible), snapshot('goal-contributions', [], {}, impossible),
        snapshot('accounts', [], {}, impossible), impossible, maxTimestamp);
      expect(state.scope).toBeNull();
      expect(state.listedContributionSubtotals).toEqual([]);
    }
    const badTime = model(snapshot('goals', [{ ...goal, targetDate: maxTimestamp + 1, completedAt: maxTimestamp + 1 }]),
      snapshot('goal-contributions', [{ ...unlinked, occurredAt: maxTimestamp + 1 }]));
    expect(badTime.goals.rows[0].targetDate).toBeNull();
    expect(badTime.goals.rows[0].completedAt).toBeNull();
    expect(badTime.contributions.rows).toEqual([]);
    expect(model(undefined, undefined, undefined, context, maxTimestamp + 1).scope).toBeNull();
  });

  it('keeps per-goal currency separate and never uses the selected display currency as a conversion or fallback', () => {
    const single = { ...context, scope: { ...context.scope, currency: { kind: 'single' as const, code: 'INR' } } };
    const result = model(snapshot('goals', [goal, goalB, { ...goal, id: 'invalid-currency', currency: undefined }], {}, single),
      snapshot('goal-contributions', [contribution, contributionB, unlinked], {}, single),
      snapshot('accounts', [account, accountB], {}, single), single);
    expect(result.goals.rows.map(row => row.currency)).toEqual(['INR']);
    expect(result.contributions.rows.map(row => row.currency)).toEqual(['INR', 'INR']);
    expect(result.listedContributionSubtotals.map(row => row.currency)).toEqual(['INR']);
    expect(result.goals.coverage).toBe('partial');
  });

  it('validates exact positive signed64 targets/contributions, nonnegative plan, and unknown optional fields', () => {
    const invalid = ['-1', '0', 1, '1e3', '01', '3.14', '1\n', '9223372036854775808', -1n, null];
    for (const amount of invalid) {
      const result = model(snapshot('goals', [{ ...goal, targetAmountMinor: amount }]),
        snapshot('goal-contributions', [{ ...contribution, amountMinor: amount }]));
      expect(result.goals.rows[0].targetAmountMinor).toBeNull();
      expect(result.goals.status).toBe('partial');
      expect(result.contributions.rows).toEqual([]);
      expect(result.listedContributionSubtotals[0].listedAmountMinor).toBeNull();
    }
    const exact = model(snapshot('goals', [{ ...goal, targetAmountMinor: '9223372036854775807',
      monthlyContributionMinor: '-1', targetDate: NaN, completedAt: now + 1 }]),
      snapshot('goal-contributions', [{ ...contribution, amountMinor: 9223372036854775807n }]));
    expect(exact.goals.rows[0].targetAmountMinor).toBe(9223372036854775807n);
    expect(exact.goals.rows[0].monthlyContributionMinor).toBeNull();
    expect(exact.goals.rows[0].targetDate).toBeNull();
    expect(exact.goals.rows[0].completedAt).toBeNull();
    expect(exact.contributions.rows[0].amountMinor).toBe(9223372036854775807n);
    expect(exact.listedContributionSubtotals[0].listedAmountMinor).toBe(9223372036854775807n);
  });

  it('keeps subtotal overflow unknown, does not clamp or expose an invented total', () => {
    const result = model(snapshot('goals', [goal]), snapshot('goal-contributions', [
      { ...contribution, amountMinor: '9223372036854775807' }, unlinked,
    ]));
    expect(result.contributions.rows).toHaveLength(2);
    expect(result.contributions.coverage).toBe('complete');
    expect(result.listedContributionSubtotals).toEqual([{ goalId: goal.id, currency: 'INR',
      listedAmountMinor: null, listedCount: 2, coverage: 'unknown' }]);
    expect(result.goals.rows[0].progressBasisPoints).toBeNull();
  });

  it('separates truthful complete empty windows from empty/unknown pages, partial subtotals, and malformed claims', () => {
    const complete = model(undefined, snapshot('goal-contributions', [], { status: 'empty' }));
    expect(complete.contributions.status).toBe('empty');
    expect(complete.listedContributionSubtotals[0].listedAmountMinor).toBe(0n);
    expect(complete.goals.rows[0].savedAmountMinor).toBeNull();
    for (const overrides of [{ coverage: 'page' as const, hasMore: true }, { coverage: 'unknown' as const },
      { coverage: 'complete' as const, hasMore: true }, { status: 'partial' as const }]) {
      const result = model(undefined, snapshot('goal-contributions', [], overrides));
      expect(result.contributions.status).toBe('partial');
      expect(result.listedContributionSubtotals[0].listedAmountMinor).toBeNull();
    }
    const partly = model(undefined, snapshot('goal-contributions', [unlinked], { coverage: 'page', hasMore: true }));
    expect(partly.listedContributionSubtotals).toEqual([
      { goalId: goal.id, currency: 'INR', listedAmountMinor: 17n, listedCount: 1, coverage: 'partial' },
      { goalId: goalB.id, currency: 'USD', listedAmountMinor: null, listedCount: 0, coverage: 'partial' },
    ]);
    expect(model(undefined, snapshot('goal-contributions', [unlinked], { status: 'empty' })).contributions.status).toBe('unavailable');
  });

  it('excludes repeated identities rather than double counting returned financial records', () => {
    const result = model(undefined, snapshot('goal-contributions', [contribution,
      { ...contribution, amountMinor: '1' }, contribution, unlinked]));
    expect(result.contributions.coverage).toBe('partial');
    expect(result.contributions.rows.map(row => row.id)).toEqual([unlinked.id]);
    expect(result.listedContributionSubtotals[0].listedAmountMinor).toBe(17n);
    const repeatedGoals = model(snapshot('goals', [goal, { ...goal, name: 'Conflicting' }, goalB]));
    expect(repeatedGoals.goals.rows.map(row => row.id)).toEqual([goalB.id]);
    expect(repeatedGoals.contributions.rows.map(row => row.id)).toEqual([contributionB.id]);
  });

  it('invalidates malformed repeated own IDs before eligibility checks, preserving unrelated rows and partial coverage', () => {
    for (const accountRows of [[account, { ...account, eligibility: 'unknown' }, accountB],
      [{ ...account, currency: 'invalid' }, account, accountB]]) {
      const result = model(undefined, undefined, snapshot('accounts', accountRows));
      expect(result.contributions.rows.map(row => row.id)).toEqual([unlinked.id, contributionB.id]);
      expect(result.contributions.coverage).toBe('partial');
      expect(result.listedContributionSubtotals[0].listedAmountMinor).toBe(17n);
    }
    for (const goalRows of [[goal, { ...goal, name: undefined }, goalB],
      [{ ...goal, currency: 'invalid' }, goal, goalB]]) {
      const result = model(snapshot('goals', goalRows));
      expect(result.goals.rows.map(row => row.id)).toEqual([goalB.id]);
      expect(result.goals.coverage).toBe('partial');
      expect(result.contributions.rows.map(row => row.id)).toEqual([contributionB.id]);
    }
    const duplicate = model(undefined, snapshot('goal-contributions', [
      contribution, { ...contribution, amountMinor: 'invalid' }, unlinked, contributionB,
    ]));
    expect(duplicate.contributions.rows.map(row => row.id)).toEqual([unlinked.id, contributionB.id]);
    expect(duplicate.contributions.coverage).toBe('partial');
  });

  it('rejects malformed ID, account accessor and hostile arrays without guessing an unlinked record', () => {
    let getterCalls = 0;
    const accountAccessor = { ...unlinked, get accountId() { getterCalls++; return undefined; } };
    const result = model(undefined, snapshot('goal-contributions', [accountAccessor,
      { ...unlinked, id: 'bad.id' }, { ...unlinked, id: 'id\n' }, { ...unlinked, id: 'x'.repeat(65) },
      { ...unlinked, accountId: null }, Object.create(unlinked)]));
    expect(result.contributions.rows).toEqual([]);
    expect(result.contributions.status).toBe('partial');
    expect(getterCalls).toBe(0);
    const valid = snapshot('goal-contributions', [unlinked]);
    for (const items of [new Array(1), Array.from({ length: 1001 }, () => valid.items[0]),
      Object.assign([...valid.items], { [Symbol.iterator]: () => { throw new Error('iterator called'); } })]) {
      expect(model(undefined, { ...valid, items }).contributions.status).toBe('unavailable');
    }
  });
});
