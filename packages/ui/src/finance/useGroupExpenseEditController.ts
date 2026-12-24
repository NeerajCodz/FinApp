import React from 'react';
import {
  basisInputFromRow,
  minorToInput,
  requiresPayerAccount,
  toBigInt,
  type ExpenseParticipantInput,
  type ExpenseShare,
  type GroupExpenseMethod,
} from './groupExpenseDraft';
import { projectExpenseImpact, type ExpenseImpact, type ExpenseLedger } from './expenseImpact';
import { lineItemDrafts, type LineItemPayload } from './lineItems';
import { describeSyncError, syncErrorCode } from './syncErrors';
import { useExpenseComposer } from './useExpenseComposer';

export type GroupExpenseRecord = Record<string, unknown> & { id?: string; _id?: string };

export type GroupExpensePerson = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
};

export type UpdateGroupExpenseInput<TRecord extends GroupExpenseRecord = GroupExpenseRecord> = {
  transaction: TRecord;
  payerRows: readonly TRecord[];
  participantRows: readonly TRecord[];
  account?: TRecord;
  category?: TRecord;
  categoryId?: string;
  title: string;
  amountMinor: bigint;
  currency: string;
  occurredAt: number;
  merchant: string;
  note: string;
  participants: readonly ExpenseParticipantInput[];
  payers: readonly ExpenseShare[];
  items: readonly LineItemPayload[];
};

export type UseGroupExpenseEditControllerOptions<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
> = {
  userId: string | null | undefined;
  record: TRecord | undefined;
  group: TRecord | undefined;
  members: readonly GroupExpensePerson[];
  payerRows: readonly TRecord[];
  participantRows: readonly TRecord[];
  accounts: readonly TRecord[];
  categories: readonly TRecord[];
  ledger: ExpenseLedger | null | undefined;
  recordId: (record: TRecord) => string;
  recordIds: (record: TRecord) => readonly string[];
  /** Defers composer initialization until platform-side remote range refresh settles (web). */
  waitForReady?: boolean;
  /** External reload trigger incremented by the wrapper (e.g. web range refresh retries). */
  reloadKey?: number;
  updateGroupExpense: (input: UpdateGroupExpenseInput<TRecord>) => Promise<{ queued: boolean }>;
  onSaved: (result: { queued: boolean }, record: TRecord) => void;
  /** Inline error message shown on TRANSACTION_CHANGED conflicts (web). */
  conflictMessage?: string;
  /** Platform side effects on TRANSACTION_CHANGED (mobile toast + retry; web reload bump). */
  onConflict?: () => void;
  /** Optional platform callback for non-conflict save errors (mobile toast). */
  onError?: (message: string) => void;
};

const methods: readonly GroupExpenseMethod[] = [
  'equal',
  'exact',
  'percentage',
  'shares',
  'itemized',
];
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Shared state and submission controller for editing a group expense across mobile and web.
 */
