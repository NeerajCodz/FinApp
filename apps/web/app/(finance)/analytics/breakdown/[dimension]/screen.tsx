'use client';

import React, { useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import {
  Button,
  CardListSkeleton,
  Empty,
  Heading,
  IconButton,
  PageHeader,
  Text,
  Typography,
} from '@finapp/ui/web';
import {
  buildAliasMap,
  normalizeAnalyticsAccounts,
  normalizeAnalyticsCategories,
  normalizeAnalyticsTransactions,
  type AnalyticsBreakdownRawQuery,
} from '@finapp/ui/analytics/model';
import { useAnalyticsBreakdown } from '@finapp/ui/analytics/use-analytics';
import {
  CategoryIcon,
  FinanceEmptyState,
  TransactionRow,
  formatTransactionDate,
} from '@finapp/ui/finance';
import { formatMinor } from '@convex/shared/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import type { LocalRecord } from '@/lib/offline/repository';
import { belongsToUser, SignInGate } from '../../../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import styles from '../../../../../../../packages/ui/src/analytics/web/Dashboard.module.css';

type Profile = LocalRecord & { defaultCurrency?: string; timezone?: string };

export default function AnalyticsBreakdownPage() {
  const router = useRouter();
  const params = useParams<{ dimension: string }>();
  const dimension = Array.isArray(params.dimension) ? params.dimension[0] : params.dimension;
  const { userId, fetchTransactionRange, isConnected } = useBrowserSync();
  const {
    records: profileRecords,
    loading: profileLoading,
    error: profileError,
  } = useLocalRecords<Profile>('profile');
  const {
    records: categoryRecords,
    loading: categoryLoading,
    error: categoryError,
  } = useLocalRecords<LocalRecord>('category');
  const {
    records: accountRecords,
    loading: accountLoading,
    error: accountError,
  } = useLocalRecords<LocalRecord>('account');
  const {
    records: transactionRecords,
    loading: transactionLoading,
    error: transactionError,
  } = useLocalRecords<LocalRecord>('transaction');
  const [rawQuery, setRawQuery] = React.useState<AnalyticsBreakdownRawQuery | null>(null);
  const [rangeLoading, setRangeLoading] = React.useState(false);
  const [rangeError, setRangeError] = React.useState('');
  const [serverRangeLoaded, setServerRangeLoaded] = React.useState(false);

  React.useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    setRawQuery({
      dimension,
      key: search.get('key') ?? '',
      period: search.get('period') ?? '',
      startAt: search.get('startAt') ?? '',
      endAt: search.get('endAt') ?? '',
      currency: search.get('currency') ?? '',
      account: search.get('account') ?? 'all',
      category: search.get('category') ?? 'all',
      type: search.get('type') ?? 'all',
    });
  }, [dimension]);

  const profile = profileRecords[0];
  const timeZone = profile?.timezone ?? 'UTC';
  const defaultCurrency = profile?.defaultCurrency ?? 'INR';

  const normalizedCategories = useMemo(
    () =>
      normalizeAnalyticsCategories(
        categoryRecords.filter((item) => Boolean(userId && belongsToUser(item, userId))),
      ),
    [categoryRecords, userId],
  );
  const normalizedAccounts = useMemo(
    () =>
      normalizeAnalyticsAccounts(
        accountRecords.filter((item) => Boolean(userId && belongsToUser(item, userId))),
      ),
    [accountRecords, userId],
  );
  const normalizedTransactions = useMemo(
    () =>
      normalizeAnalyticsTransactions(
        transactionRecords.filter((item) => Boolean(userId && belongsToUser(item, userId))),
        defaultCurrency,
      ),
    [defaultCurrency, transactionRecords, userId],
  );

  const { query, result } = useAnalyticsBreakdown({
    rawQuery,
    defaultCurrency,
    timeZone,
    transactions: normalizedTransactions,
    categories: normalizedCategories,
    accounts: normalizedAccounts,
    ready: rawQuery !== null,
  });

  const categoryById = useMemo(() => buildAliasMap(normalizedCategories), [normalizedCategories]);
  const accountById = useMemo(() => buildAliasMap(normalizedAccounts), [normalizedAccounts]);

  React.useEffect(() => {
    if (!userId || !query.valid || !isConnected) return;
    let live = true;
    setRangeLoading(true);
    setRangeError('');
    setServerRangeLoaded(false);
    void fetchTransactionRange(query.startAt, query.endAt)
      .then(() => {
        if (live) setServerRangeLoaded(true);
      })
      .catch((cause: unknown) => {
        if (live)
          setRangeError(
            !isConnected
              ? 'Offline: only transactions already cached in this browser are included.'
              : describeSyncError(cause, 'Could not load this date range.'),
          );
      })
      .finally(() => {
        if (live) setRangeLoading(false);
      });
    return () => {
      live = false;
    };
  }, [fetchTransactionRange, isConnected, query.endAt, query.startAt, query.valid, userId]);

  const dataError = profileError ?? categoryError ?? accountError ?? transactionError;
  const loading =
    rawQuery === null || profileLoading || categoryLoading || accountLoading || transactionLoading;

  if (!userId)
    return (
      <SignInGate eyebrow="ANALYTICS BREAKDOWN" title="Your spending stays private.">
        Sign in to inspect a breakdown from finance data saved in this browser.
      </SignInGate>
    );

  const unavailable =
    (rawQuery !== null && !query.valid) ||
    (!profileLoading && !profile) ||
    (result && !result.item && !rangeLoading && !rangeError);

  return (
    <div className={`finance-page finance-page--wide ${styles.dashboard}`}>
      <PageHeader
        className={styles.breakdownHeader}
        leading={
          <IconButton label="Go back" variant="ghost" onPress={() => router.back()}>
            <ArrowLeft size={21} aria-hidden="true" />
          </IconButton>
        }
        title={query.dimensionTitle}
      />

      {unavailable ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <Empty
            title="Breakdown unavailable"
            headingLevel={2}
            description="This selection or date range is no longer available."
          />
          <Button onPress={() => router.replace('/analytics')}>Back to analytics</Button>
        </div>
      ) : dataError ? (
        <div role="alert" style={{ display: 'grid', gap: 12 }}>
          <Text>Analytics data could not be opened: {dataError}</Text>
          <Button variant="outline" onPress={() => window.location.reload()}>
            Retry
          </Button>
          <Button variant="outline" onPress={() => router.replace('/analytics')}>
            Back to analytics
          </Button>
        </div>
      ) : (
        <>
          {rangeError && (
            <div role="alert" style={{ display: 'grid', gap: 10 }}>
              <Text>
                {result?.item
                  ? 'Showing saved data. Refresh failed; share may be incomplete.'
                  : 'Breakdown data is unavailable.'}
              </Text>
              <Button variant="outline" onPress={() => window.location.reload()}>
                Retry
              </Button>
            </div>
          )}
          {rangeLoading && <Typography variant="caption">Refreshing transactions…</Typography>}
          {loading ? (
            <CardListSkeleton cards={1} rows={5} label="Loading breakdown" />
          ) : result?.item ? (
            <>
              <section className={styles.breakdownSummary} aria-labelledby="breakdown-selection">
                {query.dimension === 'category' && (
                  <CategoryIcon label={result.item.label} icon={result.categoryIcon} />
                )}
                <div>
                  <Heading level={2} variant="heading" id="breakdown-selection">
                    {result.item.label}
                  </Heading>
                  <Typography variant="caption">
                    {result.sharePercent === null
                      ? 'Net spending'
                      : `${result.sharePercent}% of spending`}{' '}
                    · {query.period}
                  </Typography>
                </div>
                <Typography variant="metric">
                  {formatMinor(result.item.amountMinor, query.currency)}
                </Typography>
              </section>
              {result.rows.length === 0 ? (
                <FinanceEmptyState
                  kind="transaction"
                  compact
                  title="No matching transactions"
                  description={
                    serverRangeLoaded
                      ? 'No posted expenses or refunds match this breakdown.'
                      : 'No matching saved rows. Refresh to confirm the full period.'
                  }
                />
              ) : (
                <div className={styles.breakdownRows}>
                  {result.rows.map((record) => {
                    const category = categoryById.get(record.categoryId ?? '');
                    const account = accountById.get(record.accountId ?? '');
                    return (
                      <TransactionRow
                        key={record.id}
                        title={
                          record.title ??
                          record.merchant ??
                          (record.type === 'refund' ? 'Refund' : 'Expense')
                        }
                        merchant={record.merchant}
                        category={category?.name}
                        categoryIcon={category?.icon}
                        account={account?.name}
                        date={
                          record.occurredAt
                            ? formatTransactionDate(
                                record.occurredAt,
                                record.hasTime === true,
                                timeZone,
                              )
                            : undefined
                        }
                        status={record.status}
                        amountMinor={record.amountMinor}
                        currency={query.currency}
                        type={record.type === 'refund' ? 'refund' : 'expense'}
                        semanticType={
                          record.type === 'expense' && record.groupId ? 'split' : undefined
                        }
                        onPress={() => router.push(`/transaction/${encodeURIComponent(record.id)}`)}
                      />
                    );
                  })}
                </div>
              )}
            </>
          ) : rangeError ? (
            <Empty
              title="Breakdown unavailable"
              headingLevel={2}
              description="The selected transactions could not be loaded."
              action={
                <Button onPress={() => router.replace('/analytics')}>Back to analytics</Button>
              }
            />
          ) : (
            <CardListSkeleton cards={1} rows={5} label="Loading breakdown" />
          )}
        </>
      )}
    </div>
  );
}
