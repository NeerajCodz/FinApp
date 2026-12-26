'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { isGroupRangeCovered } from '@/lib/offline/repository';
import type { LocalRecord } from '@/lib/offline/repository';

import { FinanceEmptyState, SettleCard, settleStyles } from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { ListSkeleton } from '@finapp/ui/web';
type Group = LocalRecord & { name?: string; currency?: string };
type Transaction = LocalRecord & {
  groupId?: string;
  type?: string;
  status?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  categoryId?: string;
  title?: string;
  occurredAt?: number;
  deletedAt?: number;
};
type Category = LocalRecord & { name?: string };
const aliases = (record: LocalRecord) =>
  [record.id, record._id, record.cloudId].filter((id): id is string => typeof id === 'string');
const amount = (value: unknown) =>
  typeof value === 'bigint'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? BigInt(Math.trunc(value))
      : typeof value === 'string' && /^-?\d+$/.test(value)
        ? BigInt(value)
        : 0n;

export default function GroupAnalyticsPage() {
  const { id: routeId } = useParams<{ id: string }>();
  const { userId, isConnected, fetchGroupRange } = useBrowserSync();
  const {
    records: groups,
    loading: groupsLoading,
    error: groupsError,
  } = useLocalRecords<Group>('group');
  const {
    records: transactions,
    loading: transactionsLoading,
    error: transactionsError,
  } = useLocalRecords<Transaction>('transaction');
  const { records: categories } = useLocalRecords<Category>('category');
  const group = groups.find((item) => aliases(item).includes(routeId));
  const groupId = group ? String(group.id ?? group._id ?? '') : '';
  const groupIds = new Set(group ? aliases(group) : []);
  const endAt = React.useMemo(() => Date.now() + 1, []);
  const [rangeStatus, setRangeStatus] = React.useState<'loading' | 'ready' | 'offline' | 'error'>(
    'loading',
  );
  const [rangeError, setRangeError] = React.useState('');

  React.useEffect(() => {
    if (!userId || !groupId) return;
    let active = true;
    if (!isConnected) {
      void isGroupRangeCovered(userId, groupId, 0, endAt).then(
        (covered) => {
          if (!active) return;
          setRangeStatus(covered ? 'ready' : 'offline');
          setRangeError(
            covered ? '' : 'Offline. Saved entries are shown, but the full history is not cached.',
          );
        },
        (cause: unknown) => {
          if (!active) return;
          setRangeStatus('error');
          setRangeError(describeSyncError(cause, 'Saved range coverage could not be checked.'));
        },
      );
      return () => {
        active = false;
      };
    }
    setRangeStatus('loading');
    setRangeError('');
    void fetchGroupRange(groupId, 0, endAt).then(
      () => {
        if (active) setRangeStatus('ready');
      },
      (cause: unknown) => {
        if (!active) return;
        setRangeStatus('error');
        setRangeError(describeSyncError(cause, 'Group history could not be loaded.'));
      },
    );
    return () => {
      active = false;
    };
  }, [endAt, fetchGroupRange, groupId, isConnected, userId]);

  if (!userId)
    return (
      <div className="finance-page finance-page--wide">
        <h1>Group analytics</h1>
        <p>Sign in to view saved group records.</p>
        <Link className="finance-secondary-action" href="/sign-in">
          Sign in
        </Link>
      </div>
    );
  if (groupsLoading)
    return (
      <div className="finance-page finance-page--wide">
        <p role="status">Loading group analytics…</p>
      </div>
    );
  if (!group)
    return (
      <div className="finance-page finance-page--wide">
        <Link className="finance-secondary-action" href="/groups">
          ← All groups
        </Link>
        <section role="status">
          <h1>Group unavailable</h1>
          <p>
            {groupsError
              ? `Saved group records could not be read: ${groupsError}`
              : 'This group is not saved on this device.'}
          </p>
        </section>
      </div>
    );

  const currency = group.currency ?? 'INR';
  const expenses = transactions.filter(
    (record) =>
      groupIds.has(String(record.groupId ?? '')) &&
      record.type === 'expense' &&
      record.status === 'posted' &&
      record.deletedAt === undefined &&
      record.currency === currency,
  );
  const categoryNames = new Map<string, string>();
  for (const category of categories)
    for (const key of aliases(category)) categoryNames.set(key, category.name ?? 'Uncategorized');
  const total = expenses.reduce((sum, expense) => sum + amount(expense.amountMinor), 0n);
  const average = expenses.length ? total / BigInt(expenses.length) : 0n;
  const byCategory = new Map<string, bigint>();
  for (const expense of expenses) {
    const key = typeof expense.categoryId === 'string' ? expense.categoryId : '';
    byCategory.set(key, (byCategory.get(key) ?? 0n) + amount(expense.amountMinor));
  }
  const topCategories = [...byCategory.entries()]
    .map(([key, value]) => ({
      key,
      name: key ? (categoryNames.get(key) ?? 'Other') : 'Uncategorized',
      value,
    }))
    .sort((a, b) => (a.value > b.value ? -1 : a.value < b.value ? 1 : 0))
    .slice(0, 5);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  monthStart.setMonth(monthStart.getMonth() - 5);
  const monthly = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart);
    date.setMonth(monthStart.getMonth() + index);
    return {
      key: `${date.getFullYear()}-${date.getMonth()}`,
      label: new Intl.DateTimeFormat('en', { month: 'short' }).format(date),
      value: 0n,
    };
  });
  const monthMap = new Map(monthly.map((item) => [item.key, item]));
  for (const expense of expenses) {
    const date = new Date(Number(expense.occurredAt ?? 0));
    const bucket = monthMap.get(`${date.getFullYear()}-${date.getMonth()}`);
    if (bucket) bucket.value += amount(expense.amountMinor);
  }
  const maxMonth = monthly.reduce((max, item) => (item.value > max ? item.value : max), 0n) || 1n;
  const maxCategory =
    topCategories.reduce((max, item) => (item.value > max ? item.value : max), 0n) || 1n;
  const rangeBusy = rangeStatus === 'loading' || transactionsLoading;
  const statusText =
    rangeStatus === 'offline'
      ? rangeError
      : rangeStatus === 'error'
        ? `Analytics may be incomplete: ${rangeError}`
        : !isConnected && rangeStatus === 'ready'
          ? 'Offline · showing saved group history'
          : rangeStatus === 'loading' && isConnected
            ? 'Updating full group history…'
            : '';

  return (
    <div className={`${settleStyles.page} ${settleStyles.groupPage}`}>
      <header className={settleStyles.heading}>
        <Link
          aria-label="Back to group"
          className={settleStyles.back}
          href={`/group/${encodeURIComponent(routeId)}`}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div className={settleStyles.headingCopy}>
          <h1>Analytics</h1>
          <p className={settleStyles.muted}>
            {group.name ?? 'Group'} · {currency}
          </p>
        </div>
      </header>
      {groupsError || transactionsError ? (
        <p role="alert" className="finance-form-error">
          Saved analytics data could not be fully read. {groupsError ?? transactionsError}
        </p>
      ) : null}
      {statusText ? (
        <p role={rangeStatus === 'error' ? 'alert' : 'status'} className={settleStyles.muted}>
          {statusText}
        </p>
      ) : null}
      {rangeBusy ? (
        <SettleCard>
          <ListSkeleton rows={4} avatar={false} label="Loading analytics" />
        </SettleCard>
      ) : rangeStatus === 'error' ? (
        <SettleCard>
          <div role="alert" className={settleStyles.breakdownHeading}>
            <h2>Analytics unavailable</h2>
            <p className={settleStyles.muted}>{rangeError}</p>
          </div>
        </SettleCard>
      ) : expenses.length === 0 ? (
        <FinanceEmptyState
          kind="analytics"
          title="No group spending yet"
          description="Posted expenses will appear here once the group ledger has activity."
        />
      ) : (
        <>
          <dl className={settleStyles.spendSummary} aria-label="Group spending summary">
            <div>
              <dt>Total spending</dt>
              <dd>{formatMinor(total, currency)}</dd>
            </div>
            <div>
              <dt>Posted expenses</dt>
              <dd>{expenses.length}</dd>
            </div>
            <div>
              <dt>Average expense</dt>
              <dd>{formatMinor(average, currency)}</dd>
            </div>
          </dl>
          <div className={settleStyles.groupColumns}>
            <section className={settleStyles.card} aria-labelledby="monthly-title">
              <div className={settleStyles.breakdownHeading}>
                <h2 id="monthly-title">Monthly spending</h2>
                <p className={settleStyles.muted}>Last six calendar months · {currency}</p>
              </div>
              <dl className={settleStyles.breakdown}>
                {monthly.map((item) => (
                  <div key={item.key} className={settleStyles.monthRow}>
                    <dt>{item.label}</dt>
                    <dd>
                      <span className={settleStyles.track} aria-hidden="true">
                        <span
                          className={settleStyles.chartFill}
                          style={{
                            width: `${item.value ? Math.max(4, Number((item.value * 100n) / maxMonth)) : 0}%`,
                          }}
                        />
                      </span>
                      <strong className={settleStyles.amount}>
                        {formatMinor(item.value, currency)}
                      </strong>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className={settleStyles.card} aria-labelledby="categories-title">
              <div className={settleStyles.breakdownHeading}>
                <h2 id="categories-title">Spending by category</h2>
                <p className={settleStyles.muted}>Top categories by total spending</p>
              </div>
              {topCategories.length ? (
                <dl className={settleStyles.breakdown}>
                  {topCategories.map((item) => {
                    const relativeSpend = Number((item.value * 100n) / maxCategory);
                    return (
                      <div key={item.key} className={settleStyles.categoryRow}>
                        <dt>{item.name}</dt>
                        <dd className={settleStyles.amount}>
                          {formatMinor(item.value, currency)}
                          <span
                            className={settleStyles.track}
                            role="meter"
                            aria-label={`${item.name} spending relative to the highest category`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={relativeSpend}
                          >
                            <span
                              className={settleStyles.chartFill}
                              style={{ width: `${Math.max(2, relativeSpend)}%` }}
                            />
                          </span>
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <FinanceEmptyState
                  kind="category"
                  compact
                  title="No category details"
                  description="Category details will appear when expenses have categories."
                />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
