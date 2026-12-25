import React from 'react';
import { requiresPayerAccount, type GroupExpenseMethod } from './groupExpenseDraft';
import { formatMinorSafe } from './money';
import type { ExpenseComposer } from './useExpenseComposer';
import type { AttachSource, QuickAttachment, ReceiptReview } from './types';
import type { QuickAccountCreateHandler } from './quickAccount';

export type { GroupExpenseMethod } from './groupExpenseDraft';

export type GroupExpenseGroupOption = { id: string; name: string; currency?: string };
export type GroupExpenseAccountOption = { id: string; name: string };
export type GroupExpenseMemberOption = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
};
export type GroupExpenseShare = { userId: string; amountMinor: bigint };
export type GroupExpenseCategoryOption = {
  id: string;
  name: string;
  icon?: string;
  color?: string;
};

export type GroupExpenseFormScreenProps = {
  signedIn: boolean;
  mode?: 'create' | 'edit';
  loading?: boolean;
  dataError?: string;
  unavailableMessage?: string;
  onRetry?: () => void;
  fixedGroupId?: string;
  groups: readonly GroupExpenseGroupOption[];
  selectedGroupId: string;
  groupName?: string;
  groupIcon?: string;
  groupColor?: string;
  currency: string;
  accounts: readonly GroupExpenseAccountOption[];
  /** The expense stays on its creator's account (an admin editing someone else's expense). */
  accountLocked?: boolean;
  categories?: readonly GroupExpenseCategoryOption[];
  members: readonly GroupExpenseMemberOption[];
  currentUserId?: string | null;
  composer: ExpenseComposer;
  /** Whether the payer can be changed (always enabled for group expense creation and editing). */
  payerEditable?: boolean;
  /** Offline: the change is saved on this device and syncs later. */
  offline?: boolean;
  error?: string;
  saving?: boolean;
  onGroupChange?: (id: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  onCreateGroup?: () => void;
  /** Creates an active account in the group currency inline and returns its local ID. */
  onCreateAccount?: QuickAccountCreateHandler;
  onSignIn?: () => void;
  /** Leaves the split for a personal expense / income / transfer (create mode). */
  onSwitchType?: (type: 'expense' | 'income' | 'transfer') => void;
  /** Opens a picker for a photo or file attachment; the Attach tile shows only with it. */
  onAttach?: (source: AttachSource) => void;
  /** Picked (pending) and attached files. */
  attachments?: readonly QuickAttachment[];
  onRemoveAttachment?: (key: string) => void;
  onOpenAttachment?: (item: QuickAttachment) => void;
  /** The "AI scan" button (receipt scan prefill). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

export type SheetKind =
  'group' | 'paid' | 'split' | 'category' | 'account' | 'new-account' | 'date' | null;

export const splitMethodMeta: readonly { value: GroupExpenseMethod; label: string }[] = [
  { value: 'equal', label: 'Equal' },
  { value: 'exact', label: 'Exact' },
  { value: 'percentage', label: 'Percent' },
  { value: 'shares', label: 'Shares' },
  { value: 'itemized', label: 'By item' },
];

export function deriveGroupExpenseFormViewModel(
  p: GroupExpenseFormScreenProps,
  state: { tried: boolean; extras: { note: boolean; merchant: boolean } },
) {
  const c = p.composer;
  const heading = p.mode === 'edit' ? 'Edit' : 'New expense';
  const memberById = (id: string) => p.members.find((member) => member.userId === id);
  const nameOf = (id: string) =>
    id === p.currentUserId ? 'You' : (memberById(id)?.name ?? 'Member');
  const blocked =
    !p.signedIn || Boolean(p.loading) || Boolean(p.dataError) || Boolean(p.unavailableMessage);
  const blockedMessage = !p.signedIn
    ? 'Sign in to split an expense.'
    : p.loading
      ? 'Loading…'
      : (p.dataError ?? p.unavailableMessage ?? '');
  const blockedAction: { label: 'Sign in' | 'Retry' | 'Close'; onPress: () => void } =
    !p.signedIn && p.onSignIn
      ? { label: 'Sign in', onPress: p.onSignIn }
      : p.dataError && p.onRetry
        ? { label: 'Retry', onPress: p.onRetry }
        : { label: 'Close', onPress: p.onBack };
  const blockedIsAlert = !p.loading;
  const groupReady = Boolean(p.selectedGroupId);
  const selectedGroup = p.groups.find((group) => group.id === p.selectedGroupId);
  const category = p.categories?.find((item) => item.id === c.categoryId);
  const account = p.accounts.find((item) => item.id === c.accountId);
  const accountNeeded = requiresPayerAccount({
    payerIds: c.payerIds,
    payerAmounts: c.payerAmounts,
    currency: p.currency,
    currentUserId: p.currentUserId,
  });
  const methodMeta = splitMethodMeta.find((item) => item.value === c.method) ?? splitMethodMeta[0]!;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(p.review?.fields.includes(field));
  const showNote = state.extras.note || Boolean(c.note);
  const showMerchant = state.extras.merchant || Boolean(c.merchant);
  const err = (key: keyof ExpenseComposer['stepErrors']) =>
    state.tried && groupReady ? c.stepErrors[key] : '';
  const people = c.participantIds.map((id) => ({
    userId: id,
    name: memberById(id)?.name ?? 'Member',
    avatarId: memberById(id)?.avatarId,
    avatarUrl: memberById(id)?.avatarUrl,
  }));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  const payerLabel =
    c.payerIds.length > 1 ? `${c.payerIds.length} payers` : nameOf(c.payerIds[0] ?? '');
  const firstPayer = memberById(c.payerIds[0] ?? '');
  const attachments = p.attachments ?? [];
  const submitDisabled = Boolean(p.saving || !groupReady);
  const submitLabel = p.saving ? 'Saving…' : p.mode === 'edit' ? 'Review' : 'Add expense';
  const showValidationError = Boolean(state.tried && groupReady && c.validation && !p.error);
  const showTypeSwitch = Boolean(p.onSwitchType && p.mode !== 'edit');
  const showNoGroupsNotice = Boolean(!p.fixedGroupId && !p.groups.length);
  const autoFocusAmount = p.mode !== 'edit' && !c.amount;
  const amountTotalLabel = c.itemize
    ? formatMinorSafe(c.draft.totalMinor ?? 0n, p.currency || 'INR')
    : undefined;

  return {
    heading,
    blocked,
    blockedMessage,
    blockedAction,
    blockedIsAlert,
    memberById,
    nameOf,
    groupReady,
    selectedGroup,
    category,
    account,
    accountNeeded,
    methodMeta,
    flagged,
    showNote,
    showMerchant,
    err,
    people,
    shareOf,
    payerLabel,
    firstPayer,
    attachments,
    submitDisabled,
    submitLabel,
    showValidationError,
    showTypeSwitch,
    showNoGroupsNotice,
    autoFocusAmount,
    amountTotalLabel,
  };
}

export function useGroupExpenseFormViewModel(p: GroupExpenseFormScreenProps) {
  const [sheet, setSheet] = React.useState<SheetKind>(null);
  const [tried, setTried] = React.useState(false);
  const [extras, setExtras] = React.useState({ note: false, merchant: false });

  const derived = deriveGroupExpenseFormViewModel(p, { tried, extras });

  const toggleExtra = (key: 'note' | 'merchant') =>
    setExtras((current) => ({ ...current, [key]: !current[key] }));

  const submit = () => {
    if (p.saving || !derived.groupReady) return;
    if (p.composer.validation) setTried(true);
    else p.onSubmit();
  };

  return {
    ...derived,
    sheet,
    setSheet,
    tried,
    setTried,
    extras,
    setExtras,
    toggleExtra,
    submit,
  };
}
