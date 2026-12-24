'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useDocumentTitle } from '@finapp/ui/web';
import {
  activeGoalAccounts,
  buildGoalContributionCreateWrite,
  buildGoalContributionRemoveWrite,
  buildGoalContributionUpdateWrite,
  GoalDetailScreen,
  type GoalDetailScreenProps,
  type GoalHistoryItem,
} from '@finapp/ui/finance';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

// Explicit view-model fields mirror the goal and contribution records from offline storage.
type Goal = LocalRecord & {
  name?: string;
  targetAmountMinor?: bigint | number | string;
  currency?: string;
  targetDate?: number;
  completedAt?: number;
  archivedAt?: number;
  cloudId?: string;
  icon?: string;
  color?: string;
  goalType?: string;
  monthlyContributionMinor?: bigint | number | string;
  accountId?: string;
  priority?: 'low' | 'medium' | 'high';
  notes?: string;
  reminderFrequency?: 'none' | 'weekly' | 'monthly';
  updatedAt?: number;
};
type GoalAccount = LocalRecord & {
  name?: string;
  currency?: string;
  archivedAt?: number;
  cloudId?: string;
};
type Contribution = LocalRecord & {
  goalId?: string;
  amountMinor?: bigint | number | string;
  occurredAt?: number;
  accountId?: string;
  deletedAt?: number;
  cloudId?: string;
  updatedAt?: number;
};
const toMinor = (value: unknown): bigint => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
};

