import { signedMinor } from '../../finance/transactionSign';
import { semanticLabels, type TransactionType } from '../../finance/transactionTypes';
import { isOrdinaryRecord as record, readOwnData as own, readDenseTransactionRows } from '../data';

export type TransactionWidgetMinor = bigint | string;

/** Authoritative personal transaction, adapted from FinApp's transactions:read data. */
export type TransactionWidgetItem = Readonly<{
  id: string;
  /** Stamp captured for the authorized request when this row was fetched. */
  displayStamp: TransactionWidgetDisplayStamp;
  accountId?: string | null;
  title: string;
  type: TransactionType;
  amountMinor: TransactionWidgetMinor | null;
  currency: string;
  accountLabel?: string | null;
  categoryLabel?: string | null;
  categoryIcon?: string | null;
  merchant?: string | null;
  dateLabel?: string | null;
  status?: string | null;
}>;

type ScopeLabels = Readonly<{
  accountLabel: string;
  periodLabel: string;
}>;

type SingleCurrency = Readonly<{ kind: 'single'; code: string }>;
type ScopeCurrency = SingleCurrency | Readonly<{ kind: 'mixed' }>;

export type TransactionWidgetScope = ScopeLabels &
  (
    | {
        readonly kind: 'selected-account';
        readonly accountId: string;
        readonly currency: SingleCurrency;
      }
    | {
        readonly kind: 'all-accounts';
        readonly accountId?: never;
        readonly currency: ScopeCurrency;
      }
  );

/** A caller-owned display identity and request generation, not a grant or a backend auth check. */
export type TransactionWidgetDisplayStamp = Readonly<{
  scopeKey: string;
  generation: string;
}>;

export type TransactionWidgetDisplayContext = Readonly<{
  scope: TransactionWidgetScope;
  displayStamp: TransactionWidgetDisplayStamp;
}>;

export type TransactionWidgetVisibleScope = ScopeLabels & {
  readonly kind: TransactionWidgetScope['kind'];
  readonly currency: ScopeCurrency;
};

export type TransactionWidgetFreshness = Readonly<{
  status: 'fresh' | 'stale' | 'unknown';
  asOfLabel?: string;
}>;

type Connected = { connection: 'connected' } & TransactionWidgetDisplayContext;

/** The caller owns grants, selected scope, pagination and freshness; this is not an API client. */
export type TransactionWidgetSnapshot =
  | (Connected & {
      status: 'ready' | 'partial';
      items: readonly TransactionWidgetItem[];
      freshness: TransactionWidgetFreshness;
      hasMore: boolean;
    })
  | (Connected & {
      status: 'loading' | 'empty' | 'error';
      items?: never;
      freshness?: never;
      hasMore?: never;
    })
  | {
      connection: 'disconnected' | 'revoked';
      status: 'unavailable';
      scope?: never;
      displayStamp?: never;
      items?: never;
      freshness?: never;
      hasMore?: never;
    };

export type TransactionWidgetFormatter = (
  amountMinor: TransactionWidgetMinor,
  currency: string,
) => string;

export type TransactionWidgetRow = Readonly<{
  id: string;
  title: string;
  type: TransactionType | null;
  amount: string;
  amountAvailable: boolean;
  currency: string;
  accountLabel: string;
  categoryLabel: string;
  categoryIcon?: string;
  dateLabel: string;
  metadata: string;
}>;

export type TransactionWidgetModel = Readonly<{
  connection: TransactionWidgetSnapshot['connection'];
  scope: TransactionWidgetVisibleScope | null;
  loading: boolean;
  statusMessage: string;
  freshnessMessage: string | null;
  rows: readonly TransactionWidgetRow[];
  hasMore: boolean;
}>;

function isNonblank(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value;
}

function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value) && value.length === 3;
}

function readScope(value: unknown): TransactionWidgetScope | null {
  if (!record(value)) return null;
  const kind = own(value, 'kind');
  const accountId = own(value, 'accountId');
  const accountLabel = own(value, 'accountLabel');
  const periodLabel = own(value, 'periodLabel');
  const currency = own(value, 'currency');
  if (!isNonblank(accountLabel) || !isNonblank(periodLabel) || !record(currency)) return null;
  const currencyKind = own(currency, 'kind');
  const code = own(currency, 'code');
  const currencyScope = currencyKind === 'single' && isCurrency(code)
    ? { kind: 'single' as const, code }
    : currencyKind === 'mixed' && code === undefined
      ? { kind: 'mixed' as const }
      : null;
  if (!currencyScope) return null;
  if (kind === 'selected-account' && isNonblank(accountId, 128) && currencyScope.kind === 'single')
    return { kind, accountId, accountLabel, periodLabel, currency: currencyScope };
  if (kind === 'all-accounts' && accountId === undefined)
    return { kind, accountLabel, periodLabel, currency: currencyScope };
  return null;
}

