export const DEFAULT_TRASH_RETENTION_DAYS = 30;

export type TrashRetentionRecord = {
  trashRetentionDays?: unknown;
  updatedAt?: unknown;
};

export type TrashMoveSubject = 'transaction' | 'transactions' | 'recurring' | 'goal' | 'list';

/**
 * Resolves the user's configured Trash retention in days from synced `userSettings` records.
 * `0` means Trash items stay until permanently deleted ("Never" auto-deleted).
 * Falls back to `DEFAULT_TRASH_RETENTION_DAYS` (30) when unset or invalid.
 */
export function resolveTrashRetentionDays(settings: readonly object[] = []): number {
  let best: { days: number; updatedAt: number } | undefined;
  for (const value of settings) {
    const record = value as TrashRetentionRecord;
    const days = record.trashRetentionDays;
    if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) continue;
    const timestamp = Number(record.updatedAt);
    const updatedAt = Number.isFinite(timestamp) ? timestamp : 0;
    if (!best || updatedAt >= best.updatedAt) {
      best = { days: Math.floor(days), updatedAt };
    }
  }
  return best ? best.days : DEFAULT_TRASH_RETENTION_DAYS;
}

export function formatTrashRetentionDuration(days: number): string {
  const normalized =
    Number.isFinite(days) && days >= 0 ? Math.floor(days) : DEFAULT_TRASH_RETENTION_DAYS;
  return `${normalized} ${normalized === 1 ? 'day' : 'days'}`;
}

export function trashMoveDescription(subject: TrashMoveSubject, retentionDays: number): string {
  const days =
    Number.isFinite(retentionDays) && retentionDays >= 0
      ? Math.floor(retentionDays)
      : DEFAULT_TRASH_RETENTION_DAYS;
  if (days === 0) {
    switch (subject) {
      case 'transaction':
        return 'This transaction will move to Trash and stay recoverable until you permanently delete it.';
      case 'transactions':
        return 'Deleted transactions move to Trash and stay recoverable until you permanently delete them.';
      case 'recurring':
        return 'This recurring schedule will move to Trash and stay recoverable until you permanently delete it.';
      case 'goal':
        return 'Archived goals move to Trash and stay recoverable until you permanently delete them.';
      case 'list':
        return 'Transactions stay in their owners’ records. The list stays in Trash until you permanently delete it.';
    }
  }
  const duration = formatTrashRetentionDuration(days);
  switch (subject) {
    case 'transaction':
      return `This transaction will move to Trash and stay recoverable for ${duration} before permanent removal.`;
    case 'transactions':
      return `Deleted transactions move to Trash and stay recoverable for ${duration} before permanent removal.`;
    case 'recurring':
      return `This recurring schedule will move to Trash and stay recoverable for ${duration} before permanent removal.`;
    case 'goal':
      return `Archived goals move to Trash and stay recoverable for ${duration} before permanent removal.`;
    case 'list':
      return `Transactions stay in their owners’ records. The list stays in Trash for ${duration}.`;
  }
}
