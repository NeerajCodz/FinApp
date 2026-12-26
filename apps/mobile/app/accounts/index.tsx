import React from 'react';
import { router } from 'expo-router';
import {
  AccountsIndexView,
  aggregateLocalAccountBalances,
  isActiveAccountRecord,
  projectAccountBalance,
  projectAccountBalanceDeltas,
} from '@finapp/ui/finance';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { displayAccountName } from '@/lib/ledger';
import type { LocalRecord } from '@/local/repository';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type AccountRecord = LocalRecord & {
  id?: string;
  _id?: string;
  cloudId?: string;
  name: string;
  type: string;
  customType?: string;
  currency: string;
  icon?: string;
  color?: string;
  isIncludedInTotal?: boolean;
};
export default function AccountsScreen() {
  const insets = useSafeAreaInsets();
  const { userId } = useLocalSync();
  const accountState = useLocalRecords<AccountRecord>(userId, 'account');
  const transactionState = useLocalRecords<LocalRecord>(userId, 'transaction');
  if (accountState.error) throw accountState.error;
  if (transactionState.error) throw transactionState.error;

  const deltas = projectAccountBalanceDeltas(transactionState.data ?? []);
  const accounts = (accountState.data ?? [])
    .filter(
      (account) =>
        isActiveAccountRecord(account) &&
        (account.id ?? account._id ?? account.cloudId) !== undefined,
    )
    .sort((left, right) =>
      displayAccountName(left.name).localeCompare(displayAccountName(right.name)),
    )
    .map((account) => {
      const id = account.id ?? account._id ?? account.cloudId!;
      return {
        id,
        name: displayAccountName(account.name),
        type: account.type,
        customType: account.customType,
        currency: account.currency,
        balanceMinor: projectAccountBalance(account, deltas),
        icon: account.icon,
        color: account.color,
        isIncludedInTotal: account.isIncludedInTotal === true,
      };
    });
  const totals = aggregateLocalAccountBalances(accounts);

  return (
    <AccountsIndexView
      accounts={accounts}
      totals={totals}
      loading={accountState.loading || (accounts.length > 0 && transactionState.loading)}
      topInset={insets.top}
      bottomInset={insets.bottom}
      onRetry={() => router.replace('/accounts' as never)}
      onAddAccount={() => router.push('/accounts/new' as never)}
      onOpenAccount={(id) => router.push({ pathname: '/account/[id]', params: { id } } as never)}
    />
  );
}

export { RouteErrorBoundary as ErrorBoundary } from '@/components/AppErrorBoundary';
