import React from 'react';
import { Card } from '@finapp/ui/native';
import { TransactionRow } from '@finapp/ui/finance';
import { formatTransactionDate } from '../../finance/datetime';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import { HomeHeadingAction, HomeSectionHeading } from './HomeSectionHeading';

const copy = homeCopy.recent;

export function HomeRecent({
  data,
  currency,
  onOpenTransaction,
  onSeeAll,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenTransaction: (id: string) => void;
  onSeeAll: () => void;
}) {
  return (
    <Card style={{ gap: 4 }}>
      <HomeSectionHeading
        eyebrow={copy.eyebrow}
        title={copy.title}
        action={<HomeHeadingAction label={copy.action} onPress={onSeeAll} arrow />}
      />
      {data.transactions.length ? (
        data.transactions.map((transaction) => (
          <TransactionRow
            key={transaction.id}
            title={transaction.title}
            category={transaction.category}
            categoryIcon={transaction.categoryIcon}
            date={formatTransactionDate(
              transaction.occurredAt,
              transaction.hasTime,
              transaction.timeZone,
            )}
            amountMinor={transaction.amountMinor}
            currency={transaction.currency || currency}
            type={transaction.type as 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment'}
            semanticType={transaction.groupId ? 'split' : undefined}
            status={transaction.status === 'pending' ? copy.pending : undefined}
            onPress={() => onOpenTransaction(transaction.id)}
          />
        ))
      ) : (
        <FinanceEmptyState
          kind="activity"
          compact
          title={copy.emptyTitle}
          description={copy.emptyDescription}
        />
      )}
    </Card>
  );
}
