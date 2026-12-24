import React from 'react';
import {
  rescaleReceiptFields,
  type ReceiptFormFields,
  type ReceiptScanReview,
} from '../ai/receiptScan';
import { ownerPaidMinor, requiresPayerAccount } from './groupExpenseDraft';
import { planExpenseCreate, type QueuedWritePlan } from './groupExpenseOutbox';
import {
  buildQuickAccountCreateWrite,
  type QuickAccountInput,
  type QuickAccountWrite,
} from './quickAccount';
import type { ReceiptReview } from './types';
import { useExpenseComposer } from './useExpenseComposer';
import type { GroupExpensePerson, GroupExpenseRecord } from './useGroupExpenseEditController';

export type UseSplitExpenseCreateControllerOptions<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
> = {
  userId: string | null | undefined;
  isConnected: boolean;
  groupId: string;
  onGroupIdChange: (groupId: string) => void;
  group: TRecord | undefined;
  groups: readonly TRecord[];
  members: readonly GroupExpensePerson[];
  accounts: readonly TRecord[];
  categories: readonly TRecord[];
  recordId: (record: TRecord) => string;
  recordIds: (record: TRecord) => readonly string[];
  createId: () => string;
  commitWrite: (plan: QueuedWritePlan, clientMutationId: string) => Promise<unknown>;
  commitAccount: (ownerId: string, write: QuickAccountWrite) => Promise<string>;
  commitAttachments: (transactionId: string) => Promise<unknown>;
  onSaved: (context: { groupId: string; title: string; transactionId: string }) => void;
  /** Filters selectable categories by `ownerId === userId` (web: true, mobile: false). */
  filterCategoriesByOwner?: boolean;
  /** Trims `composer.title` before planning and reporting `onSaved` (mobile: true, web: false). */
  trimTitle?: boolean;
  /** Platform-specific save error formatter. */
  formatError: (cause: unknown) => string;
};

/**
 * Shared state and submission controller for creating a new group/split expense across mobile and web.
 */
export function useSplitExpenseCreateController<
  TRecord extends GroupExpenseRecord = GroupExpenseRecord,
