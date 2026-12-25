import React from 'react';
import { personalItemsState, type LineItemDraft } from './lineItems';
import type { ReceiptFormFields } from '../ai/receiptScan';
import type { ReceiptReview } from './types';
import type { TransactionFormType } from './useTransactionFormViewModel';
import {
  applyReceiptFormFields,
  belongsToOwner,
  buildTransactionCreateWrite,
  findRecordByAlias,
  idOf,
  initialOccurredAtFromParam,
  isTransactionFormType,
  isValidOccurredAt,
  isValidTransferPair,
  mapAccountOptions,
  mapCategoryOptions,
  parseTransactionAmountMinor,
  rescaleReceiptFormAmounts,
  resolveDefaultAccount,
  resolveDefaultCategory,
  toggleHasTimeTimestamp,
  validateTransactionCreate,
  type CommitTransactionWrite,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalProfileRecord,
  type TransactionQueryParams,
} from './personalTransactionForm';
import { describeSyncError } from './syncErrors';
import {
  buildQuickCategoryCreateWrite,
  buildQuickTransactionAccountCreateWrite,
  type QuickCategoryInput,
  type QuickTransactionAccountInput,
} from './quickCreate';

export type UseTransactionCreateControllerOptions = {
  userId: string | null | undefined;
  accounts: readonly PersonalAccountRecord[];
  categories: readonly PersonalCategoryRecord[];
  profile: PersonalProfileRecord | undefined;
  loading: boolean;
  dataError?: string | null;
  initialParams?: TransactionQueryParams;
  filterByOwner?: boolean;
  formatAccountName?: (name: string) => string;
  currencies?: readonly string[];
  commitWrite: CommitTransactionWrite;
  commitAttachments?: (target: { localId?: string; cloudId?: string }) => Promise<void>;
  onCreated?: (localId: string, type: TransactionFormType) => void | Promise<void>;
  onSelectionFeedback?: () => void;
  createErrorFallback?: (type: TransactionFormType) => string;
};

