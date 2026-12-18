export const DEFAULT_TRASH_RETENTION_DAYS = 30;

export type TrashRetentionRecord = {
  trashRetentionDays?: unknown;
  updatedAt?: unknown;
};

export type TrashRetentionState = {
  records?: readonly object[] | null;
  data?: readonly object[] | null;
  loading?: boolean;
  error?: unknown;
};

export type ListTrashRetentionMember = {
  isSelf?: boolean;
  isPrimaryOwner?: boolean;
};

export type ListTrashRetentionTarget = {
  /** Whether the acting user is confirmed to be the list's primary owner (`ownerId`). */
  isPrimaryOwner?: boolean;
  /** Optional list detail members list used to confirm `isSelf && isPrimaryOwner`. */
  members?: readonly ListTrashRetentionMember[] | null;
  /** Optional shared flag from directory rows (unshared owned lists belong to the primary owner). */
  isShared?: boolean;
  /** Acting user's verified Trash retention in days (`undefined` when loading, errored, or unknown). */
  actorRetentionDays?: number;
};

export type TrashMoveSubject = 'transaction' | 'transactions' | 'recurring' | 'goal' | 'list';

/**
 * Resolves the user's verified Trash retention in days from synced `userSettings` records.
 * `0` means Trash items stay until permanently deleted ("Never" auto-deleted).
 * Returns `undefined` when settings are loading, errored, unavailable, or lack a valid
 * `trashRetentionDays` value so callers use neutral wording instead of implying a verified 30 days.
 */
export function resolveTrashRetentionDays(
  input?: readonly object[] | TrashRetentionState | null,
): number | undefined {
  if (!input) return undefined;
  let records: readonly object[] | null | undefined;
  if (Array.isArray(input)) {
    records = input;
  } else {
    const state = input as TrashRetentionState;
    if (state.loading || state.error) return undefined;
    records = state.records ?? state.data;
  }
  if (!records || records.length === 0) return undefined;
  let best: { days: number; updatedAt: number } | undefined;
  for (const value of records) {
    if (!value || typeof value !== 'object') continue;
    const record = value as TrashRetentionRecord;
    const days = record.trashRetentionDays;
    if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) continue;
    const timestamp = Number(record.updatedAt);
    const updatedAt = Number.isFinite(timestamp) ? timestamp : 0;
    if (!best || updatedAt >= best.updatedAt) {
      best = { days: Math.floor(days), updatedAt };
    }
  }
  return best?.days;
}

/**
 * Resolves the Trash retention days that govern a list when moved to Trash.
 * Because the primary owner's Trash retention setting controls list expiry, this only
 * returns `actorRetentionDays` when the acting user is confirmed to be the primary owner.
 * Otherwise returns `undefined` so confirmation copy stays neutral without exposing another
 * person's settings.
 */
export function resolveListTrashRetentionDays(
  target: ListTrashRetentionTarget,
): number | undefined {
  const confirmedPrimaryOwner =
    target.isPrimaryOwner === true ||
    (Array.isArray(target.members) &&
      target.members.some((member) => member.isSelf === true && member.isPrimaryOwner === true)) ||
    (target.isPrimaryOwner === undefined &&
      !Array.isArray(target.members) &&
      target.isShared === false);
  if (!confirmedPrimaryOwner) return undefined;
  return target.actorRetentionDays;
}

export function formatTrashRetentionDuration(days: number): string {
  const normalized =
    Number.isFinite(days) && days >= 0 ? Math.floor(days) : DEFAULT_TRASH_RETENTION_DAYS;
  return `${normalized} ${normalized === 1 ? 'day' : 'days'}`;
}

export function trashMoveDescription(
  subject: TrashMoveSubject,
  retentionDays?: number | null,
): string {
  if (typeof retentionDays !== 'number' || !Number.isFinite(retentionDays) || retentionDays < 0) {
    switch (subject) {
      case 'transaction':
        return 'This transaction will move to Trash and stay recoverable according to your Trash retention setting before permanent removal.';
      case 'transactions':
        return 'Deleted transactions move to Trash and stay recoverable according to your Trash retention setting before permanent removal.';
      case 'recurring':
        return 'This recurring schedule will move to Trash and stay recoverable according to your Trash retention setting before permanent removal.';
      case 'goal':
        return 'Archived goals move to Trash and stay recoverable according to your Trash retention setting before permanent removal.';
      case 'list':
        return 'Transactions stay in their owners’ records. The list moves to Trash and stays recoverable according to the primary owner’s Trash retention setting.';
    }
  }
  const days = Math.floor(retentionDays);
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
