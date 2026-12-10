import type { LocalEntity, LocalRecord } from '../repository';

type TransactionRelated = {
  categories: readonly LocalRecord[];
  groups: readonly LocalRecord[];
  payers: readonly LocalRecord[];
  participants: readonly LocalRecord[];
  tags: readonly LocalRecord[];
  receipts: readonly LocalRecord[];
};

export function transactionRelatedRecords(
  userId: string,
  related: TransactionRelated,
): Partial<Record<LocalEntity, readonly LocalRecord[]>> {
  // Related accounts are sanitized projections, not complete account snapshots.
  return {
    category: related.categories.filter((record) => record.ownerId === userId),
    group: related.groups,
    expensePayer: related.payers,
    expenseParticipant: related.participants,
    transactionTag: related.tags,
    receiptMetadata: related.receipts,
  };
}
