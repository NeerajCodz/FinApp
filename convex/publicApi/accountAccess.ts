/**
 * Account-access contracts for a future resource-scoped public API grant.
 * These helpers do not authorize requests and are not wired into the gateway.
 * Callers must read ownership and lifecycle evidence from the server, not the client.
 */
import type { Doc } from '../_generated/dataModel';
import type { RouteDef } from './routes';
import { hasScope, isApiScope, type ApiScope } from './scopes';

export const MAX_SELECTED_ACCOUNTS = 100;

export type AccountAccessGrant =
  | Readonly<{ mode: 'legacy' }>
  | Readonly<{ mode: 'all' }>
  | Readonly<{ mode: 'selected'; accountIds: readonly string[] }>;

export type ExplicitAccountAccessGrant = Exclude<AccountAccessGrant, { mode: 'legacy' }>;

type AccountEvidence = Pick<
  Doc<'accounts'>,
  '_id' | 'ownerId' | 'archivedAt' | 'trashedAt' | 'purgingAt'
>;

type TransactionEvidence = Pick<
  Doc<'transactions'>,
  | 'ownerId'
  | 'accountId'
  | 'transferAccountId'
  | 'groupId'
  | 'type'
  | 'status'
  | 'deletedAt'
  | 'trashedWith'
>;

type ReadRoute = Pick<RouteDef, 'id' | 'path' | 'method' | 'kind' | 'scope'>;

const LEGACY = Object.freeze({ mode: 'legacy' } as const);
const ALL = Object.freeze({ mode: 'all' } as const);

/** Same syntactic bound as routes.docId; the caller must also resolve an actual Convex id. */
function isAccountId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 64 &&
    !/[^A-Za-z0-9_-]/.test(value)
  );
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]) {
  return (
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

/**
 * Only an absent persisted field (or the explicit legacy discriminant) is legacy.
 * Malformed values return null, never a broader mode. Canonical selections are copied
 * and frozen so a caller cannot mutate the grant after validation.
 */
export function parseAccountAccessGrant(value: unknown): AccountAccessGrant | null {
  if (value === undefined) return LEGACY;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.mode === 'legacy' && hasExactKeys(record, ['mode'])) return LEGACY;
  if (record.mode === 'all' && hasExactKeys(record, ['mode'])) return ALL;
  if (
    record.mode !== 'selected' ||
    !hasExactKeys(record, ['mode', 'accountIds']) ||
    !Array.isArray(record.accountIds) ||
    record.accountIds.length === 0 ||
    record.accountIds.length > MAX_SELECTED_ACCOUNTS
  )
    return null;
  const ids = new Set<string>();
  for (const id of record.accountIds) {
    if (!isAccountId(id) || ids.has(id)) return null;
    ids.add(id);
  }
  return Object.freeze({
    mode: 'selected',
    accountIds: Object.freeze([...ids].sort()),
  });
}

/** New account-specific authorizations must be explicit; legacy is not an opt-in. */
export function parseExplicitAccountAccessGrant(value: unknown): ExplicitAccountAccessGrant | null {
  const grant = parseAccountAccessGrant(value);
  return grant && grant.mode !== 'legacy' ? grant : null;
}

function permitsAccount(
  grant: ExplicitAccountAccessGrant,
  actorId: string,
  account: AccountEvidence | null | undefined,
) {
  return Boolean(
    account &&
    actorId &&
    account.ownerId === actorId &&
    isAccountId(account._id) &&
    account.archivedAt === undefined &&
    account.trashedAt === undefined &&
    account.purgingAt === undefined &&
    (grant.mode === 'all' || grant.accountIds.includes(account._id)),
  );
}

/**
 * The explicit grant and authoritative account ownership must both permit the row.
 * A legacy or malformed grant is not eligible under this future policy.
 */
export function isGrantedAccountEligible(
  value: unknown,
  actorId: string,
  account: AccountEvidence | null | undefined,
): boolean {
  const grant = parseExplicitAccountAccessGrant(value);
  return grant !== null && permitsAccount(grant, actorId, account);
}

/** Validate the complete selection, including that every requested id resolved once. */
export function isSelectedAccountGrantEligible(
  value: unknown,
  actorId: string,
  accounts: readonly AccountEvidence[],
): boolean {
  const grant = parseExplicitAccountAccessGrant(value);
  if (!grant || grant.mode !== 'selected' || accounts.length !== grant.accountIds.length)
    return false;
  const seen = new Set<string>();
  for (const account of accounts) {
    if (!permitsAccount(grant, actorId, account) || seen.has(account._id)) return false;
    seen.add(account._id);
  }
  return grant.accountIds.every((id) => seen.has(id));
}

const SELECTED_READ_ROUTES = new Map<string, { path: string; scope: ApiScope }>([
  ['listAccounts', { path: '/accounts', scope: 'accounts:read' }],
  ['getAccount', { path: '/accounts/{accountId}', scope: 'accounts:read' }],
  ['listTransactions', { path: '/transactions', scope: 'transactions:read' }],
  ['getTransaction', { path: '/transactions/{transactionId}', scope: 'transactions:read' }],
]);

/**
 * Narrow future selected-account route allowlist. Eligibility is necessary, not sufficient:
 * execution must separately enforce resource identities and explicit safe projections.
 * Existing type scopes still apply, including the documented write-implies-read rule;
 * no write, webhook, export, analytics or unrestricted route is eligible.
 */
export function isSelectedAccountReadRouteEligible(
  value: unknown,
  route: ReadRoute,
  scopes: readonly string[],
): boolean {
  const grant = parseExplicitAccountAccessGrant(value);
  const allowed = SELECTED_READ_ROUTES.get(route.id);
  return Boolean(
    grant?.mode === 'selected' &&
    allowed &&
    route.path === allowed.path &&
    route.method === 'GET' &&
    route.kind === 'query' &&
    route.scope === allowed.scope &&
    scopes.every(isApiScope) &&
    hasScope(scopes, allowed.scope),
  );
}

/**
 * Personal active transaction evidence only. Transfers require both real account rows
 * to be eligible under the same grant; checking projected summary rows is insufficient.
 * Null/unknown associations, group expenses, voids and soft deletions are ineligible.
 */
export function isGrantedTransactionEligible(
  value: unknown,
  actorId: string,
  transaction: TransactionEvidence | null | undefined,
  sourceAccount: AccountEvidence | null | undefined,
  transferAccount?: AccountEvidence | null,
): boolean {
  const grant = parseExplicitAccountAccessGrant(value);
  if (
    !grant ||
    !transaction ||
    transaction.ownerId !== actorId ||
    transaction.groupId !== undefined ||
    transaction.deletedAt !== undefined ||
    transaction.trashedWith !== undefined ||
    (transaction.status !== 'pending' && transaction.status !== 'posted') ||
    !sourceAccount ||
    transaction.accountId !== sourceAccount._id ||
    !permitsAccount(grant, actorId, sourceAccount)
  )
    return false;
  if (transaction.type === 'transfer') {
    return Boolean(
      transferAccount &&
      transaction.transferAccountId === transferAccount._id &&
      transferAccount._id !== sourceAccount._id &&
      permitsAccount(grant, actorId, transferAccount),
    );
  }
  return (
    (transaction.type === 'expense' ||
      transaction.type === 'income' ||
      transaction.type === 'refund' ||
      transaction.type === 'adjustment') &&
    transaction.transferAccountId === undefined &&
    transferAccount == null
  );
}
