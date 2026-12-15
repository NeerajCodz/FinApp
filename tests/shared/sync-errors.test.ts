import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import {
  describeSyncError,
  outboxErrorText,
  rejectedDefault,
  syncErrorCode,
} from '../../packages/ui/src/finance/syncErrors';

describe('shared client error translator (syncErrors)', () => {
  it('translates wrapped Convex Error strings into plain sentences', () => {
    const invalidAccount = new Error(
      '[CONVEX M(transactions/mutations:create)] [Request ID: 9f12a3b4] Server Error\nUncaught Error: INVALID_ACCOUNT\n    at handler (../convex/transactions/mutations.ts:42:10)',
    );
    expect(syncErrorCode(invalidAccount)).toBe('INVALID_ACCOUNT');
    expect(describeSyncError(invalidAccount, 'Could not save.')).toBe(
      'That account is no longer available.',
    );

    const notMember = new Error(
      '[CONVEX M(groups/mutations:addExpense)] Uncaught Error: NOT_MEMBER',
    );
    expect(syncErrorCode(notMember)).toBe('NOT_MEMBER');
    expect(describeSyncError(notMember, 'Could not save.')).toBe(
      'You are no longer a member of this group.',
    );
  });

  it('translates structured ConvexError({ code, message }) objects', () => {
    const knownAiError = new ConvexError({
      code: 'AI_RATE_LIMITED',
      message: 'You have reached today’s limit for this AI feature. Try again tomorrow.',
    });
    expect(syncErrorCode(knownAiError)).toBe('AI_RATE_LIMITED');
    expect(describeSyncError(knownAiError, 'Fallback')).toBe(
      'You have reached today’s limit for this AI feature. Try again tomorrow.',
    );

    const customStructured = new ConvexError({
      code: 'UNMAPPED_CUSTOM_CODE',
      message: 'Please wait a minute before exporting again.',
    });
    expect(syncErrorCode(customStructured)).toBeNull();
    expect(describeSyncError(customStructured, 'Fallback')).toBe(
      'Please wait a minute before exporting again.',
    );

    const unsafeStructured = new ConvexError({
      code: 'UNMAPPED_CUSTOM_CODE',
      message: '[CONVEX M(export)] Uncaught Error: INTERNAL_FAILURE',
    });
    expect(describeSyncError(unsafeStructured, 'Could not export.')).toBe('Could not export.');

    const rawCodeStructured = new ConvexError({
      code: 'UNMAPPED_CUSTOM_CODE',
      message: 'RAW_INTERNAL_TOKEN',
    });
    expect(describeSyncError(rawCodeStructured, 'Could not export.')).toBe('Could not export.');
  });

  it('maps offline sync provider codes to plain sentences with recovery guidance', () => {
    for (const code of [
      'SYNC_FAILED',
      'LOCAL_STORAGE_FAILED',
      'SYNC_OFFLINE',
      'SYNC_PARENT_PENDING',
      'RANGE_SYNC_FAILED',
    ] as const) {
      expect(syncErrorCode(code)).toBe(code);
      const text = describeSyncError(new Error(code), 'Fallback');
      expect(text).not.toBe('Fallback');
      expect(text).not.toMatch(/\b[A-Z][A-Z0-9_]{3,}\b/);
    }
  });

  it('never leaks raw Convex metadata or uppercase codes from outboxErrorText', () => {
    const rawConvex = new Error(
      '[CONVEX M(foo:bar)] [Request ID: abc123] Server Error\nUncaught Error: SOME_UNKNOWN_BACKEND_CODE',
    );
    const outboxText = outboxErrorText(rawConvex);
    expect(outboxText).toBe('This change could not sync. Try again.');
    expect(outboxText).not.toContain('[CONVEX');
    expect(outboxText).not.toContain('Request ID');
    expect(outboxText).not.toContain('SOME_UNKNOWN_BACKEND_CODE');

    expect(outboxErrorText(null)).toBe('This change could not sync. Try again.');
    expect(outboxErrorText('SYNC_FAILED')).toBe(
      'Could not sync your changes right now. Check your connection and try again.',
    );
    expect(outboxErrorText('LOCAL_STORAGE_FAILED')).toBe(
      'Could not read local offline data on this device. Refresh or try again.',
    );
  });

  it('preserves conflict detection and rejected default detection', () => {
    const conflict = new Error(
      '[CONVEX M(groups/mutations:updateExpense)] Uncaught Error: TRANSACTION_CHANGED',
    );
    expect(syncErrorCode(conflict)).toBe('TRANSACTION_CHANGED');
    expect(syncErrorCode(outboxErrorText(conflict))).toBe('TRANSACTION_CHANGED');

    expect(
      rejectedDefault(
        { operation: 'user.defaultAccount', payload: { accountId: 'acc-1' } },
        new Error('Uncaught Error: INVALID_ACCOUNT'),
      ),
    ).toEqual({ field: 'defaultAccountId', id: 'acc-1' });

    expect(
      rejectedDefault(
        {
          operation: 'user.defaultCategory',
          payload: { categoryId: 'cat-1', transactionType: 'expense' },
        },
        new ConvexError({ code: 'INVALID_CATEGORY', message: 'Category gone' }),
      ),
    ).toEqual({ field: 'defaultExpenseCategoryId', id: 'cat-1' });
  });

  it('maps all Convex list error codes to plain sentences without raw metadata', () => {
    const listCodes = [
      'INVALID_LIST_RECIPIENT',
      'LIST_RECIPIENT_NOT_FOUND',
      'LIST_TRANSACTION_UNAVAILABLE',
      'INVALID_LIST_TRANSACTION',
      'LIST_ITEM_NOT_FOUND',
      'OWNER_MUST_LEAVE_LIST_TO_REMOVE',
      'CREATOR_ROLE_LOCKED',
      'USE_LIST_LEAVE_ACTION',
      'LIST_DESCRIPTION_TOO_LONG',
      'INVALID_LIST_ICON',
      'INVALID_LIST_COLOR',
      'INVALID_LINK_EXPIRY',
      'LIST_MUST_HAVE_AN_OWNER',
    ] as const;

    for (const code of listCodes) {
      const wrapped = new Error(
        `[CONVEX M(lists/mutations:setMember)] [Request ID: req-42] Server Error\nUncaught Error: ${code}\n    at handler (../convex/lists/mutations.ts:126:10)`,
      );
      expect(syncErrorCode(wrapped)).toBe(code);
      const message = describeSyncError(wrapped, 'Could not update the list.');
      expect(message).not.toBe('Could not update the list.');
      expect(message).not.toContain('[CONVEX');
      expect(message).not.toContain('Request ID');
      expect(message).not.toMatch(/\b[A-Z][A-Z0-9_]{3,}\b/);
    }
  });

  it('falls back safely for unknown list or split-expense errors', () => {
    const unknownConvex = new Error(
      '[CONVEX M(lists/mutations:update)] [Request ID: deadbeef] Server Error\nUncaught Error: UNKNOWN_LIST_FAILURE',
    );
    expect(syncErrorCode(unknownConvex)).toBeNull();
    expect(describeSyncError(unknownConvex, 'Could not save this list.')).toBe(
      'Could not save this list.',
    );

    const unknownSplit = new Error('Unexpected database constraint violation');
    expect(describeSyncError(unknownSplit, 'Could not save this split.')).toBe(
      'Could not save this split.',
    );
  });
});
