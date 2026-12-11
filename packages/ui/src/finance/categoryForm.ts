import { goalTargetInput } from './goalEditor';
import { parseMinor } from './money';

export type CategoryWriteEntity = 'category' | 'profile';
export type CategoryWriteOptions = {
  recordId?: string;
  clientMutationId?: string;
  dependencies?: readonly string[];
  baseUpdatedAt?: number;
  deviceId?: string;
};
export type CommitCategoryWrite = (
  userId: string,
  entityType: CategoryWriteEntity,
  operation: string,
  record: Record<string, unknown> & { id?: string; _id?: string },
  payload: Record<string, unknown>,
  options?: CategoryWriteOptions,
) => Promise<string>;

export type CategoryRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  ownerId?: string;
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  color?: string;
  notes?: string;
  limitAlertPercent?: number;
  monthlyLimitMinor?: bigint | number | string;
  limitCurrency?: string;
  isSystem?: boolean;
  archivedAt?: number;
  updatedAt?: number;
};

export type CategoryProfileRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  ownerId?: string;
  defaultCurrency?: unknown;
  defaultExpenseCategoryId?: string;
  defaultIncomeCategoryId?: string;
};

export type CategoryTransactionRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  ownerId?: string;
  categoryId?: unknown;
  status?: unknown;
  deletedAt?: unknown;
  type?: unknown;
  currency?: unknown;
  occurredAt?: unknown;
  amountMinor?: unknown;
};

export type CategoryWriteStep = {
  entityType: CategoryWriteEntity;
  operation: string;
  record: Record<string, unknown> & { id?: string; _id?: string };
  payload: Record<string, unknown>;
  options?: CategoryWriteOptions;
};

export const CATEGORY_ICON_ERROR = 'Choose a valid category emoji.';

export function validateCategoryIcon(icon: string | undefined): void {
  if (icon !== undefined && (icon.length === 0 || icon.length > 32)) {
    throw new Error(CATEGORY_ICON_ERROR);
  }
}

