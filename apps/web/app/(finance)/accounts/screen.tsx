'use client';

import { useRouter } from 'next/navigation';
import {
  AccountsIndexView,
  aggregateLocalAccountBalances,
  isActiveAccountRecord,
  projectAccountBalance,
  projectAccountBalanceDeltas,
} from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import type { LocalRecord } from '@/lib/offline/repository';
import { belongsToUser, idOf, routeIdFor, SignInGate } from '../_personal';

type Account = LocalRecord & {
  name?: string;
  type?: string;
  customType?: string;
  currency?: string;
  icon?: string;
  color?: string;
  isIncludedInTotal?: boolean;
};

export default function AccountsPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const {
    records: accountRecords,
    loading: accountLoading,
    error: accountError,
  } = useLocalRecords<Account>('account');
  const {
    records: transactionRecords,
    loading: transactionLoading,
    error: transactionError,
  } = useLocalRecords('transaction');
  const error = accountError ?? transactionError;

  if (!userId) {
    return (
      <SignInGate eyebrow="ACCOUNTS" title="Your money, organized.">
        Sign in to see accounts saved in your private browser workspace.
      </SignInGate>
    );
  }

  const deltas = projectAccountBalanceDeltas(transactionRecords);
  const accounts = accountRecords
    .filter((record) => belongsToUser(record, userId) && isActiveAccountRecord(record))
    .map((record) => {
      const accountId = idOf(record);
      return {
        id: routeIdFor(accountId),
        name: record.name ?? 'Account',
        type: record.type ?? 'other',
        customType: record.customType,
        currency: record.currency ?? 'INR',
        balanceMinor: projectAccountBalance(record, deltas),
        icon: record.icon,
        color: record.color,
        isIncludedInTotal: record.isIncludedInTotal === true,
      };
    })
    .filter((account) => account.id.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));
  const totals = aggregateLocalAccountBalances(accounts);

  return (
    <AccountsIndexView
      accounts={accounts}
      totals={totals}
      loading={accountLoading || (accounts.length > 0 && transactionLoading)}
      error={error}
      onRetry={() => window.location.reload()}
      onAddAccount={() => router.push('/accounts/new')}
      onOpenAccount={(id) => router.push(`/account/${encodeURIComponent(id)}`)}
    />
  );
}
