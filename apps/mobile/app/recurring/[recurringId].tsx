import React from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import {
  RecurringDetailView,
  type RecurringLinkedTransactionView,
  type RecurringRecordValues,
  type RecurringRuleView,
  type RecurringUpdateValues,
} from '@finapp/ui/finance';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import { parseMinor } from '@/lib/money';
import type { LocalRecord } from '@/local/repository';
import { Button, useTheme } from '@finapp/ui/native';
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
  const { recurringId } = useLocalSearchParams<{ recurringId: string }>();
  const { userId } = useLocalSync();
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const rulesState = useLocalRecords<Rule>(userId, 'recurringRule');
  const accountsState = useLocalRecords<Account>(userId, 'account');
  const categoriesState = useLocalRecords<Category>(userId, 'category');
  const transactionsState = useLocalRecords<Transaction>(userId, 'transaction');
  const [pending, setPending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const requestedId = Array.isArray(recurringId) ? recurringId[0] : recurringId;
  const rules = rulesState.data ?? [];
  const accounts = accountsState.data;
  const categories = categoriesState.data;
  const transactions = transactionsState.data;
  const rule = rules.find((item) => aliases(item).includes(String(requestedId ?? '')));
  const accountId = String(rule?.template?.accountId ?? '');
  const account = accounts?.find((item) => aliases(item).includes(accountId));
  const categoryId = String(rule?.template?.categoryId ?? '');
  const category = categories?.find((item) => aliases(item).includes(categoryId));

  const ruleAliases = React.useMemo(() => new Set(aliases(rule)), [rule]);
  const linkedTransactions = React.useMemo<RecurringLinkedTransactionView[]>(() => {
    if (!ruleAliases.size || !transactions) return [];
    return transactions
      .filter(
        (tx) =>
          tx.deletedAt === undefined &&
          typeof tx.recurringRuleId === 'string' &&
          ruleAliases.has(tx.recurringRuleId),
      )
      .sort((a, b) => Number(b.occurredAt ?? 0) - Number(a.occurredAt ?? 0))
      .map((tx) => {
        const txAccount = accounts?.find((a) => aliases(a).includes(String(tx.accountId ?? '')));
        const txCategory = categories?.find((c) =>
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
  }, [accounts, categories, ruleAliases, transactions]);

  async function toggle() {
    if (!userId || !rule || pending) return;
    const id = idOf(rule);
    setPending(true);
    setActionError(null);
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
      setActionError(describeSyncError(cause, 'Could not update this schedule.'));
    } finally {
      setPending(false);
    }
  }

  async function update(values: RecurringUpdateValues): Promise<boolean> {
    if (!userId || !rule || pending) return false;
    const targetAccount = accounts?.find(
      (item) => aliases(item).includes(values.accountId) && item.archivedAt === undefined,
    );
    if (!targetAccount) {
      setActionError('Choose an active account.');
      return false;
    }
    const targetCategory = values.categoryId
      ? categories?.find(
          (item) => aliases(item).includes(values.categoryId!) && item.archivedAt === undefined,
        )
      : undefined;
    setPending(true);
    setActionError(null);
    try {
      const id = idOf(rule);
      const currency = targetAccount.currency ?? 'INR';
      const amountMinor = parseMinor(values.amount, currency);
      if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
      const targetAccountId = idOf(targetAccount);
      const targetCategoryId = targetCategory ? idOf(targetCategory) : null;
      const now = Date.now();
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
        {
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
        },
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
      setActionError(describeSyncError(cause, 'Could not update this reminder.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function record(values: RecurringRecordValues): Promise<boolean> {
    if (!userId || !rule || pending) return false;
    if (!account || account.archivedAt !== undefined) {
      setActionError(
        'The linked account is no longer active. Edit this reminder to choose an account.',
      );
      return false;
    }
    setPending(true);
    setActionError(null);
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
      const dependencies: string[] = [];
      if (!rule.cloudId && !rule._id) dependencies.push(`recurringRule:${id}`);
      if (!account.cloudId && !account._id) dependencies.push(`account:${idOf(account)}`);
      await commitLocalWrite(
        userId,
        'transaction',
        'recurring.recordOccurrence',
        {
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
        },
        {
          ruleId: id,
          amountMinor,
          occurredAt: values.occurredAt,
          ...(values.note ? { note: values.note } : {}),
        },
        {
          dependencies,
          relatedRecords: [
            {
              entityType: 'recurringRule',
              record: { ...rule, id, nextOccurrence: nextDue, updatedAt: now },
            },
          ],
        },
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not record this transaction.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  function remove() {
    if (!userId || !rule || pending) return;
    Alert.alert('Move to Trash?', 'This recurring schedule will be moved to Trash.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to Trash',
        style: 'destructive',
        onPress: () => {
          const id = idOf(rule);
          setPending(true);
          setActionError(null);
          void commitLocalWrite(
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
          )
            .then(() => router.push('/recurring'))
            .catch((cause: unknown) =>
              setActionError(describeSyncError(cause, 'Could not delete this schedule.')),
            )
            .finally(() => setPending(false));
        },
      },
    ]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <RecurringDetailView
        rule={rule ? { ...rule, id: idOf(rule) } : null}
        accounts={(accounts ?? []).map((a) => ({ ...a, id: idOf(a) }))}
        categories={(categories ?? []).map((c) => ({ ...c, id: idOf(c) }))}
        transactions={linkedTransactions}
        accountName={account?.name}
        accountCurrency={account?.currency}
        categoryName={category?.name}
        loading={rulesState.loading}
        error={rulesState.error ? 'Unable to load schedule.' : undefined}
        actionError={actionError}
        pending={pending}
        onRetry={() => {
          rulesState.retry();
          accountsState.retry();
          categoriesState.retry();
          transactionsState.retry();
          setActionError(null);
        }}
        onBack={() => router.push('/recurring')}
        onToggle={() => void toggle()}
        onUpdate={update}
        onRecord={record}
        onOpenTransaction={(txId) =>
          router.push(`/transaction/${encodeURIComponent(txId)}` as never)
        }
      />
      {rule && (
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 10,
            paddingBottom: insets.bottom + 12,
            borderTopWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.background,
          }}
        >
          <Button variant="destructive" disabled={pending} onPress={remove}>
            Move to Trash
          </Button>
        </View>
      )}
    </View>
  );
}
