import { describe, expect, it } from 'vitest';
import {
  isExplicitGrantRefreshContinuation,
  planExplicitGrantRefresh,
} from '../../convex/publicApi/accountGrantContinuity';

const selected = {
  grantId: 'grant-a', appId: 'app-a', providerSubjectId: 'actor-a',
  accountAccess: { mode: 'selected', accountIds: ['account-b', 'account-a'] },
  scopes: ['transactions:read', 'accounts:read'],
};
const app = { appId: 'app-a', scopes: ['accounts:write', 'transactions:read', 'analytics:read'] };

describe('explicit public REST grant refresh continuity (metadata only)', () => {
  it('preserves the same selected account set and canonical scope ordering when scope is omitted', () => {
    const mutable = { ...selected, accountAccess: { ...selected.accountAccess,
      accountIds: [...selected.accountAccess.accountIds] }, scopes: [...selected.scopes] };
    const result = planExplicitGrantRefresh(mutable, app);
    expect(result).toEqual({
      ok: true, scopeChanged: false,
      next: {
        grantId: 'grant-a', appId: 'app-a', providerSubjectId: 'actor-a',
        accountAccess: { mode: 'selected', accountIds: ['account-a', 'account-b'] },
        scopes: ['accounts:read', 'transactions:read'],
      },
    });
    expect(selected.accountAccess.accountIds).toEqual(['account-b', 'account-a']);
    if (!result.ok || result.next.accountAccess.mode !== 'selected') throw new Error('valid selected fixture expected');
    expect(Object.isFrozen(result.next)).toBe(true);
    expect(Object.isFrozen(result.next.accountAccess)).toBe(true);
    expect(Object.isFrozen(result.next.accountAccess.accountIds)).toBe(true);
    expect(Object.isFrozen(result.next.scopes)).toBe(true);
    mutable.accountAccess.accountIds.push('unrelated-test-id');
    mutable.scopes.push('analytics:read');
    expect(result.next.accountAccess.accountIds).toEqual(['account-a', 'account-b']);
    expect(result.next.scopes).toEqual(['accounts:read', 'transactions:read']);
  });

  it('allows explicit scope reduction without altering account selection or restoring old scopes later', () => {
    const reduction = planExplicitGrantRefresh(selected, app, 'accounts:read');
    expect(reduction.ok).toBe(true);
    if (!reduction.ok) throw new Error('valid reduced scope fixture expected');
    expect(reduction.scopeChanged).toBe(true);
    expect(reduction.next.accountAccess).toEqual({ mode: 'selected', accountIds: ['account-a', 'account-b'] });
    expect(reduction.next.scopes).toEqual(['accounts:read']);
    expect(planExplicitGrantRefresh(reduction.next, app, 'accounts:read transactions:read')).toEqual({
      ok: false, reason: 'scope-not-within-current-grant-and-app',
    });
    expect(planExplicitGrantRefresh(reduction.next, app).ok).toBe(true);
  });

  it('uses the existing FinApp public scope canonicalization and matching write-implies-read semantics for explicit all', () => {
    const all = { ...selected, accountAccess: { mode: 'all' }, scopes: ['accounts:write', 'transactions:read'] };
    const result = planExplicitGrantRefresh(all, app, 'transactions:read,accounts:read accounts:read');
    expect(result).toEqual({
      ok: true, scopeChanged: true,
      next: { grantId: all.grantId, appId: all.appId, providerSubjectId: all.providerSubjectId,
        accountAccess: { mode: 'all' }, scopes: ['accounts:read', 'transactions:read'] },
    });
    const narrowed = { ...all, scopes: ['accounts:read'] };
    expect(planExplicitGrantRefresh(narrowed, app, 'accounts:write').ok).toBe(false);
    expect(planExplicitGrantRefresh(all, app, 'analytics:read').ok).toBe(false);
  });

  it('requires current server-stored selected grants and planned scopes to stay in the first read-only allowlist', () => {
    for (const scope of ['accounts:write', 'transactions:write', 'profile:read', 'analytics:read',
      'receipts:read', 'groups:read', 'webhooks:manage', 'export:read']) {
      expect(planExplicitGrantRefresh({ ...selected, scopes: ['accounts:read', scope] }, app, 'accounts:read')).toEqual({
        ok: false, reason: 'selected-grant-read-scope-not-supported',
      });
      expect(planExplicitGrantRefresh(selected, app, scope)).toEqual({
        ok: false, reason: 'selected-grant-read-scope-not-supported',
      });
    }
  });

  it('requires the plan to satisfy current app scope evidence too, without an automatic broader/smaller fallback', () => {
    const changedApp = { appId: app.appId, scopes: ['accounts:read'] };
    expect(planExplicitGrantRefresh(selected, changedApp)).toEqual({
      ok: false, reason: 'scope-not-within-current-grant-and-app',
    });
    expect(planExplicitGrantRefresh(selected, changedApp, 'accounts:read').ok).toBe(true);
    expect(planExplicitGrantRefresh(selected, { ...app, appId: 'other-app' })).toEqual({
      ok: false, reason: 'unverified-app-scope-metadata',
    });
  });

  it('never promotes a legacy, malformed, empty or duplicate account-access field to explicit authorization', () => {
    for (const value of [
      undefined, null, { mode: 'legacy' }, { mode: 'unknown' },
      { mode: 'all', accountIds: undefined },
      { mode: 'selected', accountIds: [] },
      { mode: 'selected', accountIds: ['account-a', 'account-a'] },
      { mode: 'selected', accountIds: [''] },
      { mode: 'selected', accountIds: ['a b'] },
      { mode: 'selected', accountIds: new Array(101).fill('account-a') },
    ]) expect(planExplicitGrantRefresh({ ...selected, accountAccess: value }, app)).toEqual({
      ok: false, reason: 'unverified-explicit-grant-metadata',
    });
    expect(planExplicitGrantRefresh({
      grantId: selected.grantId, appId: selected.appId,
      providerSubjectId: selected.providerSubjectId, scopes: selected.scopes,
    }, app).ok).toBe(false);
  });

  it('rejects unknown, empty or structurally invalid current/request scopes rather than silently dropping authority', () => {
    for (const scopes of [[], ['accounts:read', 'accounts:read'], ['not-a-scope'],
      [' accounts:read '], 'accounts:read', ['accounts:read', null]]) {
      expect(planExplicitGrantRefresh({ ...selected, scopes }, app).ok).toBe(false);
    }
    for (const request of ['', ' , ', 'accounts:read invalid:scope', ['accounts:read'], null,
      { scope: 'accounts:read', accountIds: ['account-a'] }, 'x'.repeat(4097)]) {
      expect(planExplicitGrantRefresh(selected, app, request)).toEqual({
        ok: false, reason: 'invalid-scope-request',
      });
    }
  });

  it('compares exact post-refresh identity, mode, selected set and planned scopes, not a connection label', () => {
    const planned = planExplicitGrantRefresh(selected, app, 'accounts:read');
    if (!planned.ok) throw new Error('synthetic grant must be valid');
    expect(isExplicitGrantRefreshContinuation(selected, app, 'accounts:read', planned.next)).toBe(true);
    expect(isExplicitGrantRefreshContinuation(selected, app, 'accounts:read',
      { ...planned.next, accountAccess: { mode: 'selected', accountIds: ['account-b', 'account-a'] } })).toBe(true);
    for (const changed of [
      { grantId: 'another-grant' }, { appId: 'another-app' }, { providerSubjectId: 'another-actor' },
      { accountAccess: { mode: 'all' } },
      { accountAccess: { mode: 'selected', accountIds: ['account-a'] } },
      { accountAccess: { mode: 'selected', accountIds: ['account-a', 'account-b', 'account-c'] } },
      { accountAccess: { mode: 'selected', accountIds: ['account-a', 'account-c'] } },
      { scopes: ['accounts:read', 'transactions:read'] }, { scopes: ['transactions:read'] },
      { scopes: ['accounts:read', 'accounts:write'] },
    ]) expect(isExplicitGrantRefreshContinuation(selected, app, 'accounts:read', { ...planned.next, ...changed })).toBe(false);
  });

  it('does not make the same-app same-actor second grant or new consent a continuation even when scopes match', () => {
    const first = planExplicitGrantRefresh(selected, app);
    const independent = { ...selected, grantId: 'grant-b', accountAccess: { mode: 'selected', accountIds: ['account-c'] } };
    const second = planExplicitGrantRefresh(independent, app);
    if (!first.ok || !second.ok) throw new Error('both synthetic plans must be valid');
    expect(isExplicitGrantRefreshContinuation(selected, app, undefined, second.next)).toBe(false);
    expect(isExplicitGrantRefreshContinuation(independent, app, undefined, first.next)).toBe(false);
    expect(isExplicitGrantRefreshContinuation(selected, app, undefined,
      { ...first.next, grantId: independent.grantId })).toBe(false);
  });

  it('never reads unsupported extra or credential-like fields and rejects accessor/sparse metadata', () => {
    let calls = 0;
    const extra = { ...selected, get privateUnrelatedField() { calls++; return 'synthetic-not-authority'; } };
    expect(planExplicitGrantRefresh(extra, app).ok).toBe(false);
    const getter = { ...selected, get scopes() { calls++; return selected.scopes; } };
    expect(planExplicitGrantRefresh(getter, app).ok).toBe(false);
    const sparse = new Array(2);
    Object.defineProperty(sparse, '0', { enumerable: true, get() { calls++; return 'account-a'; } });
    sparse[1] = 'account-b';
    expect(planExplicitGrantRefresh({ ...selected, accountAccess: { mode: 'selected', accountIds: sparse } }, app).ok)
      .toBe(false);
    const symbol = { ...selected, [Symbol('extra')]: 'no' };
    expect(planExplicitGrantRefresh(symbol, app).ok).toBe(false);
    expect(calls).toBe(0);
  });
});