function readStamp(value: unknown): TransactionWidgetDisplayStamp | null {
  if (!record(value)) return null;
  const scopeKey = own(value, 'scopeKey');
  const generation = own(value, 'generation');
  return isNonblank(scopeKey) && isNonblank(generation, 128) ? { scopeKey, generation } : null;
}

function sameStamp(a: TransactionWidgetDisplayStamp, b: TransactionWidgetDisplayStamp): boolean {
  return a.scopeKey === b.scopeKey && a.generation === b.generation;
}

function sameScope(a: TransactionWidgetScope, b: TransactionWidgetScope): boolean {
  return a.kind === b.kind && a.accountId === b.accountId &&
    a.accountLabel === b.accountLabel && a.periodLabel === b.periodLabel &&
    a.currency.kind === b.currency.kind &&
    (a.currency.kind !== 'single' || b.currency.kind === 'single' && a.currency.code === b.currency.code);
}

function readContext(value: unknown): TransactionWidgetDisplayContext | null {
  if (!record(value)) return null;
  const scope = readScope(own(value, 'scope'));
  const displayStamp = readStamp(own(value, 'displayStamp'));
  return scope && displayStamp ? { scope, displayStamp } : null;
}

function eligibleRow(
  item: unknown,
  context: TransactionWidgetDisplayContext,
): item is Record<string, unknown> {
  if (!record(item)) return false;
  const stamp = readStamp(own(item, 'displayStamp'));
  const id = own(item, 'id');
  const currency = own(item, 'currency');
  if (!stamp || !sameStamp(stamp, context.displayStamp) || !isNonblank(id, 128) || !isCurrency(currency))
    return false;
  if (context.scope.kind === 'selected-account' && own(item, 'accountId') !== context.scope.accountId)
    return false;
  return context.scope.currency.kind !== 'single' || currency === context.scope.currency.code;
}

function supportedType(value: unknown): value is TransactionType {
  return (
    value === 'expense' ||
    value === 'income' ||
    value === 'transfer' ||
    value === 'refund' ||
    value === 'adjustment'
  );
}

const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;

function exactMinor(value: unknown): bigint | null {
  let minor: bigint;
  if (typeof value === 'bigint') minor = value;
  else {
    if (typeof value !== 'string' || value.length > 20 ||
        value.match(/^-?(?:0|[1-9][0-9]*)$/)?.[0] !== value) return null;
    try {
      minor = BigInt(value);
    } catch {
      return null;
    }
  }
  return minor >= MIN_INT64 && minor <= MAX_INT64 ? minor : null;
}

function label(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() && value.length <= 512 ? value : fallback;
}

