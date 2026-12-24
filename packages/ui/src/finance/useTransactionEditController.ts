import React from 'react';
import { lineItemDrafts, personalItemsState, type LineItemDraft } from './lineItems';
import { transactionViews } from './transactionViews';
import type { TransactionFormType } from './useTransactionFormViewModel';
import {
  aliasesOf,
  belongsToOwner,
  buildTransactionEditWrite,
  filterSimilarTransactions,
  findRecordByAlias,
  formatTransactionAmountInput,
  idOf,
  isTransactionFormType,
  isValidOccurredAt,
  isValidTransferPair,
  mapAccountOptions,
  mapCategoryOptions,
  matchesId,
  parseTransactionAmountMinor,
  resolveEditUnavailableMessage,
  toggleHasTimeTimestamp,
  validateTransactionEdit,
  type CommitTransactionWrite,
  type PersonalAccountRecord,
  type PersonalCategoryRecord,
  type PersonalTransactionRecord,
} from './personalTransactionForm';
import { describeSyncError } from './syncErrors';

export type UseTransactionEditControllerOptions<
  TTransaction extends PersonalTransactionRecord = PersonalTransactionRecord,
> = {
  userId: string | null | undefined;
  routeId: string | undefined;
  transactions: readonly TTransaction[];
  accounts: readonly PersonalAccountRecord[];
  categories: readonly PersonalCategoryRecord[];
  defaultCurrency?: string;
  loading: boolean;
  dataError?: string | null;
  filterByOwner?: boolean;
  formatAccountName?: (name: string) => string;
  commitWrite: CommitTransactionWrite;
  commitAttachments?: (target: { localId?: string; cloudId?: string }) => Promise<void>;
  onSaved?: (transactionId: string) => void | Promise<void>;
};

export function useTransactionEditController<
  TTransaction extends PersonalTransactionRecord = PersonalTransactionRecord,
>({
  userId,
  routeId,
  transactions,
  accounts: rawAccounts,
  categories: rawCategories,
  defaultCurrency,
  loading,
  dataError,
  filterByOwner = false,
  formatAccountName,
  commitWrite,
  commitAttachments,
  onSaved,
}: UseTransactionEditControllerOptions<TTransaction>) {
  const transaction = transactions.find(
    (record) =>
      matchesId(record, routeId) &&
      (!filterByOwner ||
        (Boolean(userId) && (Boolean(record.groupId) || belongsToOwner(record, userId!)))),
  );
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

  const [title, setTitle] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [merchant, setMerchant] = React.useState('');
  const [note, setNote] = React.useState('');
  const [type, setType] = React.useState<TransactionFormType>('expense');
  const [accountId, setAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [destinationId, setDestinationId] = React.useState('');
  const [occurredAt, setOccurredAt] = React.useState(() => Date.now());
  const [hasTime, setHasTime] = React.useState(false);
  const [items, setItems] = React.useState<LineItemDraft[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const saveLock = React.useRef(false);
  const hydratedRef = React.useRef(false);

  React.useEffect(() => {
    if (!transaction) return;
    hydratedRef.current = true;
    const txCurrency = transaction.currency ?? 'INR';
    setTitle(String(transaction.title ?? ''));
    setAmount(formatTransactionAmountInput(transaction.amountMinor, txCurrency));
    setMerchant(String(transaction.merchant ?? ''));
    setNote(String(transaction.note ?? ''));
    if (isTransactionFormType(transaction.type)) setType(transaction.type);
    setAccountId(String(transaction.accountId ?? ''));
    setCategoryId(String(transaction.categoryId ?? ''));
    setDestinationId(String(transaction.transferAccountId ?? ''));
    setOccurredAt(Number(transaction.occurredAt ?? Date.now()));
    setHasTime(transaction.hasTime === true);
    const stored = lineItemDrafts(transaction.items, txCurrency);
    setItems(stored.length ? stored : null);
  }, [transaction]);

  const unavailableMessage = resolveEditUnavailableMessage({
    loading,
    dataError,
    transaction,
  });

  const account =
    findRecordByAlias(accounts, accountId) ??
    (!hydratedRef.current ? findRecordByAlias(accounts, transaction?.accountId) : undefined);
  const category =
    findRecordByAlias(categories, categoryId) ??
    (!hydratedRef.current ? findRecordByAlias(categories, transaction?.categoryId) : undefined);
  const destination =
    findRecordByAlias(accounts, destinationId) ??
    (!hydratedRef.current
      ? findRecordByAlias(accounts, transaction?.transferAccountId)
      : undefined);

  const currency = String(account?.currency ?? transaction?.currency ?? defaultCurrency ?? 'INR');
  const itemsState = personalItemsState(type === 'transfer' ? null : items, currency, amount);
  const amountMinor = parseTransactionAmountMinor(itemsState.amount, currency, itemsState.error);
  const validTransfer = type !== 'transfer' || isValidTransferPair(account, destination);

  const invalidForm =
    !account ||
    (type !== 'transfer' && (!category || !title.trim())) ||
    !amountMinor ||
    !isValidOccurredAt(occurredAt) ||
    !validTransfer;

  const submitDisabled = loading || Boolean(dataError) || invalidForm;

  async function save(): Promise<boolean> {
    if (saveLock.current) return false;
    if (!userId || !transaction || !routeId) return false;
    const input = {
      userId,
      transaction,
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
    };
    const validation = validateTransactionEdit(input);
    if (!validation.ok) {
      setError(validation.error);
      return false;
    }

    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const { transactionId, record, payload, options, attachmentTarget } =
        buildTransactionEditWrite(input);
      await commitWrite(userId, 'transaction', 'transaction.update', record, payload, options);
      await commitAttachments?.(attachmentTarget);
      await onSaved?.(transactionId);
      return true;
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not save this transaction.'));
      return false;
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  const similarTransactions = transactionViews(
    filterSimilarTransactions(transactions, {
      userId,
      routeId,
      categoryId,
      merchant,
      filterByOwner,
    }),
    accounts,
    categories,
  );

  const formProps = {
    mode: 'edit' as const,
    status: transaction?.status,
    referenceId: routeId,
    similarTransactions,
    signedIn: Boolean(userId),
    unavailableMessage,
    type,
    title,
    amount,
    merchant,
    note,
    occurredAt,
    hasTime,
    currency,
    accounts: mapAccountOptions(accounts, formatAccountName),
    categories: mapCategoryOptions(categories),
    accountId: account ? idOf(account) : '',
    categoryId: category ? idOf(category) : '',
    destinationId: destination ? idOf(destination) : '',
    loading,
    dataError,
    saving,
    error,
    submitDisabled,
    onTypeChange: setType,
    onTitleChange: setTitle,
    onAmountChange: setAmount,
    onMerchantChange: setMerchant,
    onNoteChange: setNote,
    onAccountChange: (id: string) => {
      setAccountId(id);
      setDestinationId('');
    },
    onCategoryChange: setCategoryId,
    onDestinationChange: setDestinationId,
    onDateChange: setOccurredAt,
    onHasTimeChange: (enabled: boolean) => {
      setHasTime(enabled);
      setOccurredAt(toggleHasTimeTimestamp(occurredAt, enabled));
    },
    items,
    onItemsChange: setItems,
  };

  return {
    transaction,
    transactionAliases: aliasesOf(transaction),
    account,
    category,
    destination,
    currency,
    unavailableMessage,
    saving,
    error,
    submitDisabled,
    save,
    formProps,
  };
}