export function useGroupExpenseEditController<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
>({
  userId,
  record,
  group,
  members,
  payerRows,
  participantRows,
  accounts: allAccounts,
  categories: allCategories,
  ledger,
  recordId,
  recordIds,
  waitForReady = false,
  reloadKey = 0,
  updateGroupExpense,
  onSaved,
  conflictMessage,
  onConflict,
  onError,
}: UseGroupExpenseEditControllerOptions<TRecord>) {
  const currency = text(record?.currency) || text(group?.currency);
  const locked = Boolean(record && record.ownerId !== userId);

  // Members, plus anyone already on the expense who has since left the group.
  const people: GroupExpensePerson[] = [...members];
  for (const row of [...payerRows, ...participantRows]) {
    const id = text(row.userId) || text(row.memberId);
    if (id && !people.some((person) => person.userId === id))
      people.push({ userId: id, name: 'Former member' });
  }

  const accounts = allAccounts.filter(
    (item) =>
      item.ownerId === userId &&
      item.currency === currency &&
      item.archivedAt === undefined &&
      item.deletedAt === undefined,
  );
  const findAccount = (id: string) => accounts.find((item) => recordIds(item).includes(id));
  const categories = allCategories.filter(
    (item) =>
      item.ownerId === userId && item.archivedAt === undefined && item.deletedAt === undefined,
  );

  const composer = useExpenseComposer({
    currency,
    currentUserId: userId,
    memberIds: people.map((person) => person.userId),
    detailsError: (values) =>
      locked ||
      !requiresPayerAccount({
        payerIds: values.payerIds,
        payerAmounts: values.payerAmounts,
        currency,
        currentUserId: userId,
      }) ||
      findAccount(values.accountId)
        ? ''
        : 'Choose an account in the group currency.',
  });

  const initialized = React.useRef(false);
  const [internalReloads, setInternalReloads] = React.useState(0);
  const { reset } = composer;
  React.useEffect(() => {
    if (
      initialized.current ||
      waitForReady ||
      !record ||
      !participantRows.length ||
      !payerRows.length
    )
      return;
    initialized.current = true;
    const stored = participantRows[0]?.method;
    const storedItems = lineItemDrafts(record.items, currency);
    const found = methods.find((item) => item === stored) ?? 'equal';
    // An itemized split needs its items; fall back to equal if they never synced.
    const method = found === 'itemized' && !storedItems.length ? 'equal' : found;
    const memberOf = (row: TRecord) => text(row.userId) || text(row.memberId);
    reset({
      title: text(record.title),
      amount: minorToInput(toBigInt(record.amountMinor) ?? 0n, currency),
      occurredAt: Number(record.occurredAt) || Date.now(),
      merchant: text(record.merchant),
      note: text(record.note),
      accountId: text(record.accountId),
      categoryId: text(record.categoryId),
      method,
      itemize: Boolean(storedItems.length),
      items: storedItems,
      participantIds: participantRows.map(memberOf),
      basis: Object.fromEntries(
        participantRows.map((row) => [memberOf(row), basisInputFromRow(method, row, currency)]),
      ),
      payerIds: payerRows.map(memberOf),
      payerAmounts:
        payerRows.length > 1
          ? Object.fromEntries(
              payerRows.map((row) => [
                memberOf(row),
                minorToInput(toBigInt(row.amountMinor) ?? 0n, currency),
              ]),
            )
          : {},
    });
  }, [
    waitForReady,
    record,
    participantRows,
    payerRows,
    currency,
    reset,
    internalReloads,
    reloadKey,
  ]);

  const [impact, setImpact] = React.useState<ExpenseImpact | null>(null);
  const [reviewing, setReviewing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const lock = React.useRef(false);

  const account = findAccount(composer.accountId);
  const category = categories.find((item) => recordIds(item).includes(composer.categoryId));

  function review() {
    if (composer.validation || !ledger || !record || composer.draft.totalMinor === null) return;
    setImpact(
      projectExpenseImpact(ledger, recordId(record), {
        kind: 'update',
        amountMinor: composer.draft.totalMinor,
        payers: composer.payerDraft.payers,
        participants: composer.draft.participants,
      }),
    );
    setReviewing(true);
  }

  async function save() {
    const totalMinor = composer.draft.totalMinor;
    if (lock.current || composer.validation || !record || totalMinor === null) return;
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await updateGroupExpense({
        transaction: record,
        payerRows,
        participantRows,
        ...(locked ? {} : { account }),
        ...(locked
          ? { categoryId: text(record.categoryId) || undefined }
          : category
            ? { category }
            : composer.categoryId
              ? // The current category is archived or not synced yet, so it isn't an option:
                // keep it rather than clearing it on an unrelated edit.
                { categoryId: text(record.categoryId) || undefined }
              : {}),
        title: composer.title,
        amountMinor: totalMinor,
        currency,
        occurredAt: composer.occurredAt,
        merchant: composer.merchant,
        note: composer.note,
        participants: composer.draft.participants,
        payers: composer.payerDraft.payers,
        items: composer.itemize ? composer.draft.items : [],
      });
      setReviewing(false);
      onSaved(result, record);
    } catch (cause) {
      setReviewing(false);
      if (syncErrorCode(cause) === 'TRANSACTION_CHANGED') {
        if (conflictMessage) setError(conflictMessage);
        initialized.current = false;
        onConflict?.();
        setInternalReloads((count) => count + 1);
      } else {
        const message = describeSyncError(cause, 'Could not update this expense.');
        setError(message);
        onError?.(message);
      }
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return {
    currency,
    locked,
    people,
    accounts,
    categories,
    composer,
    impact,
    reviewing,
    setReviewing,
    saving,
    error,
    review,
    save,
    impactSheetProps: {
      visible: reviewing,
      onClose: () => setReviewing(false),
      onConfirm: () => void save(),
      impact,
      people,
      currency,
      saving,
    },
  };
}