export function useTransactionCreateController({
  userId,
  accounts: rawAccounts,
  categories: rawCategories,
  profile,
  loading,
  dataError,
  initialParams,
  filterByOwner = false,
  formatAccountName,
  currencies,
  commitWrite,
  commitAttachments,
  onCreated,
  onSelectionFeedback,
  createErrorFallback,
}: UseTransactionCreateControllerOptions) {
  const initialType: TransactionFormType = isTransactionFormType(initialParams?.type)
    ? initialParams.type
    : 'expense';

  const [type, setType] = React.useState<TransactionFormType>(initialType);
  const [amount, setAmount] = React.useState(initialParams?.amount ?? '');
  const [title, setTitle] = React.useState(initialParams?.title ?? '');
  const [merchant, setMerchant] = React.useState(initialParams?.merchant ?? '');
  const [note, setNote] = React.useState(initialParams?.note ?? '');
  const [accountId, setAccountId] = React.useState(initialParams?.accountId ?? '');
  const [categoryId, setCategoryId] = React.useState(initialParams?.categoryId ?? '');
  const [destinationId, setDestinationId] = React.useState(initialParams?.destinationId ?? '');
  const [occurredAt, setOccurredAt] = React.useState(() =>
    initialOccurredAtFromParam(initialParams?.occurredAt),
  );
  const [hasTime, setHasTime] = React.useState(initialParams?.hasTime === 'true');
  const [items, setItems] = React.useState<LineItemDraft[] | null>(null);
  const [review, setReview] = React.useState<ReceiptReview | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string>('');
  const saveLock = React.useRef(false);
  const queryOverrides = React.useRef({
    account: Boolean(initialParams?.hasAccountParam),
    category: Boolean(initialParams?.hasCategoryParam),
  });

  const accounts = rawAccounts.filter(
    (item) =>
      item.archivedAt === undefined &&
      (!filterByOwner || (Boolean(userId) && belongsToOwner(item, userId!))),
  );
  const categories = rawCategories.filter(
    (item) =>
      item.archivedAt === undefined &&
      (!filterByOwner || (Boolean(userId) && belongsToOwner(item, userId!))),
  );

  const account = resolveDefaultAccount(
    accounts,
    profile,
    accountId,
    queryOverrides.current.account,
  );
  const category = resolveDefaultCategory(
    categories,
    profile,
    type,
    categoryId,
    queryOverrides.current.category,
  );
  const destination = findRecordByAlias(accounts, destinationId);

  React.useEffect(() => {
    if (type !== 'transfer' && !categoryId && category && !queryOverrides.current.category) {
      setCategoryId(idOf(category));
    }
  }, [category, categoryId, type]);

  const currency = account?.currency ?? profile?.defaultCurrency ?? 'INR';
  const itemsState = personalItemsState(type === 'transfer' ? null : items, currency, amount);
  const amountMinor = parseTransactionAmountMinor(itemsState.amount, currency, itemsState.error);
  const invalidTransfer = type === 'transfer' && !isValidTransferPair(account, destination);

  const submitDisabled =
    !userId ||
    loading ||
    Boolean(dataError) ||
    !account ||
    !amountMinor ||
    !isValidOccurredAt(occurredAt) ||
    (type === 'transfer' ? invalidTransfer : !category);

  function applyQueryParams(params: TransactionQueryParams) {
    if (isTransactionFormType(params.type)) setType(params.type);
    if (params.amount) setAmount(params.amount);
    queryOverrides.current.account = Boolean(params.hasAccountParam);
    queryOverrides.current.category = Boolean(params.hasCategoryParam);
    if (params.accountId) setAccountId(params.accountId);
    if (params.categoryId) setCategoryId(params.categoryId);
    if (params.destinationId) setDestinationId(params.destinationId);
    const parsedAt = Number(params.occurredAt);
    if (Number.isSafeInteger(parsedAt) && parsedAt > 0) {
      setOccurredAt(parsedAt);
      setHasTime(params.hasTime === 'true');
    }
    if (params.note) setNote(params.note);
    if (params.title) setTitle(params.title);
    if (params.merchant) setMerchant(params.merchant);
  }

  function applyReceiptFields(fields: ReceiptFormFields, scanReview: ReceiptReview) {
    const next = applyReceiptFormFields(fields, occurredAt, hasTime, categoryId);
    setType(next.type);
    setTitle(next.title);
    setMerchant(next.merchant);
    setOccurredAt(next.occurredAt);
    setHasTime(next.hasTime);
    setAmount(next.amount);
    setItems(next.items);
    if (next.categoryId !== categoryId) setCategoryId(next.categoryId);
    setReview(scanReview);
  }

  function handleReceiptCurrencyChange(fromCurrency: string, toCurrency: string) {
    const next = rescaleReceiptFormAmounts(amount, items, fromCurrency, toCurrency);
    setAmount(next.amount);
    if (items !== null) setItems(next.items);
  }

  async function save(): Promise<boolean> {
    if (saveLock.current) return false;
    const input = {
      userId,
      type,
      account,
      category,
      destination,
      title,
      amount,
      merchant,
      note,
      occurredAt,
      hasTime,
      items,
      formatAccountName,
    };
    const validation = validateTransactionCreate(input);
    if (!validation.ok) {
      setError(validation.error);
      return false;
    }

    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const { record, payload, options } = buildTransactionCreateWrite(input);
      const localId = await commitWrite(
        validation.userId,
        'transaction',
        'transaction.create',
        record,
        payload,
        options,
      );
      await commitAttachments?.({ localId });
      await onCreated?.(localId, type);
      return true;
    } catch (cause) {
      const fallback = createErrorFallback
        ? createErrorFallback(type)
        : 'Could not create this transaction.';
      setError(describeSyncError(cause, fallback));
      return false;
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function createCategory(input: QuickCategoryInput): Promise<string> {
    if (!userId) throw new Error('Sign in to create a category.');
    const write = buildQuickCategoryCreateWrite({
      ownerId: userId,
      name: input.name,
      kind: input.kind,
      icon: input.icon,
    });
    const localId = await commitWrite(
      userId,
      'category',
      'category.create',
      write.record,
      write.payload,
    );
    onSelectionFeedback?.();
    queryOverrides.current.category = false;
    setCategoryId(localId);
    return localId;
  }

  async function createAccount(input: QuickTransactionAccountInput): Promise<string> {
    if (!userId) throw new Error('Sign in to create an account.');
    const write = buildQuickTransactionAccountCreateWrite({
      ownerId: userId,
      name: input.name,
      type: input.type,
      currency: input.currency,
      openingBalance: input.openingBalance,
    });
    const localId = await commitWrite(
      userId,
      'account',
      'account.create',
      write.record,
      write.payload,
    );
    onSelectionFeedback?.();
    return localId;
  }

  const formProps = {
    mode: 'create' as const,
    signedIn: Boolean(userId),
    type,
    title,
    amount,
    merchant,
    note,
    occurredAt,
    hasTime,
    currency,
    saving,
    error,
    accounts: mapAccountOptions(accounts, formatAccountName),
    categories: mapCategoryOptions(categories),
    accountId: account ? idOf(account) : '',
    categoryId: category ? idOf(category) : '',
    destinationId: destination ? idOf(destination) : '',
    loading,
    dataError,
    submitDisabled,
    onTypeChange: (value: TransactionFormType) => {
      onSelectionFeedback?.();
      setType(value);
      setCategoryId('');
      // A URL category only applies to the initial type; a new type gets its own default.
      queryOverrides.current.category = false;
    },
    onTitleChange: setTitle,
    onAmountChange: setAmount,
    onMerchantChange: setMerchant,
    onNoteChange: setNote,
    onAccountChange: (id: string) => {
      onSelectionFeedback?.();
      setAccountId(id);
      setDestinationId('');
    },
    onCategoryChange: (id: string) => {
      onSelectionFeedback?.();
      setCategoryId(id);
    },
    onDestinationChange: (id: string) => {
      onSelectionFeedback?.();
      setDestinationId(id);
    },
    onDateChange: setOccurredAt,
    onHasTimeChange: (enabled: boolean) => {
      setHasTime(enabled);
      setOccurredAt(toggleHasTimeTimestamp(occurredAt, enabled));
    },
    items,
    onItemsChange: setItems,
    review,
    onDismissReview: () => setReview(null),
    onCreateCategory: userId ? createCategory : undefined,
    onCreateAccount: userId ? createAccount : undefined,
    currencies,
  };

  return {
    type,
    currency,
    accounts,
    categories,
    account,
    category,
    destination,
    saving,
    error,
    review,
    setReview,
    submitDisabled,
    applyQueryParams,
    applyReceiptFields,
    handleReceiptCurrencyChange,
    save,
    formProps,
  };
}
