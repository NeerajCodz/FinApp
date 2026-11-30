/**
 * Turns Convex error codes (which arrive wrapped in request metadata, e.g.
 * "[CONVEX M(groups/mutations:updateExpense)] ... Uncaught Error: TRANSACTION_CHANGED") into
 * sentences people can act on. Pure, so the sync engines and screens on both platforms share it.
 */
const messages = {
  TRANSACTION_CHANGED:
    'Someone else changed this expense. Review the latest version and try again.',
  INSUFFICIENT_PERMISSION: 'You no longer have permission to make this change.',
  SETTLEMENT_EXCEEDS_BALANCE: 'This payment is more than what is currently owed.',
  OUTSTANDING_BALANCE: 'Settle the outstanding balance in this group first.',
  NOT_MEMBER: 'You are no longer a member of this group.',
  INVALID_SPLIT: 'The split no longer adds up to the total.',
  ITEMS_TOTAL_MISMATCH: 'The line items no longer add up to the total.',
  INVALID_ITEMS: 'One of the line items is not valid.',
  GROUP_ARCHIVED: 'This group was archived, so it can no longer change.',
  GROUP_UNAVAILABLE: 'This group is no longer available.',
  CURRENCY_MISMATCH: 'The account currency does not match the group currency.',
  INVALID_CATEGORY: 'That category is no longer available.',
  INVALID_ACCOUNT: 'That account is no longer available.',
  AUTH_REQUIRED: 'Sign in again to sync this change.',
} as const;

export type KnownSyncErrorCode = keyof typeof messages;

/**
 * Finds a known error code anywhere in an error or message. Already-readable messages (as
 * stored on outbox entries) map back to their code too.
 */
export function syncErrorCode(error: unknown): KnownSyncErrorCode | null {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  for (const code of Object.keys(messages) as KnownSyncErrorCode[])
    if (new RegExp(`\\b${code}\\b`).test(text) || text === messages[code]) return code;
  return null;
}

/** A readable sentence for a sync or mutation failure, or `fallback` for unknown errors. */
export function describeSyncError(
  error: unknown,
  fallback = 'This change could not sync.',
): string {
  const code = syncErrorCode(error);
  return code ? messages[code] : fallback;
}

/**
 * The text stored as an outbox entry's lastError: readable for known codes, otherwise the raw
 * message (single line, bounded) so diagnostics are not lost.
 */
export function outboxErrorText(error: unknown): string {
  const code = syncErrorCode(error);
  if (code) return messages[code];
  const raw = error instanceof Error ? error.message : 'SYNC_FAILED';
  return raw.replace(/[\r\n]+/g, ' ').slice(0, 240);
}

/** The profile fields a queued `user.defaultAccount` / `user.defaultCategory` write sets. */
export type ProfileDefaultField =
  'defaultAccountId' | 'defaultExpenseCategoryId' | 'defaultIncomeCategoryId';

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so sync engines drop the entry and forget the local default.
 * Returns the profile field and the rejected id, or null when the failure is anything else.
 */
export function rejectedDefault(
  entry: { operation: string; payload: Record<string, unknown> },
  error: unknown,
): { field: ProfileDefaultField; id: string } | null {
  const code = syncErrorCode(error);
  const { operation, payload } = entry;
  if (operation === 'user.defaultAccount') {
    if (code !== 'INVALID_ACCOUNT' || typeof payload.accountId !== 'string') return null;
    return { field: 'defaultAccountId', id: payload.accountId };
  }
  if (operation !== 'user.defaultCategory') return null;
  if (code !== 'INVALID_CATEGORY' || typeof payload.categoryId !== 'string') return null;
  if (payload.transactionType === 'expense')
    return { field: 'defaultExpenseCategoryId', id: payload.categoryId };
  if (payload.transactionType === 'income')
    return { field: 'defaultIncomeCategoryId', id: payload.categoryId };
  return null;
}
