import { formatMinor, minorDigits } from './money';
import { describeSyncError, syncErrorCode } from './syncErrors';

export type SyncDisplayLookup = {
  accounts?: Readonly<Record<string, string>>;
  categories?: Readonly<Record<string, string>>;
  groups?: Readonly<Record<string, string>>;
  locale?: string;
};

export type FailedChangeDisplay = {
  title: string;
  error: string;
  meta: string;
};

export type ConflictFieldDiff = {
  field: string;
  label: string;
  localValue: string;
  cloudValue: string;
};

export type ConflictDisplay = {
  title: string;
  subtitle: string;
  localUpdatedLabel: string;
  cloudUpdatedLabel: string;
  diffs: ConflictFieldDiff[];
};

const OPERATION_LABELS: Record<string, string> = {
  'transaction.create': 'New transaction',
  'transaction.update': 'Transaction edit',
  'transaction.delete': 'Delete transaction',
  'group.create': 'New group',
  'group.update': 'Group edit',
  'group.setMemberRole': 'Group role change',
  'group.addExpense': 'New group expense',
  'group.updateExpense': 'Group expense edit',
  'group.deleteExpense': 'Delete group expense',
  'settlement.create': 'Record payment',
  'settlement.remove': 'Remove payment',
  'account.create': 'New account',
  'account.rename': 'Rename account',
  'account.updateDetails': 'Account edit',
  'account.setIcon': 'Account icon change',
  'account.setColor': 'Account color change',
  'account.archive': 'Archive account',
  'category.create': 'New category',
  'category.rename': 'Rename category',
  'category.setIcon': 'Category icon change',
  'category.setPreferences': 'Category settings',
  'category.setLimit': 'Category limit change',
  'category.archive': 'Archive category',
  'budget.create': 'New category limit',
  'budget.update': 'Category limit edit',
  'budget.archive': 'Archive category limit',
  'goal.create': 'New goal',
  'goal.update': 'Goal edit',
  'goal.setIcon': 'Goal icon change',
  'goal.contribute': 'Goal contribution',
  'goal.updateContribution': 'Goal contribution edit',
  'goal.removeContribution': 'Remove goal contribution',
  'goal.archive': 'Archive goal',
  'recurring.create': 'New recurring rule',
  'recurring.setEnabled': 'Recurring rule change',
  'recurring.delete': 'Delete recurring rule',
  'notification.preferences': 'Notification settings',
  'notification.markRead': 'Notification update',
  'notification.markAllRead': 'Notification update',
  'notification.markUnread': 'Notification update',
  'notification.remove': 'Remove notification',
  'user.update': 'Profile edit',
  'user.defaultAccount': 'Default account',
  'user.defaultCategory': 'Default category',
  'sync.bootstrap': 'Sync history update',
};

const ENTITY_LABELS: Record<string, string> = {
  transaction: 'Transaction',
  account: 'Account',
  accountMember: 'Account member',
  category: 'Category',
  group: 'Group',
  groupMember: 'Group member',
  groupInvite: 'Group invitation',
  expensePayer: 'Expense split',
  expenseParticipant: 'Expense split',
  settlement: 'Payment',
  budget: 'Category limit',
  goal: 'Goal',
  goalContribution: 'Goal contribution',
  recurringRule: 'Recurring rule',
  profile: 'Profile',
  settings: 'Settings',
  notification: 'Notification',
  receiptMetadata: 'Receipt',
  transactionTag: 'Transaction tag',
};

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  refund: 'Refund',
  adjustment: 'Adjustment',
};

const STATUS_LABELS: Record<string, string> = {
  posted: 'Posted',
  pending: 'Pending',
  voided: 'Voided',
};

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toBigIntAmount(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+n?$/.test(value.trim())) {
    const cleaned = value.trim().replace(/n$/, '');
    try {
      return BigInt(cleaned);
    } catch {
      return null;
    }
  }
  return null;
}