>({
  userId,
  isConnected,
  groupId,
  onGroupIdChange,
  group,
  groups,
  members,
  accounts,
  categories,
  recordId,
  recordIds,
  createId,
  commitWrite,
  commitAccount,
  commitAttachments,
  onSaved,
  filterCategoriesByOwner = false,
  trimTitle = false,
  formatError,
}: UseSplitExpenseCreateControllerOptions<TRecord>) {
  const activeGroups = groups.filter((item) => item.archivedAt === undefined);
  const onlyGroupId = activeGroups.length === 1 ? recordId(activeGroups[0]!) : '';
  // With exactly one group there is nothing to choose: preselect it.
  React.useEffect(() => {
    if (!groupId && onlyGroupId) onGroupIdChange(onlyGroupId);
  }, [groupId, onlyGroupId, onGroupIdChange]);

  const selectedGroupId = group ? recordId(group) : '';
  const currency = typeof group?.currency === 'string' ? group.currency : '';
  const compatibleAccounts = accounts.filter(
    (item) =>
      item.archivedAt === undefined && item.ownerId === userId && item.currency === currency,
  );
  const findAccount = (id: string) =>
    compatibleAccounts.find((item) => recordIds(item).includes(id));

  const composer = useExpenseComposer({
    currency,
    currentUserId: userId,
    memberIds: members.map((member) => member.userId),
    detailsError: (values) =>
      !group
        ? 'Choose a group first.'
        : !currency
          ? 'This group has no currency.'
          : !requiresPayerAccount({
                payerIds: values.payerIds,
                payerAmounts: values.payerAmounts,
                currency,
                currentUserId: userId,
              }) || findAccount(values.accountId)
            ? ''
            : 'Choose an account in the group currency.',
  });

  // A split starts with everyone in the group; tap members to leave them out.
  const memberKey = members.map((member) => member.userId).join(',');
  const filledForGroup = React.useRef('');
  const { setAllParticipants } = composer;
  React.useEffect(() => {
    const id = group ? String(group._id ?? group.id ?? '') : '';
    if (!id || !memberKey || filledForGroup.current === id) return;
    filledForGroup.current = id;
    setAllParticipants(memberKey.split(','));
  }, [group, memberKey, setAllParticipants]);

  // Preselect the account when only one matches the group currency.
  const onlyAccountId = compatibleAccounts.length === 1 ? recordId(compatibleAccounts[0]!) : '';
  const { accountId: chosenAccountId, set: setComposerValue } = composer;
  React.useEffect(() => {
    if (!chosenAccountId && onlyAccountId) setComposerValue('accountId', onlyAccountId);
  }, [chosenAccountId, onlyAccountId, setComposerValue]);

  const account = findAccount(composer.accountId);
  const category = categories.find((item) => recordIds(item).includes(composer.categoryId));
  const visibleCategories = categories.filter(
    (item) =>
      (!filterCategoriesByOwner || item.ownerId === userId) &&
      item.archivedAt === undefined &&
      item.deletedAt === undefined,
  );

  const [saving, setSaving] = React.useState(false);
  const saveLock = React.useRef(false);
  const [error, setError] = React.useState('');
  const [review, setReview] = React.useState<ReceiptReview | null>(null);

  const receiptScannerOptions = {
    currency,
    disabled: saving || !isConnected,
    onReview: (nextReview: ReceiptReview | ReceiptScanReview) => setReview(nextReview),
    onFields: (fields: ReceiptFormFields, scanReview: ReceiptReview | ReceiptScanReview) => {
      // Scanned bills open as an itemized expense split "By item".
      composer.reset({
        title: fields.title,
        merchant: fields.merchant,
        ...(fields.occurredAt !== null ? { occurredAt: fields.occurredAt } : {}),
        itemize: true,
        items: fields.rows,
        method: 'itemized',
        basis: {},
        ...(fields.categoryId ? { categoryId: fields.categoryId } : {}),
      });
      setReview(scanReview);
    },
    onCurrencyChange: (fromCurrency: string, toCurrency: string) => {
      const next = rescaleReceiptFields(composer.amount, composer.items, fromCurrency, toCurrency);
      composer.set('amount', next.amount);
      composer.setItems(next.rows);
    },
  };

  function chooseGroup(nextGroupId: string) {
    onGroupIdChange(nextGroupId);
    composer.reset({
      accountId: '',
      participantIds: userId ? [userId] : [],
      payerIds: userId ? [userId] : [],
      basis: {},
      payerAmounts: {},
      items: composer.items.map((item) => ({ ...item, participantIds: null })),
    });
    setError('');
  }

  async function createAccount(input: QuickAccountInput): Promise<string> {
    if (!userId || !currency) throw new Error('Choose a group with a currency first.');
    const write = buildQuickAccountCreateWrite({
      ownerId: userId,
      name: input.name,
      type: input.type,
      currency,
    });
    const id = await commitAccount(userId, write);
    composer.set('accountId', id);
    setError('');
    return id;
  }

  async function save() {
    const totalMinor = composer.draft.totalMinor;
    const payers = composer.payerDraft.payers;
    const ownerPaid = ownerPaidMinor(payers, userId);
    if (
      saveLock.current ||
      composer.validation ||
      !userId ||
      !group ||
      (ownerPaid > 0n && !account) ||
      totalMinor === null
    )
      return;
    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const groupRecordId = recordId(group);
      const transactionId = createId();
      const title = trimTitle ? composer.title.trim() : composer.title;
      const plan = planExpenseCreate({
        transactionId,
        ownerId: userId,
        group,
        account: ownerPaid > 0n ? account : undefined,
        category,
        title,
        amountMinor: totalMinor,
        currency,
        occurredAt: composer.occurredAt,
        merchant: composer.merchant,
        note: composer.note,
        participants: composer.draft.participants,
        payers,
        items: composer.draft.items,
      });
      await commitWrite(plan, createId());
      await commitAttachments(transactionId);
      onSaved({ groupId: groupRecordId, title, transactionId });
    } catch (cause) {
      setError(formatError(cause));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return {
    activeGroups,
    selectedGroupId,
    currency,
    compatibleAccounts,
    visibleCategories,
    composer,
    saving,
    error,
    review,
    dismissReview: () => setReview(null),
    receiptScannerOptions,
    chooseGroup,
    createAccount,
    save,
  };
}
