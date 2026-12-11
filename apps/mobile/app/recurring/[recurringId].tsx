import React from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { RecurringDetailView, type RecurringRuleView } from '@finapp/ui/finance';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import { Button, useTheme } from '@finapp/ui/native';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Rule = LocalRecord &
  RecurringRuleView & {
    template?: { accountId?: string; amountMinor?: bigint | number | string; currency?: string };
  };
type Account = LocalRecord & { name?: string; cloudId?: string };
function idOf(record: LocalRecord) {
  return String(record.id ?? record._id ?? '');
}

export default function RecurringDetailScreen() {
  const { recurringId } = useLocalSearchParams<{ recurringId: string }>();
  const { userId } = useLocalSync();
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const rulesState = useLocalRecords<Rule>(userId, 'recurringRule');
  const accountsState = useLocalRecords<Account>(userId, 'account');
  const [pending, setPending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const requestedId = Array.isArray(recurringId) ? recurringId[0] : recurringId;
  const rules = rulesState.data ?? [];
  const accounts = accountsState.data ?? [];
  const rule = rules.find((item) =>
    [idOf(item), String(item.cloudId ?? ''), String(item._id ?? '')].includes(
      String(requestedId ?? ''),
    ),
  );
  const accountId = String(rule?.template?.accountId ?? '');
  const account = accounts.find((item) =>
    [idOf(item), String(item.cloudId ?? ''), String(item._id ?? '')].includes(accountId),
  );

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
        accountName={account?.name}
        loading={rulesState.loading}
        error={rulesState.error ? 'Unable to load schedule.' : undefined}
        actionError={actionError}
        pending={pending}
        onRetry={() => {
          rulesState.retry();
          accountsState.retry();
          setActionError(null);
        }}
        onBack={() => router.push('/recurring')}
        onToggle={() => void toggle()}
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