function formatAmountValue(
  value: unknown,
  currency: string | null,
  locale?: string,
): string | null {
  const minor = toBigIntAmount(value);
  if (minor === null) return null;
  const code = currency && minorDigits(currency) !== null ? currency.toUpperCase() : 'USD';
  try {
    return formatMinor(minor, code, locale ?? 'en-US');
  } catch {
    return null;
  }
}

function formatDateValue(value: unknown, locale?: string): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  try {
    return new Date(value).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

function formatTimeStamp(timestamp: number | undefined, locale?: string): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return 'recently';
  }
  try {
    return new Date(timestamp).toLocaleTimeString(locale, {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return 'recently';
  }
}

function formatRelativeAge(timestamp: number | undefined, now: number): string | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return null;
  const diffMs = Math.max(0, now - timestamp);
  const seconds = Math.floor(diffMs / 1_000);
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function extractSubject(
  record?: Readonly<Record<string, unknown>> | null,
  lookup?: SyncDisplayLookup,
): string | null {
  if (!record) return null;
  const direct =
    nonEmptyString(record.title) ??
    nonEmptyString(record.name) ??
    nonEmptyString(record.displayName) ??
    nonEmptyString(record.memo) ??
    nonEmptyString(record.note);
  if (direct) return direct;
  const groupId = nonEmptyString(record.groupId);
  if (groupId && lookup?.groups?.[groupId]) return lookup.groups[groupId] ?? null;
  const accountId = nonEmptyString(record.accountId);
  if (accountId && lookup?.accounts?.[accountId]) return lookup.accounts[accountId] ?? null;
  const categoryId = nonEmptyString(record.categoryId);
  if (categoryId && lookup?.categories?.[categoryId]) return lookup.categories[categoryId] ?? null;
  return null;
}

function sanitizeErrorMessage(lastError?: string | null): string {
  if (!lastError) return 'This change could not sync.';
  const code = syncErrorCode(lastError);
  if (code) return describeSyncError(code);
  const trimmed = lastError.trim();
  if (!trimmed) return 'This change could not sync.';
  // Hide raw Convex / JSON / stack error payloads from users.
  if (
    /\[CONVEX\b|Uncaught Error:|^\s*[[{]|\b[A-Z][A-Z0-9_]{3,}\b/.test(trimmed) ||
    trimmed.length > 160
  ) {
    return 'This change could not sync.';
  }
  return trimmed;
}

/** Maps an internal outbox operation name (e.g. `group.updateExpense`) to a plain-language label. */
export function formatOperationLabel(
  operation: string,
  payload?: Readonly<Record<string, unknown>> | null,
): string {
  const txType = nonEmptyString(payload?.type)?.toLowerCase();
  if (operation === 'transaction.create' && txType && TRANSACTION_TYPE_LABELS[txType]) {
    return `New ${TRANSACTION_TYPE_LABELS[txType]!.toLowerCase()}`;
  }
  if (operation === 'transaction.update' && txType && TRANSACTION_TYPE_LABELS[txType]) {
    return `${TRANSACTION_TYPE_LABELS[txType]} edit`;
  }
  return OPERATION_LABELS[operation] ?? 'Saved change';
}

/** Maps an internal entity type (e.g. `transaction`, `recurringRule`) to a plain-language noun. */
export function formatEntityLabel(
  entityType: string,
  record?: Readonly<Record<string, unknown>> | null,
): string {
  if (entityType === 'transaction') {
    const txType = nonEmptyString(record?.type)?.toLowerCase();
    if (txType && TRANSACTION_TYPE_LABELS[txType]) {
      return TRANSACTION_TYPE_LABELS[txType]!;
    }
  }
  return ENTITY_LABELS[entityType] ?? 'Item';
}

/** Formats a failed outbox entry into plain-language copy without internal operations or IDs. */
export function formatFailedChange(
  entry: {
    operation: string;
    entityType?: string;
    payload?: Readonly<Record<string, unknown>> | null;
    retryCount: number;
    lastError?: string | null;
    createdAt?: number;
    clientUpdatedAt?: number;
  },
  lookup?: SyncDisplayLookup,
  now = Date.now(),
): FailedChangeDisplay {
  const baseLabel = formatOperationLabel(entry.operation, entry.payload);
  const subject = extractSubject(entry.payload, lookup);
  const title = subject ? `${baseLabel} · ${subject}` : baseLabel;
  const error = sanitizeErrorMessage(entry.lastError);
  const attempts = Math.max(
    1,
    Number.isFinite(entry.retryCount) ? Math.floor(entry.retryCount) : 1,
  );
  const triesText = `Tried ${attempts} time${attempts === 1 ? '' : 's'}`;
  const age = formatRelativeAge(entry.clientUpdatedAt ?? entry.createdAt, now);
  const meta = age ? `${triesText} · Last attempt ${age}` : triesText;
  return { title, error, meta };
}

type FieldExtractor = {
  field: string;
  label: string;
  read: (
    record: Readonly<Record<string, unknown>>,
    other: Readonly<Record<string, unknown>>,
    lookup?: SyncDisplayLookup,
  ) => string | null;
};

const CONFLICT_FIELDS: readonly FieldExtractor[] = [
  {
    field: 'title',
    label: 'Title',
    read: (record) => nonEmptyString(record.title),
  },
  {
    field: 'name',
    label: 'Name',
    read: (record) => nonEmptyString(record.name) ?? nonEmptyString(record.displayName),
  },
  {
    field: 'amountMinor',
    label: 'Amount',
    read: (record, other, lookup) => {
      const currency = nonEmptyString(record.currency) ?? nonEmptyString(other.currency);
      return formatAmountValue(record.amountMinor, currency, lookup?.locale);
    },
  },
  {
    field: 'balanceMinor',
    label: 'Balance',
    read: (record, other, lookup) => {
      const currency = nonEmptyString(record.currency) ?? nonEmptyString(other.currency);
      return formatAmountValue(record.balanceMinor, currency, lookup?.locale);
    },
  },
  {
    field: 'openingBalanceMinor',
    label: 'Opening balance',
    read: (record, other, lookup) => {
      const currency = nonEmptyString(record.currency) ?? nonEmptyString(other.currency);
      return formatAmountValue(record.openingBalanceMinor, currency, lookup?.locale);
    },
  },
  {
    field: 'targetAmountMinor',
    label: 'Target',
    read: (record, other, lookup) => {
      const currency = nonEmptyString(record.currency) ?? nonEmptyString(other.currency);
      return formatAmountValue(record.targetAmountMinor, currency, lookup?.locale);
    },
  },
  {
    field: 'limitMinor',
    label: 'Limit',
    read: (record, other, lookup) => {
      const currency = nonEmptyString(record.currency) ?? nonEmptyString(other.currency);
      return formatAmountValue(record.limitMinor, currency, lookup?.locale);
    },
  },
  {
    field: 'currency',
    label: 'Currency',
    read: (record) => nonEmptyString(record.currency)?.toUpperCase() ?? null,
  },
  {
    field: 'occurredAt',
    label: 'Date',
    read: (record, _other, lookup) =>
      formatDateValue(record.occurredAt ?? record.targetDate ?? record.nextRunAt, lookup?.locale),
  },
  {
    field: 'accountId',
    label: 'Account',
    read: (record, _other, lookup) => {
      const direct = nonEmptyString(record.accountName);
      if (direct) return direct;
      const id = nonEmptyString(record.accountId);
      if (!id) return null;
      return lookup?.accounts?.[id] ?? null;
    },
  },
  {
    field: 'categoryId',
    label: 'Category',
    read: (record, _other, lookup) => {
      const direct = nonEmptyString(record.categoryName);
      if (direct) return direct;
      const id = nonEmptyString(record.categoryId);
      if (!id) return null;
      return lookup?.categories?.[id] ?? null;
    },
  },
  {
    field: 'groupId',
    label: 'Group',
    read: (record, _other, lookup) => {
      const direct = nonEmptyString(record.groupName);
      if (direct) return direct;
      const id = nonEmptyString(record.groupId);
      if (!id) return null;
      return lookup?.groups?.[id] ?? null;
    },
  },
  {
    field: 'note',
    label: 'Note',
    read: (record) =>
      nonEmptyString(record.note) ??
      nonEmptyString(record.memo) ??
      nonEmptyString(record.description),
  },
  {
    field: 'type',
    label: 'Type',
    read: (record) => {
      const value = nonEmptyString(record.type)?.toLowerCase();
      return value ? (TRANSACTION_TYPE_LABELS[value] ?? null) : null;
    },
  },
  {
    field: 'status',
    label: 'Status',
    read: (record) => {
      const value = nonEmptyString(record.status)?.toLowerCase();
      return value ? (STATUS_LABELS[value] ?? null) : null;
    },
  },
  {
    field: 'isIncludedInTotal',
    label: 'Included in total',
    read: (record) =>
      typeof record.isIncludedInTotal === 'boolean'
        ? record.isIncludedInTotal
          ? 'Yes'
          : 'No'
        : null,
  },
  {
    field: 'includeInAnalytics',
    label: 'Included in analytics',
    read: (record) =>
      typeof record.includeInAnalytics === 'boolean'
        ? record.includeInAnalytics
          ? 'Yes'
          : 'No'
        : null,
  },
  {
    field: 'archived',
    label: 'Archived',
    read: (record) =>
      typeof record.archived === 'boolean' ? (record.archived ? 'Yes' : 'No') : null,
  },
  {
    field: 'enabled',
    label: 'Enabled',
    read: (record) =>
      typeof record.enabled === 'boolean' ? (record.enabled ? 'Yes' : 'No') : null,
  },
];

/**
 * Formats a sync conflict into plain-language metadata and changed-field diffs.
 * Never returns raw JSON strings, raw `amountMinor` integers, or internal database IDs.
 */
export function formatConflictSummary(
  conflict: {
    entityType: string;
    localRecord: Readonly<Record<string, unknown>>;
    cloudRecord: Readonly<Record<string, unknown>>;
    localUpdatedAt?: number;
    cloudUpdatedAt?: number;
  },
  lookup?: SyncDisplayLookup,
): ConflictDisplay {
  const entityLabel = formatEntityLabel(
    conflict.entityType,
    conflict.localRecord ?? conflict.cloudRecord,
  );
  const subject =
    extractSubject(conflict.localRecord, lookup) ?? extractSubject(conflict.cloudRecord, lookup);
  const title = subject ? `${entityLabel} · ${subject}` : entityLabel;

  const diffs: ConflictFieldDiff[] = [];
  for (const extractor of CONFLICT_FIELDS) {
    const localValue = extractor.read(conflict.localRecord, conflict.cloudRecord, lookup);
    const cloudValue = extractor.read(conflict.cloudRecord, conflict.localRecord, lookup);
    if (localValue === null && cloudValue === null) continue;
    if (localValue === cloudValue) continue;
    diffs.push({
      field: extractor.field,
      label: extractor.label,
      localValue: localValue ?? 'None',
      cloudValue: cloudValue ?? 'None',
    });
  }

  if (diffs.length === 0) {
    diffs.push({
      field: 'details',
      label: 'Details',
      localValue: 'Updated on this device',
      cloudValue: 'Updated in cloud',
    });
  }

  return {
    title,
    subtitle: 'Changed on another device before your offline edit synced.',
    localUpdatedLabel: `updated ${formatTimeStamp(conflict.localUpdatedAt, lookup?.locale)}`,
    cloudUpdatedLabel: `updated ${formatTimeStamp(conflict.cloudUpdatedAt, lookup?.locale)}`,
    diffs,
  };
}
