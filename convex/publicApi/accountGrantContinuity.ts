/**
 * Future explicit account-grant refresh continuity for FinApp public REST OAuth.
 * A metadata-only contract, not a credential verifier, consent endpoint or token issuer.
 * The caller must obtain all evidence inside the same authenticated server transaction;
 * #520 execution-time authorization and #514 real persisted grants remain prerequisites.
 * Never pass an entire credential document or client-provided account filter here.
 */
import { MAX_SELECTED_ACCOUNTS, parseExplicitAccountAccessGrant, type ExplicitAccountAccessGrant } from './accountAccess';
import { API_SCOPES, isApiScope, normalizeScopes, parseScopes, scopesOutside, type ApiScope } from './scopes';

type GrantIdentity = Readonly<{
  grantId: string;
  appId: string;
  providerSubjectId: string;
}>;

/** Narrow server-owned projection of future developerAppGrants fields; not an existing REST response. */
export type ExplicitGrantAuthorityMetadata = GrantIdentity & Readonly<{
  accountAccess: ExplicitAccountAccessGrant;
  scopes: readonly ApiScope[];
}>;

export type AppScopeMetadata = Readonly<{
  appId: string;
  scopes: readonly ApiScope[];
}>;

export type ExplicitRefreshPlan =
  | Readonly<{
      ok: true;
      /** Account mode and exact selected set remain immutable for this grant's refresh. */
      next: ExplicitGrantAuthorityMetadata;
      scopeChanged: boolean;
    }>
  | Readonly<{
      ok: false;
      reason:
        | 'unverified-explicit-grant-metadata'
        | 'unverified-app-scope-metadata'
        | 'selected-grant-read-scope-not-supported'
        | 'invalid-scope-request'
        | 'scope-not-within-current-grant-and-app';
    }>;

const selectedReadScopes = new Set<ApiScope>(['accounts:read', 'transactions:read']);

/**
 * Only plain exact own-data records are accepted. Accessor properties, symbols and extra
 * fields (including actual credential fields) are rejected, never inspected or returned.
 */
function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const actual = Reflect.ownKeys(value);
    if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key))) return null;
    const projected: Record<string, unknown> = {};
    for (const key of keys) {
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field?.enumerable || !Object.prototype.hasOwnProperty.call(field, 'value')) return null;
      projected[key] = field.value;
    }
    return projected;
  } catch { return null; }
}

function dense(value: unknown, maximum: number): unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 1 || length > maximum ||
      Reflect.ownKeys(value).length !== length + 1) return null;
    const rows: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const key = Object.getOwnPropertyDescriptor(value, String(i));
      if (!key?.enumerable || !Object.prototype.hasOwnProperty.call(key, 'value')) return null;
      rows.push(key.value);
    }
    return rows;
  } catch { return null; }
}

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[^A-Za-z0-9_-]/.test(value);
}

function accountAccessOf(value: unknown): ExplicitAccountAccessGrant | null {
  const all = exactRecord(value, ['mode']);
  if (all?.mode === 'all') return parseExplicitAccountAccessGrant({ mode: 'all' });
  const selected = exactRecord(value, ['mode', 'accountIds']);
  if (selected?.mode !== 'selected') return null;
  // The actual explicit-account parser owns ID validity, duplicate rejection and canonical sorting.
  const accountIds = dense(selected.accountIds, MAX_SELECTED_ACCOUNTS);
  return accountIds ? parseExplicitAccountAccessGrant({ mode: 'selected', accountIds }) : null;
}

function strictStoredScopes(value: unknown): readonly ApiScope[] | null {
  const raw = dense(value, API_SCOPES.length);
  if (!raw || !raw.every((scope): scope is ApiScope => typeof scope === 'string' && isApiScope(scope)) ||
    new Set(raw).size !== raw.length) return null;
  return Object.freeze(normalizeScopes(raw));
}

function authorityOf(raw: unknown): ExplicitGrantAuthorityMetadata | null {
  const row = exactRecord(raw, ['grantId', 'appId', 'providerSubjectId', 'accountAccess', 'scopes']);
  if (!row || !id(row.grantId) || !id(row.appId) || !id(row.providerSubjectId)) return null;
  const accountAccess = accountAccessOf(row.accountAccess);
  const scopes = strictStoredScopes(row.scopes);
  if (!accountAccess || !scopes) return null;
  return Object.freeze({ grantId: row.grantId, appId: row.appId, providerSubjectId: row.providerSubjectId,
    accountAccess, scopes });
}

