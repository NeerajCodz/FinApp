import { describe, expect, it } from 'vitest';
import {
  formatConflictSummary,
  formatEntityLabel,
  formatFailedChange,
  formatOperationLabel,
} from '../../packages/ui/src/finance/syncDisplay';

describe('syncDisplay formatters', () => {
  it('maps internal operation and entity names to plain-language labels', () => {
    expect(formatOperationLabel('transaction.create')).toBe('New transaction');
    expect(formatOperationLabel('transaction.update')).toBe('Transaction edit');
    expect(formatOperationLabel('transaction.delete')).toBe('Delete transaction');
    expect(formatOperationLabel('account.updateDetails')).toBe('Account edit');
    expect(formatOperationLabel('group.addExpense')).toBe('New group expense');
    expect(formatOperationLabel('custom.action_name')).toBe('Saved change');

    expect(formatEntityLabel('transaction')).toBe('Transaction');
    expect(formatEntityLabel('group')).toBe('Group');
    expect(formatEntityLabel('unknownEntity')).toBe('Item');
  });

  it('formats failed changes with readable title, error, and meta without raw JSON or IDs', () => {
    const now = Date.UTC(2026, 3, 12, 12, 5, 0);
    const summary = formatFailedChange(
      {
        operation: 'transaction.update',
        entityType: 'transaction',
        payload: {
          id: 'tx_internal_987654',
          title: 'Airport taxi',
          amountMinor: 4850n,
          currency: 'USD',
          occurredAt: Date.UTC(2026, 3, 12, 12, 0, 0),
          accountId: 'acc_checking_123',
        },
        retryCount: 2,
        lastError: 'INVALID_ACCOUNT',
        clientUpdatedAt: Date.UTC(2026, 3, 12, 12, 3, 0),
      },
      {
        accounts: { acc_checking_123: 'Checking' },
      },
      now,
    );

    expect(summary.title).toBe('Transaction edit · Airport taxi');
    expect(summary.error).toBe('That account is no longer available.');
    expect(summary.meta).toBe('Tried 2 times · Last attempt 2m ago');
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('4850');
    expect(serialized).not.toContain('tx_internal_987654');
    expect(serialized).not.toContain('acc_checking_123');
    expect(serialized).not.toContain('transaction.update');
  });

  it('formats conflict summaries with structured field diffs and no raw internals', () => {
    const summary = formatConflictSummary(
      {
        entityType: 'transaction',
        localRecord: {
          _id: 'tx_cloud_111',
          id: 'tx_local_222',
          title: 'Airport taxi',
          amountMinor: 4850n,
          currency: 'USD',
          occurredAt: Date.UTC(2026, 3, 12, 12, 0, 0),
          accountId: 'acc_1',
          categoryId: 'cat_1',
          memo: 'Local receipt note',
          version: 2,
          updatedAt: 1712923200000,
        },
        cloudRecord: {
          _id: 'tx_cloud_111',
          title: 'Airport taxi',
          amountMinor: 4500n,
          currency: 'USD',
          occurredAt: Date.UTC(2026, 3, 11, 12, 0, 0),
          accountId: 'acc_2',
          categoryId: 'cat_2',
          memo: 'Cloud note',
          version: 3,
          updatedAt: 1712923205000,
        },
      },
      {
        accounts: { acc_1: 'Checking', acc_2: 'Travel Card' },
        categories: { cat_1: 'Transport', cat_2: 'Travel' },
        locale: 'en-US',
      },
    );

    expect(summary.title).toBe('Transaction · Airport taxi');
    expect(summary.diffs).toEqual(
      expect.arrayContaining([
        { field: 'amountMinor', label: 'Amount', localValue: '$48.50', cloudValue: '$45' },
        { field: 'accountId', label: 'Account', localValue: 'Checking', cloudValue: 'Travel Card' },
        { field: 'categoryId', label: 'Category', localValue: 'Transport', cloudValue: 'Travel' },
        {
          field: 'note',
          label: 'Note',
          localValue: 'Local receipt note',
          cloudValue: 'Cloud note',
        },
      ]),
    );
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('4850');
    expect(serialized).not.toContain('4500');
    expect(serialized).not.toContain('tx_cloud_111');
    expect(serialized).not.toContain('tx_local_222');
    expect(serialized).not.toContain('acc_1');
    expect(serialized).not.toContain('cat_2');
  });
});
