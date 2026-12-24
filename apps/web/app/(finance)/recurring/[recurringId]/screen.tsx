'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  RecurringDetailView,
  resolveTrashRetentionDays,
  trashMoveDescription,
  type RecurringLinkedTransactionView,
  type RecurringRecordValues,
  type RecurringRuleView,
  type RecurringUpdateValues,
} from '@finapp/ui/finance';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';
import { parseMinor } from '@convex/shared/money';
import { useLocalRecords } from '@/lib/offline/hooks';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { Button, useConfirm, useDocumentTitle } from '@finapp/ui/web';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Rule = LocalRecord &
  RecurringRuleView & {
    template?: {
      type?: string;
      accountId?: string;
      categoryId?: string;
      amountMinor?: bigint | number | string;
      currency?: string;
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
type Transaction = LocalRecord & {
  title?: string;
  type?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  accountId?: string;
  categoryId?: string;
  recurringRuleId?: string;
  occurredAt?: number;
  status?: string;
  deletedAt?: number;
};
function idOf(record: LocalRecord) {
  return String(record.id ?? record._id ?? '');
}
function aliases(record: LocalRecord | undefined): string[] {
  if (!record) return [];
  return [idOf(record), String(record.cloudId ?? ''), String(record._id ?? '')].filter(Boolean);
}

export default function RecurringDetailScreen() {
  const { recurringId } = useParams<{ recurringId: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { userId } = useBrowserSync();
  const rulesState = useLocalRecords<Rule>('recurringRule');
  const accountsState = useLocalRecords<Account>('account');
  const settingsState = useLocalRecords('settings');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState);
  const categoriesState = useLocalRecords<Category>('category');
  const transactionsState = useLocalRecords<Transaction>('transaction');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const requestedId = decodeURIComponent(String(recurringId ?? ''));
  const rule = rulesState.records.find((item) => aliases(item).includes(requestedId));
  useDocumentTitle(typeof rule?.title === 'string' ? rule.title : undefined, 'Finapp', '—');
  const accountId = String(rule?.template?.accountId ?? '');
  const account = accountsState.records.find((item) => aliases(item).includes(accountId));
  const categoryId = String(rule?.template?.categoryId ?? '');
  const category = categoriesState.records.find((item) => aliases(item).includes(categoryId));

  const ruleAliases = React.useMemo(() => new Set(aliases(rule)), [rule]);
  const linkedTransactions = React.useMemo<RecurringLinkedTransactionView[]>(() => {
    if (!ruleAliases.size) return [];
    return transactionsState.records
      .filter(
        (tx) =>
          tx.deletedAt === undefined &&
          typeof tx.recurringRuleId === 'string' &&
          ruleAliases.has(tx.recurringRuleId),
      )
      .slice()
      .sort((a, b) => Number(b.occurredAt ?? 0) - Number(a.occurredAt ?? 0))
      .map((tx) => {
        const txAccount = accountsState.records.find((a) =>
          aliases(a).includes(String(tx.accountId ?? '')),
        );
        const txCategory = categoriesState.records.find((c) =>
          aliases(c).includes(String(tx.categoryId ?? '')),
        );
        return {
          id: idOf(tx),
          title: tx.title,
          type: tx.type,
          amountMinor: tx.amountMinor,
          currency: tx.currency,
          occurredAt: tx.occurredAt,
          status: tx.status,
          accountName: txAccount?.name,
          categoryName: txCategory?.name,
        };
      });
  }, [accountsState.records, categoriesState.records, ruleAliases, transactionsState.records]);

  async function toggle() {
    if (!userId || !rule || pending) return;
    const id = idOf(rule);
    setPending(true);
    setError(null);
    try {
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.setEnabled',
        { ...rule, enabled: !rule.enabled },
        { ruleId: id, enabled: !rule.enabled },
        { recordId: id, dependencies: rule.cloudId || rule._id ? [] : [`recurringRule:${id}`] },
      );
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this schedule.'));
    } finally {
      setPending(false);
    }
  }

  async function update(values: RecurringUpdateValues): Promise<boolean> {
    if (!userId || !rule || pending) return false;
    const targetAccount = accountsState.records.find(
      (item) => aliases(item).includes(values.accountId) && item.archivedAt === undefined,
    );
    if (!targetAccount) {
      setError('Choose an active account.');
      return false;
    }
    const targetCategory = values.categoryId
      ? categoriesState.records.find(
          (item) => aliases(item).includes(values.categoryId!) && item.archivedAt === undefined,
        )
      : undefined;
    setPending(true);
    setError(null);
    try {
      const id = idOf(rule);
      const currency = targetAccount.currency ?? 'INR';
      const amountMinor = parseMinor(values.amount, currency);
      if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
      const targetAccountId = idOf(targetAccount);
      const targetCategoryId = targetCategory ? idOf(targetCategory) : null;
      const now = Date.now();
      const updatedRecord: LocalRecord = {
        ...rule,
        name: values.name.trim(),
        template: {
          type: values.type,
          title: values.name.trim(),
          amountMinor,
          accountId: targetAccountId,
          currency,
          ...(targetCategoryId ? { categoryId: targetCategoryId } : {}),
          ...(values.note ? { note: values.note } : {}),
        },
        frequency: values.frequency,
        interval: values.interval,
        nextOccurrence: values.nextOccurrence,
        updatedAt: now,
      };
      const dependencies: string[] = [];
      if (!rule.cloudId && !rule._id) dependencies.push(`recurringRule:${id}`);
      if (!targetAccount.cloudId && !targetAccount._id)
        dependencies.push(`account:${targetAccountId}`);
      if (targetCategory && !targetCategory.cloudId && !targetCategory._id)
        dependencies.push(`category:${targetCategoryId}`);
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.update',
        updatedRecord,
        {
          ruleId: id,
          name: values.name.trim(),
          type: values.type,
          amountMinor,
          currency,
          accountId: targetAccountId,
          categoryId: targetCategoryId,
          note: values.note,
          frequency: values.frequency,
          interval: values.interval,
          nextOccurrence: values.nextOccurrence,
        },
        { recordId: id, dependencies },
      );
      return true;
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this reminder.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function record(values: RecurringRecordValues): Promise<boolean> {
    if (!userId || !rule || pending) return false;
    if (!account || account.archivedAt !== undefined) {
      setError('The linked account is no longer active. Edit this reminder to choose an account.');
      return false;
    }
    setPending(true);
    setError(null);
    try {
      const id = idOf(rule);
      const currency = String(rule.template?.currency ?? account.currency ?? 'INR');
      const amountMinor = parseMinor(values.amount, currency);
      if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
      const now = Date.now();
      const type = rule.template?.type === 'income' ? 'income' : 'expense';
      const nextDue = nextOccurrence(
        Number(rule.nextOccurrence ?? now),
        (rule.frequency ?? 'monthly') as Recurrence,
        Math.max(1, Number(rule.interval ?? 1)),
      );
      const txRecord: LocalRecord = {
        ownerId: userId,
        accountId: idOf(account),
        type,
        amountMinor,
        currency,
        ...(category ? { categoryId: idOf(category) } : {}),
        recurringRuleId: id,
        title: rule.name || 'Recurring reminder',
        ...(values.note ? { note: values.note } : {}),
        occurredAt: values.occurredAt,
        status: 'posted',
        createdAt: now,
        updatedAt: now,
      };
      const updatedRule: LocalRecord = {
        ...rule,
        id,
        nextOccurrence: nextDue,
        updatedAt: now,
      };
      const dependencies: string[] = [];
      if (!rule.cloudId && !rule._id) dependencies.push(`recurringRule:${id}`);
      if (!account.cloudId && !account._id) dependencies.push(`account:${idOf(account)}`);
      await commitLocalWrite(
        userId,
        'transaction',
        'recurring.recordOccurrence',
        txRecord,
        {
          ruleId: id,
          amountMinor,
          occurredAt: values.occurredAt,
          ...(values.note ? { note: values.note } : {}),
        },
        {
          dependencies,
          relatedRecords: [{ entityType: 'recurringRule', record: updatedRule }],
        },
      );
      return true;
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not record this transaction.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!userId || !rule || pending) return;
    const confirmed = await confirm({
      title: 'Move recurring schedule to Trash?',
      description: trashMoveDescription('recurring', trashRetentionDays),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    if (!confirmed) return;
    const id = idOf(rule);
    setPending(true);
    setError(null);
    try {
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.delete',
        {
          ...rule,
          archivedAt: Date.now(),
          enabled: false,
          enabledBeforeTrash:
            rule.archivedAt === undefined ? rule.enabled : rule.enabledBeforeTrash,
        },
        { ruleId: id },
        {
          recordId: id,
          dependencies: rule.cloudId || rule._id ? [] : [`recurringRule:${id}`],
        },
      );
      router.push('/recurring');
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not delete this schedule.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="finance-page finance-page--medium">
      <RecurringDetailView
        rule={rule ? { ...rule, id: idOf(rule) } : null}
        accounts={accountsState.records.map((a) => ({ ...a, id: idOf(a) }))}
        categories={categoriesState.records.map((c) => ({ ...c, id: idOf(c) }))}
        transactions={linkedTransactions}
        accountName={account?.name}
        accountCurrency={account?.currency}
        categoryName={category?.name}
        loading={rulesState.loading}
        error={rulesState.error ? 'Unable to load schedule.' : undefined}
        actionError={error}
        pending={pending}
        onRetry={() => window.location.reload()}
        onBack={() => router.push('/recurring')}
        onToggle={() => void toggle()}
        onUpdate={update}
        onRecord={record}
        onOpenTransaction={(txId) => router.push(`/transaction/${encodeURIComponent(txId)}`)}
      />
      {rule && (
        <div style={{ marginTop: 16 }}>
          <Button variant="destructive" disabled={pending} onPress={() => void remove()}>
            Move to Trash
          </Button>
        </div>
      )}
    </div>
  );
}
