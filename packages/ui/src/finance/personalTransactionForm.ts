import { parseMinor, minorToDecimal } from './money';
import { personalItemsState, type LineItemDraft } from './lineItems';
import { rescaleReceiptFields, type ReceiptFormFields } from '../ai/receiptScan';
import type { TransactionFormOption, TransactionFormType } from './useTransactionFormViewModel';

export const MAX_TRANSACTION_AMOUNT_MINOR = 9_223_372_036_854_775_807n;
export const TRANSACTION_FORM_TYPES: readonly TransactionFormType[] = [
  'expense',
  'income',
  'transfer',
];

export type TransactionWriteOptions = {
  recordId?: string;
  clientMutationId?: string;
  dependencies?: readonly string[];
  baseUpdatedAt?: number;
  deviceId?: string;
};

export type CommitTransactionWrite = (
  userId: string,
  entityType: 'transaction' | 'category' | 'account',
  operation: string,
  record: Record<string, unknown> & { id?: string; _id?: string },
  payload: Record<string, unknown>,
  options?: TransactionWriteOptions,
) => Promise<string>;

export type PersonalRecordLike = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  ownerId?: string;
  updatedAt?: number;
};

export type PersonalProfileRecord = PersonalRecordLike & {
  defaultCurrency?: string;
  defaultAccountId?: string | null;
  defaultExpenseCategoryId?: string | null;
  defaultIncomeCategoryId?: string | null;
};

export type PersonalAccountRecord = PersonalRecordLike & {
  name?: string;
  currency?: string;
  archivedAt?: number;
};

export type PersonalCategoryRecord = PersonalRecordLike & {
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  archivedAt?: number;
};

export type PersonalTransactionRecord = PersonalRecordLike & {
  title?: string;
  note?: string;
  merchant?: string;
  type?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  accountId?: string;
  categoryId?: string;
  transferAccountId?: string;
  occurredAt?: number;
  hasTime?: boolean;
  status?: string;
  deletedAt?: number;
  groupId?: string;
  items?: unknown;
};

export type TransactionQueryParams = {
  type?: string | null;
  amount?: string | null;
  accountId?: string | null;
  categoryId?: string | null;
  destinationId?: string | null;
  occurredAt?: string | null;
  hasTime?: string | null;
  note?: string | null;
  title?: string | null;
  merchant?: string | null;
  hasAccountParam?: boolean;
  hasCategoryParam?: boolean;
};

