import React from 'react';
import { router } from 'expo-router';
import {
  RecurringIndexView,
  type RecurringCreateValues,
  type RecurringRuleView,
} from '@finapp/ui/finance';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import { parseMinor } from '@/lib/money';
import type { LocalRecord } from '@/local/repository';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Rule = LocalRecord &
  RecurringRuleView & {
    frequency?: 'daily' | 'weekly' | 'monthly' | 'yearly';
    template?: {
      type?: string;
      amountMinor?: bigint | number | string;
      currency?: string;
      accountId?: string;
      categoryId?: string;
      note?: string;
    };
  };
type Account = LocalRecord & {
  name?: string;
  currency?: string;
  archivedAt?: number;
  cloudId?: string;
};
type Category = LocalRecord & {
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  archivedAt?: number;
  cloudId?: string;
};
function recordId(record: LocalRecord) {
  return String(record.id ?? record._id ?? '');
}

export default function RecurringScreen() {
  const { userId, isConnected } = useLocalSync();
  const rulesState = useLocalRecords<Rule>(userId, 'recurringRule');
  const accountsState = useLocalRecords<Account>(userId, 'account');
  const categoriesState = useLocalRecords<Category>(userId, 'category');
  const [pending, setPending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  // Rules in Trash are hidden here (restore them from Trash).
  const rules = (rulesState.data ?? []).filter((rule) => rule.archivedAt === undefined);
  const accounts = accountsState.data ?? [];
  const categories = (categoriesState.data ?? []).filter((cat) => cat.archivedAt === undefined);

  async function create(values: RecurringCreateValues): Promise<boolean> {
    if (!userId || pending) return false;
    const account = accounts.find(
      (item) => recordId(item) === values.accountId && item.archivedAt === undefined,
    );
    if (!account) {
      setActionError('Choose an active account.');
      return false;
    }
    const category = values.categoryId
      ? categories.find(
          (item) =>
            recordId(item) === values.categoryId ||
            String(item.cloudId ?? '') === values.categoryId,
        )
      : undefined;
    setPending(true);
    setActionError(null);
    try {
      const currency = account.currency ?? 'INR';
      const amountMinor = parseMinor(values.amount, currency);
      if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
      const createdAt = Date.now();
      if (!Number.isFinite(values.nextOccurrence) || values.nextOccurrence <= createdAt) {
        throw new Error('Choose a future first due date.');
      }
      const dueAt = values.nextOccurrence;
      const accountId = recordId(account);
      const categoryId = category ? recordId(category) : undefined;
      const dependencies: string[] = [];
      if (!account.cloudId && !account._id) dependencies.push(`account:${accountId}`);
      if (category && !category.cloudId && !category._id)
        dependencies.push(`category:${categoryId}`);
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.create',
        {
          ownerId: userId,
          name: values.name.trim(),
          template: {
            type: values.type,
            title: values.name.trim(),
            amountMinor,
            accountId,
            currency,
            ...(categoryId ? { categoryId } : {}),
            ...(values.note ? { note: values.note } : {}),
          },
          frequency: values.frequency,
          interval: 1,
          nextOccurrence: dueAt,
          autoCreate: false,
          reminderSettings: { enabled: true },
          enabled: true,
          createdAt,
          updatedAt: createdAt,
        },
        {
          name: values.name.trim(),
          type: values.type,
          amountMinor,
          currency,
          accountId,
          ...(categoryId ? { categoryId } : {}),
          ...(values.note ? { note: values.note } : {}),
          frequency: values.frequency,
          nextOccurrence: dueAt,
        },
        { dependencies },
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not save this reminder.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function toggle(rule: RecurringRuleView) {
    if (!userId || pending) return;
    const local = rules.find((item) => recordId(item) === rule.id);
    if (!local) {
      setActionError('This schedule is no longer available.');
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.setEnabled',
        { ...local, enabled: !local.enabled },
        { ruleId: rule.id, enabled: !local.enabled },
        {
          recordId: rule.id,
          dependencies: local.cloudId || local._id ? [] : [`recurringRule:${rule.id}`],
        },
      );
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not update this reminder.'));
    } finally {
      setPending(false);
    }
  }

  const loadError = rulesState.error || accountsState.error || categoriesState.error;
  return (
    <RecurringIndexView
      rules={rules.map((rule) => ({ ...rule, id: recordId(rule) }))}
      accounts={accounts.map((account) => ({ ...account, id: recordId(account) }))}
      categories={categories.map((category) => ({ ...category, id: recordId(category) }))}
      loading={rulesState.loading || accountsState.loading || categoriesState.loading}
      error={loadError ? 'Unable to load schedules.' : undefined}
      onRetry={() => {
        rulesState.retry();
        accountsState.retry();
        categoriesState.retry();
      }}
      connected={isConnected}
      pending={pending}
      actionError={actionError}
      onOpen={(id) => router.push(`/recurring/${encodeURIComponent(id)}` as never)}
      onAddAccount={() => router.push('/accounts/new' as never)}
      onToggle={(rule) => void toggle(rule)}
      onCreate={create}
    />
  );
}