function rowFrom(
  item: Record<string, unknown>,
  formatMinor: TransactionWidgetFormatter,
): TransactionWidgetRow {
  const inputType = own(item, 'type');
  const type = supportedType(inputType) ? inputType : null;
  const minor = exactMinor(own(item, 'amountMinor'));
  // eligibleRow checked the exact own id/currency and display stamp before metadata is read.
  const currency = own(item, 'currency') as string;
  let amount = 'Unavailable';
  let amountAvailable = false;
  if (minor !== null && type !== null) {
    try {
      const formatted = formatMinor(signedMinor(minor, type), currency);
      if (typeof formatted === 'string' && formatted.trim()) {
        amount = formatted;
        amountAvailable = true;
      }
    } catch {
      // An unknown currency or invalid amount is never a zero or a raw minor-unit balance.
    }
  }
  const accountLabel = label(own(item, 'accountLabel'), 'Account unavailable');
  const categoryLabel = label(own(item, 'categoryLabel'), 'Category unavailable');
  return {
    id: own(item, 'id') as string,
    title: label(own(item, 'title'), 'Transaction'),
    type,
    amount,
    amountAvailable,
    currency,
    accountLabel,
    categoryLabel,
    categoryIcon: label(own(item, 'categoryIcon'), '') || undefined,
    dateLabel: label(own(item, 'dateLabel'), 'Date unavailable'),
    metadata: [
      type ? semanticLabels[type] : 'Type unavailable',
      currency,
      accountLabel,
      categoryLabel,
      label(own(item, 'merchant'), ''),
      label(own(item, 'status'), ''),
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

const unavailableSelection = (): TransactionWidgetModel => ({
  connection: 'connected',
  scope: null,
  loading: false,
  statusMessage: 'Transactions are unavailable for this selection.',
  freshnessMessage: null,
  rows: [],
  hasMore: false,
});

/**
 * Derive visible rows from an already-authorized snapshot and independently owned current request.
 * Display stamps defend against stale responses and mixed pages, not malicious or unauthorized callers.
 */
export function buildTransactionWidgetModel(
  snapshot: TransactionWidgetSnapshot,
  displayContext: TransactionWidgetDisplayContext | null,
  formatMinor: TransactionWidgetFormatter,
): TransactionWidgetModel {
  const raw = record(snapshot) ? snapshot : null;
  if (!raw || own(raw, 'connection') !== 'connected') {
    const connection = raw && own(raw, 'connection') === 'revoked' ? 'revoked' : 'disconnected';
    return {
      connection,
      scope: null,
      loading: false,
      statusMessage:
        connection === 'revoked'
          ? 'FinApp access has been revoked.'
          : 'Connect FinApp to view transactions.',
      freshnessMessage: null,
      rows: [],
      hasMore: false,
    };
  }
  const active = readContext(displayContext);
  const received = readContext(raw);
  if (
    !active || !received ||
    !sameStamp(active.displayStamp, received.displayStamp) ||
    !sameScope(active.scope, received.scope)
  ) return unavailableSelection();

  const { kind, accountLabel, periodLabel, currency } = active.scope;
  const status = own(raw, 'status');
  const base = {
    connection: 'connected' as const,
    scope: { kind, accountLabel, periodLabel, currency },
    loading: status === 'loading',
  };
  if (status !== 'ready' && status !== 'partial') {
    if (status !== 'loading' && status !== 'empty' && status !== 'error')
      return unavailableSelection();
    return {
      ...base,
      statusMessage:
        status === 'loading'
          ? 'Loading transactions…'
          : status === 'empty'
            ? 'No transactions in this scope.'
            : 'Unable to load transactions.',
      freshnessMessage: null,
      rows: [],
      hasMore: false,
    };
  }

  const items = readDenseTransactionRows(own(raw, 'items'));
  const freshness = own(raw, 'freshness');
  const hasMore = own(raw, 'hasMore');
  const freshnessStatus = record(freshness) ? own(freshness, 'status') : undefined;
  if (
    items === null || typeof hasMore !== 'boolean' ||
    (freshnessStatus !== 'fresh' && freshnessStatus !== 'stale' && freshnessStatus !== 'unknown')
  ) return unavailableSelection();

  const ids = new Set<string>();
  let partial = status === 'partial';
  const rows: TransactionWidgetRow[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!eligibleRow(item, active)) {
      partial = true;
      continue;
    }
    const id = own(item, 'id') as string;
    if (ids.has(id)) {
      partial = true;
      continue;
    }
    ids.add(id);
    const row = rowFrom(item, formatMinor);
    if (!row.amountAvailable || row.type === null) partial = true;
    rows.push(row);
  }
  const counts = rows.length === 1 ? '1 transaction' : `${rows.length} transactions`;
  const statusMessage = partial
    ? `${counts} shown; some transaction data is unavailable.`
    : rows.length
      ? `${counts} shown.`
      : hasMore
        ? 'No transactions on this page; more results may be available.'
        : 'No transactions in this scope.';
  const freshnessMessage =
    freshnessStatus === 'stale'
      ? 'Data may be out of date.'
      : freshnessStatus === 'unknown'
        ? 'Data freshness unknown.'
        : 'Latest available data.';
  const asOf = record(freshness) ? label(own(freshness, 'asOfLabel'), '') : '';
  return {
    ...base,
    statusMessage,
    freshnessMessage: asOf ? `${freshnessMessage} Updated ${asOf}.` : freshnessMessage,
    rows,
    hasMore,
  };
}