export function aliasesOf(record: PersonalRecordLike | undefined | null): string[] {
  if (!record) return [];
  return [record.id, record._id, record.cloudId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
}

export function matchesId(
  record: PersonalRecordLike | undefined | null,
  id: string | undefined | null,
): boolean {
  return Boolean(id) && aliasesOf(record).includes(id!);
}

export function idOf(record: PersonalRecordLike): string {
  return String(record.id ?? record._id ?? record.cloudId ?? '');
}

export function cloudIdOf(record: PersonalRecordLike): string | undefined {
  return [record.cloudId, record._id].find(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
}

export function localDependency(
  entity: 'account' | 'category',
  record: PersonalRecordLike,
): string | null {
  const id = idOf(record);
  return record.cloudId || record._id || !id ? null : `${entity}:${id}`;
}

export function belongsToOwner(record: PersonalRecordLike, userId: string): boolean {
  return typeof record.ownerId !== 'string' || record.ownerId === userId;
}

export function findRecordByAlias<T extends PersonalRecordLike>(
  records: readonly T[],
  id: string | undefined | null,
): T | undefined {
  if (!id) return undefined;
  return records.find((item) => matchesId(item, id));
}

export function isSameRecord(
  a: PersonalRecordLike | undefined | null,
  b: PersonalRecordLike | undefined | null,
): boolean {
  if (!a || !b) return false;
  const bAliases = aliasesOf(b);
  return aliasesOf(a).some((alias) => bAliases.includes(alias));
}

export function isValidTransferPair(
  source: PersonalAccountRecord | undefined | null,
  destination: PersonalAccountRecord | undefined | null,
): boolean {
  return Boolean(
    source &&
    destination &&
    destination.currency === source.currency &&
    !isSameRecord(source, destination),
  );
}

export function resolveDefaultAccount<T extends PersonalAccountRecord>(
  accounts: readonly T[],
  profile: PersonalProfileRecord | undefined,
  accountId: string,
  respectExplicitOverride = false,
): T | undefined {
  const explicit = findRecordByAlias(accounts, accountId);
  if (explicit) return explicit;
  if (respectExplicitOverride) return undefined;
  const fromProfile = profile?.defaultAccountId
    ? findRecordByAlias(accounts, profile.defaultAccountId)
    : undefined;
  if (fromProfile) return fromProfile;
  const preferredCurrency = accounts.find((item) => item.currency === profile?.defaultCurrency);
  return preferredCurrency ?? accounts[0];
}

export function resolveDefaultCategory<T extends PersonalCategoryRecord>(
  categories: readonly T[],
  profile: PersonalProfileRecord | undefined,
  type: TransactionFormType,
  categoryId: string,
  respectExplicitOverride = false,
): T | undefined {
  const explicit = findRecordByAlias(categories, categoryId);
  if (explicit) return explicit;
  if (type === 'transfer' || respectExplicitOverride) return undefined;
  const defaultId =
    type === 'income' ? profile?.defaultIncomeCategoryId : profile?.defaultExpenseCategoryId;
  const fromProfile = defaultId ? findRecordByAlias(categories, defaultId) : undefined;
  if (fromProfile) return fromProfile;
  const matchingKind = categories.find((item) => item.kind === type);
  return matchingKind ?? categories[0];
}

export function parseTransactionAmountMinor(
  amount: string,
  currency: string,
  itemsError?: string | null,
): bigint | null {
  if (itemsError) return null;
  try {
    const value = parseMinor(amount, currency);
    if (value <= 0n || value > MAX_TRANSACTION_AMOUNT_MINOR) return null;
    return value;
  } catch {
    return null;
  }
}

export function isValidOccurredAt(occurredAt: number): boolean {
  return Number.isFinite(occurredAt);
}

export function defaultNoonTimestamp(now: Date = new Date()): number {
  const date = new Date(now.getTime());
  date.setHours(12, 0, 0, 0);
  return date.getTime();
}

export function initialOccurredAtFromParam(
  occurredAtParam: string | null | undefined,
  now: Date = new Date(),
): number {
  const parsed = Number(occurredAtParam);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return defaultNoonTimestamp(now);
}

export function toggleHasTimeTimestamp(
  occurredAt: number,
  enabled: boolean,
  now: Date = new Date(),
): number {
  const date = new Date(occurredAt);
  if (enabled) {
    date.setHours(now.getHours(), now.getMinutes(), 0, 0);
  } else {
    date.setHours(12, 0, 0, 0);
  }
  return date.getTime();
}

export function isTransactionFormType(
  value: string | null | undefined,
): value is TransactionFormType {
  return Boolean(value && TRANSACTION_FORM_TYPES.includes(value as TransactionFormType));
}

export function asTransactionMinor(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

export function formatTransactionAmountInput(value: unknown, currency: string): string {
  return minorToDecimal(asTransactionMinor(value), currency);
}

export function applyReceiptFormFields(
  fields: ReceiptFormFields,
  currentOccurredAt: number,
  currentHasTime: boolean,
  currentCategoryId: string,
) {
  return {
    type: 'expense' as TransactionFormType,
    title: fields.title,
    merchant: fields.merchant,
    occurredAt: fields.occurredAt !== null ? fields.occurredAt : currentOccurredAt,
    hasTime: fields.occurredAt !== null ? false : currentHasTime,
    amount: fields.amount,
    items: fields.rows,
    categoryId: fields.categoryId ? fields.categoryId : currentCategoryId,
  };
}

export function rescaleReceiptFormAmounts(
  amount: string,
  items: readonly LineItemDraft[] | null,
  fromCurrency: string,
  toCurrency: string,
): { amount: string; items: LineItemDraft[] | null } {
  const next = rescaleReceiptFields(amount, items ?? [], fromCurrency, toCurrency);
  return {
    amount: next.amount,
    items: items !== null ? next.rows : null,
  };
}

export function isSupportedPersonalTransaction(
  transaction: PersonalTransactionRecord | undefined,
): boolean {
  return Boolean(
    transaction &&
    !transaction.groupId &&
    ['expense', 'income', 'transfer'].includes(String(transaction.type)),
  );
}

export function resolveEditUnavailableMessage(args: {
  loading: boolean;
  dataError?: string | null;
  transaction: PersonalTransactionRecord | undefined;
}): string | undefined {
  const { loading, dataError, transaction } = args;
  if (loading || dataError) return undefined;
  const supported = isSupportedPersonalTransaction(transaction);
  if (transaction && transaction.deletedAt === undefined && supported) return undefined;
  return transaction?.groupId || (transaction && !supported)
    ? 'Shared, split, refund, and adjustment records retain their transaction semantics and cannot be edited here.'
    : 'This transaction is unavailable.';
}

export function mapAccountOptions(
  accounts: readonly PersonalAccountRecord[],
  formatAccountName?: (name: string) => string,
): TransactionFormOption[] {
  return accounts.map((item) => {
    const rawName = String(item.name ?? 'Account');
    return {
      id: idOf(item),
      name: formatAccountName ? formatAccountName(rawName) : rawName,
      currency: item.currency,
    };
  });
}

export function mapCategoryOptions(
  categories: readonly PersonalCategoryRecord[],
): TransactionFormOption[] {
  return categories.map((item) => ({
    id: idOf(item),
    name: String(item.name ?? 'Category'),
    icon: typeof item.icon === 'string' ? item.icon : undefined,
  }));
}

export type TransactionCreateInput = {
  userId: string | null | undefined;
  type: TransactionFormType;
  account: PersonalAccountRecord | undefined;
  category: PersonalCategoryRecord | undefined;
  destination: PersonalAccountRecord | undefined;
  title: string;
  amount: string;
  merchant: string;
  note: string;
  occurredAt: number;
  hasTime: boolean;
  items: readonly LineItemDraft[] | null;
  formatAccountName?: (name: string) => string;
  now?: number;
};

export type TransactionCreateValidation =
  | { ok: false; error: string }
  | {
      ok: true;
      userId: string;
      account: PersonalAccountRecord;
      category: PersonalCategoryRecord | undefined;
      destination: PersonalAccountRecord | undefined;
      amountMinor: bigint;
      currency: string;
      items: ReturnType<typeof personalItemsState>['items'];
    };

export function validateTransactionCreate(
  input: TransactionCreateInput,
): TransactionCreateValidation {
  if (!input.userId) return { ok: false, error: 'Sign in before creating a transaction.' };
  if (!input.account) return { ok: false, error: 'Choose an available account.' };
  if (input.type === 'transfer' && !isValidTransferPair(input.account, input.destination)) {
    return { ok: false, error: 'Choose a different destination account with the same currency.' };
  }
  if (input.type !== 'transfer' && !input.category) {
    return { ok: false, error: 'Choose an available category.' };
  }
  if (!isValidOccurredAt(input.occurredAt)) {
    return { ok: false, error: 'Choose a valid transaction date.' };
  }
  const currency = input.account.currency ?? 'INR';
  const itemsState = personalItemsState(
    input.type === 'transfer' ? null : input.items,
    currency,
    input.amount,
  );
  if (itemsState.error) return { ok: false, error: itemsState.error };
  const amountMinor = parseTransactionAmountMinor(itemsState.amount, currency);
  if (!amountMinor) return { ok: false, error: 'Enter a positive valid amount.' };
  return {
    ok: true,
    userId: input.userId,
    account: input.account,
    category: input.type === 'transfer' ? undefined : input.category,
    destination: input.type === 'transfer' ? input.destination : undefined,
    amountMinor,
    currency,
    items: itemsState.items,
  };
}

export function buildTransactionCreateWrite(input: TransactionCreateInput) {
  const validated = validateTransactionCreate(input);
  if (!validated.ok) throw new Error(validated.error);

  const { userId, account, category, destination, amountMinor, currency, items } = validated;
  const accountRecordId = idOf(account);
  const categoryRecordId = category ? idOf(category) : undefined;
  const destinationRecordId = destination ? idOf(destination) : undefined;
  const trimmedMerchant = input.merchant.trim();
  const trimmedNote = input.note.trim();
  const destinationName = destination?.name
    ? input.formatAccountName
      ? input.formatAccountName(destination.name)
      : destination.name
    : 'account';
  const transactionTitle =
    input.type === 'transfer'
      ? `Transfer to ${destinationName}`
      : input.title.trim() || trimmedNote || category?.name || 'Transaction';

  const payload: Record<string, unknown> = {
    accountId: accountRecordId,
    type: input.type,
    amountMinor,
    currency,
    ...(categoryRecordId ? { categoryId: categoryRecordId } : {}),
    ...(destinationRecordId ? { transferAccountId: destinationRecordId } : {}),
    title: transactionTitle,
    ...(trimmedMerchant ? { merchant: trimmedMerchant } : {}),
    ...(trimmedNote ? { note: trimmedNote } : {}),
    occurredAt: input.occurredAt,
    hasTime: input.hasTime,
    ...(items.length ? { items } : {}),
  };

  const record: Record<string, unknown> & { id?: string; _id?: string } = {
    ...payload,
    ownerId: userId,
    status: 'posted',
    createdAt: input.now ?? Date.now(),
  };

  const dependencies = [
    localDependency('account', account),
    category ? localDependency('category', category) : null,
    destination ? localDependency('account', destination) : null,
  ].filter((value): value is string => value !== null);

  return {
    record,
    payload,
    options: { dependencies } as TransactionWriteOptions,
  };
}

export type TransactionEditInput = {
  userId: string | null | undefined;
  transaction: PersonalTransactionRecord | undefined;
  type: TransactionFormType;
  account: PersonalAccountRecord | undefined;
  category: PersonalCategoryRecord | undefined;
  destination: PersonalAccountRecord | undefined;
  title: string;
  amount: string;
  merchant: string;
  note: string;
  occurredAt: number;
  hasTime: boolean;
  items: readonly LineItemDraft[] | null;
};

export type TransactionEditValidation =
  | { ok: false; error: string }
  | {
      ok: true;
      userId: string;
      transaction: PersonalTransactionRecord;
      account: PersonalAccountRecord;
      category: PersonalCategoryRecord | undefined;
      destination: PersonalAccountRecord | undefined;
      amountMinor: bigint;
      currency: string;
      items: ReturnType<typeof personalItemsState>['items'];
    };

export function validateTransactionEdit(input: TransactionEditInput): TransactionEditValidation {
  if (!input.userId || !input.transaction || !input.account) {
    return { ok: false, error: 'Choose an available account.' };
  }
  if (input.type !== 'transfer' && !input.title.trim()) {
    return { ok: false, error: 'Enter a transaction title.' };
  }
  if (input.type === 'transfer') {
    if (!isValidTransferPair(input.account, input.destination)) {
      return { ok: false, error: 'Choose a different destination account with the same currency.' };
    }
  } else if (!input.category) {
    return { ok: false, error: 'Choose a category.' };
  }
  if (!isValidOccurredAt(input.occurredAt)) {
    return { ok: false, error: 'Choose a valid transaction date.' };
  }
  const currency = String(input.account.currency ?? input.transaction.currency ?? 'INR');
  const itemsState = personalItemsState(
    input.type === 'transfer' ? null : input.items,
    currency,
    input.amount,
  );
  if (itemsState.error) return { ok: false, error: itemsState.error };
  const amountMinor = parseTransactionAmountMinor(itemsState.amount, currency);
  if (!amountMinor) return { ok: false, error: 'Enter a positive valid amount.' };
  return {
    ok: true,
    userId: input.userId,
    transaction: input.transaction,
    account: input.account,
    category: input.type === 'transfer' ? undefined : input.category,
    destination: input.type === 'transfer' ? input.destination : undefined,
    amountMinor,
    currency,
    items: itemsState.items,
  };
}

export function buildTransactionEditWrite(input: TransactionEditInput) {
  const validated = validateTransactionEdit(input);
  if (!validated.ok) throw new Error(validated.error);

  const { transaction, account, category, destination, amountMinor, currency, items } = validated;
  const transactionId = idOf(transaction);
  const accountRecordId = idOf(account);
  const categoryRecordId = category ? idOf(category) : undefined;
  const destinationRecordId = destination ? idOf(destination) : undefined;
  const trimmedMerchant = input.merchant.trim();
  const trimmedNote = input.note.trim();
  const transactionTitle =
    input.type === 'transfer'
      ? `Transfer to ${destination?.name ?? 'account'}`
      : input.title.trim();

  const record: Record<string, unknown> & { id?: string; _id?: string } = {
    ...transaction,
    title: transactionTitle,
    type: input.type,
    amountMinor,
    currency,
    accountId: accountRecordId,
    categoryId: categoryRecordId,
    transferAccountId: destinationRecordId,
    merchant: trimmedMerchant || undefined,
    note: trimmedNote || undefined,
    occurredAt: input.occurredAt,
    hasTime: input.hasTime,
    items: items.length ? items : undefined,
  };

  const payload: Record<string, unknown> = {
    transactionId,
    accountId: accountRecordId,
    type: input.type,
    amountMinor,
    currency,
    title: transactionTitle,
    ...(categoryRecordId ? { categoryId: categoryRecordId } : {}),
    ...(destinationRecordId ? { transferAccountId: destinationRecordId } : {}),
    ...(trimmedMerchant ? { merchant: trimmedMerchant } : {}),
    ...(trimmedNote ? { note: trimmedNote } : {}),
    occurredAt: input.occurredAt,
    hasTime: input.hasTime,
    items,
  };

  const dependencies = [
    localDependency('account', account),
    category ? localDependency('category', category) : null,
    destination ? localDependency('account', destination) : null,
  ].filter((value): value is string => value !== null);

  const cloudId = cloudIdOf(transaction);
  const attachmentTarget = {
    ...(cloudId ? { cloudId } : {}),
    ...(typeof transaction.id === 'string' ? { localId: transaction.id } : {}),
  };

  return {
    transactionId,
    record,
    payload,
    options: {
      recordId: transactionId,
      dependencies,
      baseUpdatedAt: typeof transaction.updatedAt === 'number' ? transaction.updatedAt : undefined,
    } as TransactionWriteOptions,
    attachmentTarget,
  };
}

export function filterSimilarTransactions<T extends PersonalTransactionRecord>(
  transactions: readonly T[],
  options: {
    userId: string | null | undefined;
    routeId: string | undefined;
    categoryId: string;
    merchant: string;
    filterByOwner?: boolean;
  },
): T[] {
  const trimmedMerchant = options.merchant.trim();
  return transactions
    .filter((record) => {
      if (options.filterByOwner) {
        if (!options.userId || !belongsToOwner(record, options.userId)) return false;
      }
      if (options.routeId && matchesId(record, options.routeId)) return false;
      return Boolean(
        (options.categoryId && record.categoryId === options.categoryId) ||
        (trimmedMerchant && record.merchant === trimmedMerchant),
      );
    })
    .sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt))
    .slice(0, 4);
}