export default function GoalDetailPage() {
  const { id: routeId } = useParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useBrowserSync();
  const {
    records: goals,
    loading: goalsLoading,
    error: goalsError,
  } = useLocalRecords<Goal>('goal');
  const {
    records: contributions,
    loading: contributionsLoading,
    error: contributionsError,
  } = useLocalRecords<Contribution>('goalContribution');
  const accountState = useLocalRecords<GoalAccount>('account');
  const [saving, setSaving] = React.useState(false);
  const [iconSaving, setIconSaving] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const goal = goals.find((entry) => [entry.id, entry._id, entry.cloudId].includes(routeId));
  useDocumentTitle(goal?.name, 'Finapp', '—');
  const goalAliases = goal
    ? [goal.id, goal._id, goal.cloudId].filter(
        (value): value is string => typeof value === 'string',
      )
    : [routeId];
  const localId = String(goal?.id ?? goal?._id ?? goal?.cloudId ?? '');
  const history = contributions
    .filter(
      (entry) =>
        entry.deletedAt === undefined &&
        typeof entry.goalId === 'string' &&
        goalAliases.includes(entry.goalId),
    )
    .sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0));
  const saved = history.reduce((sum, entry) => sum + toMinor(entry.amountMinor), 0n);
  const target = toMinor(goal?.targetAmountMinor);
  const currency = goal?.currency ?? 'INR';
  const percent = target > 0n ? Number((saved * 100n) / target) : 0;
  const screenGoal = {
    id: localId || routeId,
    name: goal?.name ?? 'Goal',
    icon: goal?.icon,
    color: goal?.color,
    goalType: goal?.goalType,
    monthlyContributionMinor:
      goal?.monthlyContributionMinor !== undefined
        ? toMinor(goal.monthlyContributionMinor)
        : undefined,
    accountId: goal?.accountId,
    priority: goal?.priority,
    notes: goal?.notes,
    reminderFrequency: goal?.reminderFrequency,
    saved,
    target,
    currency,
    percent,
    targetDate: goal?.targetDate,
    completed: target > 0n && saved >= target,
  };
  const screenHistory: GoalHistoryItem[] = history.map((entry) => ({
    id: String(entry.id ?? entry._id ?? ''),
    occurredAt: Number(entry.occurredAt ?? 0),
    amount: toMinor(entry.amountMinor),
    accountId: typeof entry.accountId === 'string' ? entry.accountId : undefined,
  }));
  const loading = goalsLoading || contributionsLoading || accountState.loading;
  const loadError = goalsError ?? contributionsError ?? accountState.error;
  const available = Boolean(goal && goal.archivedAt === undefined);
  const accountOptions = activeGoalAccounts(accountState.records, currency);

  async function contribute(amount: string, accountId?: string): Promise<boolean> {
    if (!userId || !goal || !available || saving) return false;
    setSaving(true);
    setActionError('');
    try {
      const built = buildGoalContributionCreateWrite({
        userId,
        goal,
        amount,
        accountId,
        accounts: accountState.records,
      });
      await commitLocalWrite(
        userId,
        'goalContribution',
        'goal.contribute',
        built.record,
        built.payload,
        built.options,
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not record this contribution.'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function updateContribution(
    contributionId: string,
    patch: { amount: string; accountId?: string },
  ): Promise<boolean> {
    if (!userId || !goal || !available || saving) return false;
    const entry = history.find((item) =>
      [item.id, item._id, item.cloudId].includes(contributionId),
    );
    if (!entry) return false;
    setSaving(true);
    setActionError('');
    try {
      const built = buildGoalContributionUpdateWrite({
        goal,
        contribution: entry,
        amount: patch.amount,
        accountId: patch.accountId,
        accounts: accountState.records,
      });
      await commitLocalWrite(
        userId,
        'goalContribution',
        'goal.updateContribution',
        built.record,
        built.payload,
        built.options,
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not update this contribution.'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function removeContribution(contributionId: string): Promise<boolean> {
    if (!userId || !goal || !available || saving) return false;
    const entry = history.find((item) =>
      [item.id, item._id, item.cloudId].includes(contributionId),
    );
    if (!entry) return false;
    setSaving(true);
    setActionError('');
    try {
      const built = buildGoalContributionRemoveWrite(entry);
      await commitLocalWrite(
        userId,
        'goalContribution',
        'goal.removeContribution',
        built.record,
        built.payload,
        built.options,
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not remove this contribution.'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveIcon(icon?: string) {
    if (!userId || !goal || iconSaving || !localId) return;
    const goalId = String(goal._id ?? goal.cloudId ?? goal.id ?? '');
    setIconSaving(true);
    setActionError('');
    try {
      await commitLocalWrite(
        userId,
        'goal',
        'goal.setIcon',
        { ...goal, icon },
        { goalId, icon: icon ?? null },
        {
          recordId: localId,
          dependencies: goal._id || goal.cloudId ? [] : [`goal:${goalId}`],
          baseUpdatedAt: goal.updatedAt,
        },
      );
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not update this goal icon.'));
    } finally {
      setIconSaving(false);
    }
  }

  if (!userId)
    return (
      <FinanceSignedOut
        section="SAVINGS GOAL"
        title="Keep your progress close."
        description="Sign in to review this locally saved goal and add contributions."
      />
    );
  const props: GoalDetailScreenProps = {
    goal: screenGoal,
    available,
    history: screenHistory,
    accounts: accountState.records.flatMap((account) =>
      [account.id, account._id, account.cloudId]
        .filter((value): value is string => typeof value === 'string')
        .map((id) => ({ id, name: account.name ?? 'Account' })),
    ),
    accountOptions,
    loading,
    error: loadError || undefined,
    actionError: actionError || undefined,
    saving,
    onContribute: (amount, accountId) => contribute(amount, accountId),
    onUpdateContribution: (contributionId, patch) => updateContribution(contributionId, patch),
    onRemoveContribution: (contributionId) => removeContribution(contributionId),
    onIconChange: (icon) => void saveIcon(icon),
    onEdit: () => router.push(`/goals/${encodeURIComponent(localId || routeId)}/edit`),
    onAnalytics: () => router.push(`/goals/${encodeURIComponent(localId || routeId)}/analytics`),
    onRetry: () => window.location.reload(),
  };
  return <GoalDetailScreen {...props} />;
}