export function categoryAliases(category: CategoryRecord | undefined): string[] {
  return [category?.id, category?._id, category?.cloudId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
}

export function belongsToCategoryOwner(
  record: { ownerId?: unknown },
  userId?: string | null,
): boolean {
  return Boolean(userId) && (typeof record.ownerId !== 'string' || record.ownerId === userId);
}

export function findCategoryByRouteId(
  categories: readonly CategoryRecord[],
  routeId: string | undefined,
  userId: string | null | undefined,
): CategoryRecord | undefined {
  if (!userId || !routeId) return undefined;
  return categories.find(
    (record) => belongsToCategoryOwner(record, userId) && categoryAliases(record).includes(routeId),
  );
}

export function findUserProfile(
  profiles: readonly CategoryProfileRecord[],
  userId: string | null | undefined,
): CategoryProfileRecord | undefined {
  return userId ? profiles.find((record) => belongsToCategoryOwner(record, userId)) : undefined;
}

export function formatCategoryLimitInput(
  monthlyLimitMinor: bigint | number | string | undefined,
  currency: string,
): string {
  return monthlyLimitMinor === undefined
    ? ''
    : goalTargetInput(BigInt(monthlyLimitMinor), currency);
}

export function parseCategoryLimitAndAlert(
  limitValue: string,
  alertValue: string,
  currency: string,
) {
  const amountMinor = limitValue.trim() ? parseMinor(limitValue, currency) : null;
  if (amountMinor !== null && amountMinor <= 0n) throw new Error('Enter a positive monthly limit.');
  const alertText = alertValue.trim();
  const alertPercent = alertText ? Number(alertText) : null;
  if (
    alertPercent !== null &&
    (!Number.isFinite(alertPercent) || alertPercent < 1 || alertPercent > 100)
  ) {
    throw new Error('Enter an alert level from 1 to 100%.');
  }
  return { amountMinor, alertPercent };
}

/** Current UTC month spending for a category net of posted refunds (matches convex/categories/limits.ts). */
export function computeCategoryMonthlySpentMinor(
  transactions: readonly CategoryTransactionRecord[],
  options: { category?: CategoryRecord; currency: string; userId?: string | null; now?: Date },
): bigint {
  const aliases = categoryAliases(options.category);
  if (aliases.length === 0) return 0n;
  const now = options.now ?? new Date();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return transactions
    .filter(
      (row) =>
        (row.ownerId === undefined || row.ownerId === options.userId) &&
        typeof row.categoryId === 'string' &&
        aliases.includes(row.categoryId) &&
        row.status === 'posted' &&
        row.deletedAt === undefined &&
        (row.type === 'expense' || row.type === 'refund') &&
        row.currency === options.currency &&
        Number(row.occurredAt) >= monthStart &&
        Number(row.occurredAt) < monthEnd,
    )
    .reduce((sum, row) => {
      const amount = BigInt(String(row.amountMinor ?? 0));
      return sum + (row.type === 'refund' ? -amount : amount);
    }, 0n);
}

export function buildCategoryCreateWrite(input: {
  userId: string;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  color?: string;
  notes: string;
  limitValue: string;
  alertValue: string;
  currency: string;
  now?: number;
}) {
  const trimmedName = input.name.trim();
  validateCategoryIcon(input.icon);
  const { amountMinor, alertPercent } = parseCategoryLimitAndAlert(
    input.limitValue,
    input.alertValue,
    input.currency,
  );
  const monthlyLimitMinor = amountMinor ?? undefined;
  const now = input.now ?? Date.now();
  const trimmedNotes = input.notes.trim();
  const limitFields =
    monthlyLimitMinor !== undefined
      ? {
          monthlyLimitMinor,
          limitCurrency: input.currency,
          ...(alertPercent !== null ? { limitAlertPercent: alertPercent } : {}),
        }
      : {};
  const base = {
    name: trimmedName,
    ...(input.icon ? { icon: input.icon } : {}),
    kind: input.kind,
    ...(input.color ? { color: input.color } : {}),
    ...limitFields,
  };
  return {
    record: {
      ownerId: input.userId,
      ...base,
      notes: trimmedNotes || undefined,
      isSystem: false,
      sortOrder: now,
      createdAt: now,
      updatedAt: now,
    },
    payload: { ...base, ...(trimmedNotes ? { notes: trimmedNotes } : {}) },
  };
}

export function buildCategoryEditWrites(input: {
  category: CategoryRecord;
  profile?: CategoryProfileRecord;
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  color?: string;
  notes: string;
  limitValue: string;
  alertValue: string;
  currency: string;
  defaultDraft?: boolean;
}): CategoryWriteStep[] {
  const trimmedName = input.name.trim();
  validateCategoryIcon(input.icon);
  const { amountMinor, alertPercent } = parseCategoryLimitAndAlert(
    input.limitValue,
    input.alertValue,
    input.currency,
  );
  const categoryId = String(
    input.category._id ?? input.category.cloudId ?? input.category.id ?? '',
  );
  const recordId = String(input.category.id ?? input.category._id ?? input.category.cloudId ?? '');
  const dependencies =
    !input.category._id && !input.category.cloudId && recordId ? [`category:${recordId}`] : [];
  const options: CategoryWriteOptions = {
    recordId,
    dependencies,
    baseUpdatedAt: input.category.updatedAt,
  };
  const steps: CategoryWriteStep[] = [];
  let updated: CategoryRecord = { ...input.category };

  if (trimmedName !== input.category.name) {
    updated = { ...updated, name: trimmedName };
    steps.push({
      entityType: 'category',
      operation: 'category.rename',
      record: updated,
      payload: { categoryId, name: trimmedName },
      options,
    });
  }
  if ((input.icon ?? '') !== (input.category.icon ?? '')) {
    updated = { ...updated, icon: input.icon };
    steps.push({
      entityType: 'category',
      operation: 'category.setIcon',
      record: updated,
      payload: { categoryId, icon: input.icon ?? null },
      options,
    });
  }
  const trimmedNotes = input.notes.trim();
  updated = { ...updated, kind: input.kind, color: input.color, notes: trimmedNotes || undefined };
  steps.push({
    entityType: 'category',
    operation: 'category.setPreferences',
    record: updated,
    payload: {
      categoryId,
      kind: input.kind,
      color: input.color ?? null,
      notes: trimmedNotes || null,
    },
    options,
  });
  const previousLimit =
    input.category.monthlyLimitMinor === undefined
      ? null
      : BigInt(input.category.monthlyLimitMinor);
  if (
    amountMinor !== previousLimit ||
    (amountMinor !== null && alertPercent !== (input.category.limitAlertPercent ?? null))
  ) {
    updated = {
      ...updated,
      monthlyLimitMinor: amountMinor ?? undefined,
      limitCurrency: amountMinor === null ? undefined : input.currency,
      limitAlertPercent: amountMinor === null ? undefined : (alertPercent ?? undefined),
    };
    steps.push({
      entityType: 'category',
      operation: 'category.setLimit',
      record: updated,
      payload: {
        categoryId,
        amountMinor,
        ...(amountMinor === null ? {} : { currency: input.currency, alertPercent }),
      },
      options,
    });
  }
  if (input.profile && input.defaultDraft !== undefined) {
    const defaultField =
      input.kind === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId';
    const nextId = input.defaultDraft ? categoryId : null;
    steps.push({
      entityType: 'profile',
      operation: 'user.defaultCategory',
      record: { ...input.profile, [defaultField]: nextId ?? undefined },
      payload: { transactionType: input.kind, categoryId: nextId },
      options: {
        recordId: String(input.profile.id ?? input.profile._id ?? input.profile.cloudId ?? ''),
        dependencies: nextId ? dependencies : [],
      },
    });
  }
  return steps;
}
