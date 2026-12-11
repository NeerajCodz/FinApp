import React from 'react';
import type { ShareStatus } from './expenseImpact';
import { itemizedBreakdown, type LineItemView } from './lineItems';
import { formatMinorSafe } from './money';
import type { VisualTone } from './types';

export type ExpensePerson = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
  amountMinor: bigint;
};

export type ExpenseShareView = ExpensePerson & {
  status: ShareStatus | null;
  /** Current group balance of this person (positive: owed to them). */
  balanceMinor?: bigint;
};

export type ExpenseHistoryEvent = {
  id: string;
  kind: string;
  actorName: string;
  summary: string;
  createdAt: number;
  changes: readonly { name: string; amountMinor: bigint }[];
};

export type ExpenseHistoryState =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'ready'; events: readonly ExpenseHistoryEvent[] };

export type GroupExpenseDetailScreenProps = {
  title: string;
  amountMinor: bigint;
  currency: string;
  date: string;
  groupName?: string;
  category?: string;
  merchant?: string;
  note?: string;
  payers: readonly ExpensePerson[];
  shares: readonly ExpenseShareView[];
  history: ExpenseHistoryState;
  canManage: boolean;
  /** Why editing is unavailable to this viewer, shown instead of the actions. */
  manageHint?: string;
  pendingSync?: boolean;
  deleting?: boolean;
  /** One-line summary of what deleting does to balances, shown in the confirmation. */
  deleteImpact?: string;
  loading?: boolean;
  unavailable?: string;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void | Promise<void>;
  onOpenGroup?: () => void;
  /** Line items on the expense. */
  items?: readonly LineItemView[];
  /** Split item by item: show who shared each item. */
  itemized?: boolean;
};

export const statusView: Record<ShareStatus, { label: string; tone: VisualTone }> = {
  paid: { label: 'Paid', tone: 'income' },
  settled: { label: 'Settled up', tone: 'settlement' },
  owes: { label: 'Owes', tone: 'expense' },
  owed: { label: 'Owed back', tone: 'income' },
};

export const historyView: Record<string, { icon: string; tone: VisualTone; verb: string }> = {
  'expense.created': { icon: 'phosphor:PlusCircle', tone: 'income', verb: 'added this expense' },
  'expense.updated': { icon: 'phosphor:PencilSimple', tone: 'split', verb: 'edited it' },
  'expense.deleted': { icon: 'phosphor:Trash', tone: 'destructive', verb: 'deleted it' },
  'expense.membersAdded': { icon: 'phosphor:UserPlus', tone: 'accent', verb: 'added people' },
};

const fallbackHistoryView: { icon: string; tone: VisualTone; verb: string } = {
  icon: 'phosphor:Circle',
  tone: 'neutral',
  verb: 'changed it',
};

export function dedupeExpensePeople(
  payers: readonly ExpensePerson[],
  shares: readonly ExpenseShareView[],
): ExpensePerson[] {
  return [...payers, ...shares].filter(
    (person, index, all) => all.findIndex((item) => item.userId === person.userId) === index,
  );
}

export function formatShareStatus(
  share: Pick<ExpenseShareView, 'status' | 'balanceMinor'>,
  currency: string,
): { label: string; tone: VisualTone } | undefined {
  const view = share.status ? statusView[share.status] : null;
  if (!view) return undefined;
  const balance = share.balanceMinor;
  return {
    label:
      share.status === 'owes' && balance !== undefined
        ? `Owes ${formatMinorSafe(-balance, currency)} in group`
        : share.status === 'owed' && balance !== undefined
          ? `Owed ${formatMinorSafe(balance, currency)} in group`
          : view.label,
    tone: view.tone,
  };
}

export function formatHistoryEventView(kind: string): {
  icon: string;
  tone: VisualTone;
  verb: string;
} {
  return historyView[kind] ?? fallbackHistoryView;
}

export function formatHistoryChangePill(
  change: { name: string; amountMinor: bigint },
  currency: string,
): { label: string; tone: 'income' | 'expense' } {
  const positive = change.amountMinor > 0n;
  const magnitude = positive ? change.amountMinor : -change.amountMinor;
  return {
    label: `${change.name} ${positive ? '+' : '−'}${formatMinorSafe(magnitude, currency)}`,
    tone: positive ? 'income' : 'expense',
  };
}

export function deriveGroupExpenseDetailViewModel(p: GroupExpenseDetailScreenProps) {
  const people = dedupeExpensePeople(p.payers, p.shares);
  const avatarPeople = people.map((person) => ({
    id: person.userId,
    name: person.name,
    imageUrl: person.avatarUrl,
    avatarId: person.avatarId,
  }));
  const sharedByLabel = `Shared by ${p.shares.length} ${p.shares.length === 1 ? 'person' : 'people'}`;
  const receiptItems = p.items
    ? p.itemized
      ? itemizedBreakdown(p.items, p.shares).items
      : p.items.map((item) => ({ ...item, sharers: [] }))
    : [];
  const deleteDescription =
    p.deleteImpact ??
    'It is removed for everyone in the group and balances are recalculated. Recorded payments stay.';
  const shareStatusOf = (share: ExpenseShareView) => formatShareStatus(share, p.currency);

  return {
    people,
    avatarPeople,
    sharedByLabel,
    receiptItems,
    deleteDescription,
    shareStatusOf,
  };
}

export function useGroupExpenseDetailViewModel(p: GroupExpenseDetailScreenProps) {
  const [confirming, setConfirming] = React.useState(false);
  const derived = deriveGroupExpenseDetailViewModel(p);

  return {
    ...derived,
    confirming,
    setConfirming,
  };
}