function appOf(raw: unknown): AppScopeMetadata | null {
  const row = exactRecord(raw, ['appId', 'scopes']);
  if (!row || !id(row.appId)) return null;
  const scopes = strictStoredScopes(row.scopes);
  return scopes ? Object.freeze({ appId: row.appId, scopes }) : null;
}

function sameScopes(a: readonly ApiScope[], b: readonly ApiScope[]): boolean {
  return a.length === b.length && a.every((scope, index) => scope === b[index]);
}

function sameAccountAccess(a: ExplicitAccountAccessGrant, b: ExplicitAccountAccessGrant): boolean {
  if (a.mode === 'all' || b.mode === 'all') return a.mode === b.mode;
  return a.accountIds.length === b.accountIds.length &&
    a.accountIds.every((id, index) => id === b.accountIds[index]);
}

function selectedReadOnly(grant: ExplicitAccountAccessGrant, scopes: readonly ApiScope[]): boolean {
  return grant.mode !== 'selected' || scopes.every(scope => selectedReadScopes.has(scope));
}

/**
 * Plans one refresh's scope reduction for a previously explicit persisted grant.
 * The actual refresh input is only scope (or omitted). There is deliberately
 * no account-access input, no legacy migration and no app/actor/grant switch.
 */
export function planExplicitGrantRefresh(
  currentGrantMetadata: unknown,
  currentAppMetadata: unknown,
  requestedScope?: unknown,
): ExplicitRefreshPlan {
  const grant = authorityOf(currentGrantMetadata);
  if (!grant) return { ok: false, reason: 'unverified-explicit-grant-metadata' };
  const app = appOf(currentAppMetadata);
  if (!app || app.appId !== grant.appId) return { ok: false, reason: 'unverified-app-scope-metadata' };
  // A malformed selected grant with broad scopes does not become trusted merely by reducing it.
  if (!selectedReadOnly(grant.accountAccess, grant.scopes)) {
    return { ok: false, reason: 'selected-grant-read-scope-not-supported' };
  }
  let nextScopes = grant.scopes;
  if (requestedScope !== undefined) {
    // The actual public API refresh takes an optional scope string, not a list/object/choice.
    if (typeof requestedScope !== 'string' || requestedScope.length > 4096) {
      return { ok: false, reason: 'invalid-scope-request' };
    }
    const parsed = parseScopes(requestedScope);
    if (!parsed.ok || !parsed.scopes.length) return { ok: false, reason: 'invalid-scope-request' };
    nextScopes = Object.freeze(parsed.scopes);
  }
  if (!selectedReadOnly(grant.accountAccess, nextScopes)) {
    return { ok: false, reason: 'selected-grant-read-scope-not-supported' };
  }
  // Omitted scope keeps the original selection only if it still satisfies both grants.
  // Explicit all-mode follows existing matching write-implies-read semantics.
  if (scopesOutside(nextScopes, grant.scopes).length ||
    scopesOutside(nextScopes, app.scopes).length) {
    return { ok: false, reason: 'scope-not-within-current-grant-and-app' };
  }
  return Object.freeze({
    ok: true,
    next: Object.freeze({ ...grant, scopes: nextScopes }),
    scopeChanged: !sameScopes(grant.scopes, nextScopes),
  });
}

/**
 * Compares a server-observed post-refresh metadata projection to the exact planned continuation.
 * It is not evidence that credentials were replaced or that the account-grant revision is current.
 * A new consent must create a new grant, not change an existing refresh selection.
 */
export function isExplicitGrantRefreshContinuation(
  before: unknown,
  app: unknown,
  requestedScope: unknown,
  after: unknown,
): boolean {
  const planned = planExplicitGrantRefresh(before, app, requestedScope);
  if (!planned.ok) return false;
  const result = authorityOf(after);
  return result !== null &&
    result.grantId === planned.next.grantId && result.appId === planned.next.appId &&
    result.providerSubjectId === planned.next.providerSubjectId &&
    sameAccountAccess(result.accountAccess, planned.next.accountAccess) &&
    sameScopes(result.scopes, planned.next.scopes);
}
