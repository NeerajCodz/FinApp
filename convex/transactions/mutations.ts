import { mutation, type MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { v } from 'convex/values';
import { DomainError } from '../shared/errors';
import { requireUser } from '../shared/auth';
import { requireOwner } from '../shared/permissions';
import { assertCurrency, assertPositiveAmount } from '../shared/validators';
import { assertAccountCanReceiveTransaction, type AccountDraft } from '../accounts/mutations';
import {
  accumulateTransactionBalanceDelta,
  applyAccountBalanceDeltas,
  applyTransactionBalanceDelta,
  type BalanceAffectingTransaction,
} from '../accounts/balance';
import { assertMutationAvailable, transactionSignedAmount } from './domain';
import { getMutationReceipt, recordSyncChange, storeMutationReceipt } from '../sync/common';
import { createNotification } from '../notifications/mutations';
import { notifyCategoryLimit } from '../categories/alerts';
import { assertClientId, assertClientIdAvailable } from '../shared/clientId';
import { lineItemValidator } from '../schema';
import { keptLineItems, normalizeLineItems, type LineItem } from '../splits/domain';

type LineItemInput = LineItem & { participantIds?: Id<'users'>[] };

/**
 * Line items for a personal transaction: validated against the total, without the
 * group-only `participantIds`. Returns `undefined` for "no items".
 */
export function personalLineItems(
  items: readonly LineItemInput[] | undefined,
  amountMinor: bigint,
): LineItemInput[] | undefined {
  if (!items?.length) return undefined;
  const normalized = normalizeLineItems(
    items.map(({ participantIds: _participantIds, ...item }) => item),
    amountMinor,
  );
  return normalized.length ? normalized : undefined;
}

export type TransactionDraft = {
  ownerId: string;
  accountId: string;
  type: 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
  amountMinor: bigint;
  currency: string;
  title: string;
  merchant?: string;
  note?: string;
  categoryId?: string;
  transferAccountId?: string;
  occurredAt: number;
  hasTime?: boolean;
  clientMutationId: string;
};
export type TransactionDependencies = {
  account: AccountDraft & { archivedAt?: number };
  transferAccount?: AccountDraft & { archivedAt?: number };
  processedMutation: { clientMutationId: string } | null;
  category?: { ownerId: string; archivedAt?: number };
};

export function createTransaction(
  actorId: string,
  draft: TransactionDraft,
  dependencies: TransactionDependencies,
) {
  requireOwner(actorId, draft.ownerId);
  assertMutationAvailable(dependencies.processedMutation, draft.clientMutationId);
  assertCurrency(draft.currency);
  assertPositiveAmount(draft.amountMinor);
  if (dependencies.account.ownerId !== draft.ownerId)
    throw new DomainError('INSUFFICIENT_PERMISSION');
  assertAccountCanReceiveTransaction(dependencies.account);
  if (dependencies.account.currency !== draft.currency) throw new DomainError('INVALID_CURRENCY');
  if (draft.categoryId !== undefined) {
    const category = dependencies.category;
    if (
      !category ||
      category.ownerId !== draft.ownerId ||
      category.archivedAt !== undefined ||
      (draft.type !== 'expense' && draft.type !== 'income' && draft.type !== 'refund')
    )
      throw new Error('INVALID_CATEGORY');
  }
  if (draft.type === 'transfer') {
    if (
      !dependencies.transferAccount ||
      dependencies.transferAccount.currency !== draft.currency ||
      dependencies.transferAccount.ownerId !== draft.ownerId ||
      dependencies.transferAccount.name === dependencies.account.name
    )
      throw new DomainError('INVALID_CURRENCY');
  } else if (draft.transferAccountId) {
    throw new DomainError('INVALID_SPLIT');
  }
  return {
    ...draft,
    status: 'posted' as const,
    signedAmountMinor: transactionSignedAmount(draft.type, draft.amountMinor),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
export const create = mutation({
  args: {
    accountId: v.id('accounts'),
    type: v.union(
      v.literal('expense'),
      v.literal('income'),
      v.literal('transfer'),
      v.literal('refund'),
      v.literal('adjustment'),
    ),
    amountMinor: v.int64(),
    currency: v.string(),
    categoryId: v.optional(v.id('categories')),
    title: v.string(),
    merchant: v.optional(v.string()),
    note: v.optional(v.string()),
    transferAccountId: v.optional(v.id('accounts')),
    occurredAt: v.number(),
    hasTime: v.optional(v.boolean()),
    items: v.optional(v.array(lineItemValidator)),
    clientMutationId: v.string(),
    clientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertClientId(args.clientId);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    const previousReceipt = await getMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.create',
    );
    if (previousReceipt) {
      const previousId = ctx.db.normalizeId('transactions', previousReceipt.resultEntityId ?? '');
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    await assertClientIdAvailable(args.clientId, () =>
      ctx.db
        .query('transactions')
        .withIndex('by_clientId', (query) => query.eq('clientId', args.clientId!))
        .unique(),
    );
    const account = await ctx.db.get(args.accountId);
    const transferAccount = args.transferAccountId
      ? ((await ctx.db.get(args.transferAccountId)) ?? undefined)
      : undefined;
    if (!user || !account) throw new DomainError('AUTH_REQUIRED');
    const category = args.categoryId
      ? ((await ctx.db.get(args.categoryId)) ?? undefined)
      : undefined;
    const processedMutation = null;
    const { items: rawItems, ...draftArgs } = args;
    const items = personalLineItems(rawItems, args.amountMinor);
    const result = createTransaction(
      user._id,
      {
        ...draftArgs,
        ownerId: user._id,
        accountId: args.accountId,
        transferAccountId: args.transferAccountId,
        merchant: args.merchant,
        note: args.note?.trim() || undefined,
      },
      { account, transferAccount, processedMutation, category },
    );
    const {
      clientMutationId: _clientMutationId,
      signedAmountMinor: _signedAmountMinor,
      ...resultRecord
    } = result;
    const record = {
      ...resultRecord,
      ownerId: user._id,
      clientId: args.clientId,
      accountId: args.accountId,
      transferAccountId: args.transferAccountId,
      ...(args.hasTime !== undefined ? { hasTime: args.hasTime } : {}),
      ...(items ? { items } : {}),
    };
    const transactionId = await ctx.db.insert('transactions', record);
    await applyTransactionBalanceDelta(ctx, null, record);
    const updatedAt = record.updatedAt;
    const revision = await recordSyncChange(
      ctx,
      user._id,
      'transactions',
      transactionId,
      updatedAt,
      { ...record, _id: transactionId },
      undefined,
      args.clientMutationId,
    );
    await storeMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.create',
      transactionId,
      transactionId,
      revision,
      updatedAt,
    );
    if (args.type === 'expense')
      await notifyCategoryLimit(ctx, user._id, {
        categoryId: args.categoryId,
        currency: args.currency,
        occurredAt: args.occurredAt,
        amountMinor: args.amountMinor,
      });
    await createNotification(
      ctx,
      user._id,
      `transaction:${transactionId}`,
      'transaction',
      'transaction',
      String(transactionId),
      'Transaction recorded',
      record.title,
    );
    return transactionId;
  },
});
export const update = mutation({
  args: {
    transactionId: v.id('transactions'),
    accountId: v.id('accounts'),
    type: v.union(
      v.literal('expense'),
      v.literal('income'),
      v.literal('transfer'),
      v.literal('refund'),
    ),
    amountMinor: v.int64(),
    currency: v.string(),
    categoryId: v.optional(v.id('categories')),
    title: v.string(),
    merchant: v.optional(v.string()),
    note: v.optional(v.string()),
    transferAccountId: v.optional(v.id('accounts')),
    occurredAt: v.number(),
    hasTime: v.optional(v.boolean()),
    /**
     * Line items. Omitted: existing items are kept while they still add up to the new
     * amount (and dropped otherwise, e.g. an older client editing the total); `[]` clears.
     */
    items: v.optional(v.array(lineItemValidator)),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    const previousReceipt = await getMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.update',
    );
    if (previousReceipt) {
      const previousId = ctx.db.normalizeId('transactions', previousReceipt.resultEntityId ?? '');
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const transaction = await ctx.db.get(args.transactionId);
    if (
      !transaction ||
      transaction.ownerId !== user._id ||
      transaction.deletedAt !== undefined ||
      transaction.groupId !== undefined
    )
      throw new DomainError('INSUFFICIENT_PERMISSION');
    const [account, transferAccount, category] = await Promise.all([
      ctx.db.get(args.accountId),
      args.transferAccountId ? ctx.db.get(args.transferAccountId) : Promise.resolve(null),
      args.categoryId ? ctx.db.get(args.categoryId) : Promise.resolve(null),
    ]);
    if (!account || account.ownerId !== user._id) throw new DomainError('INSUFFICIENT_PERMISSION');
    assertCurrency(args.currency);
    assertPositiveAmount(args.amountMinor);
    assertAccountCanReceiveTransaction(account);
    if (account.currency !== args.currency) throw new DomainError('INVALID_CURRENCY');
    if (args.categoryId !== undefined) {
      if (
        !category ||
        category.ownerId !== user._id ||
        category.archivedAt !== undefined ||
        (args.type !== 'expense' && args.type !== 'income' && args.type !== 'refund')
      )
        throw new Error('INVALID_CATEGORY');
    }
    if (args.type === 'transfer') {
      if (
        !transferAccount ||
        transferAccount.ownerId !== user._id ||
        transferAccount.archivedAt !== undefined ||
        transferAccount.currency !== args.currency ||
        String(transferAccount._id) === String(account._id)
      )
        throw new DomainError('INVALID_CURRENCY');
    } else if (args.transferAccountId !== undefined) {
      throw new DomainError('INVALID_SPLIT');
    }
    if (args.type !== 'transfer' && !args.categoryId) throw new Error('INVALID_CATEGORY');
    if (!args.title.trim() || !Number.isSafeInteger(args.occurredAt) || args.occurredAt <= 0)
      throw new Error('INVALID_TRANSACTION');
    const items =
      args.items !== undefined
        ? personalLineItems(args.items, args.amountMinor)
        : keptLineItems(transaction.items, args.amountMinor);
    const updatedAt = Date.now();
    const patch = {
      items,
      accountId: args.accountId,
      type: args.type,
      amountMinor: args.amountMinor,
      currency: args.currency,
      categoryId: args.categoryId,
      title: args.title.trim(),
      merchant: args.merchant?.trim() || undefined,
      note: args.note?.trim() || undefined,
      transferAccountId: args.transferAccountId,
      occurredAt: args.occurredAt,
      hasTime: args.hasTime,
      updatedAt,
    };
    await ctx.db.patch(args.transactionId, patch);
    const updated = await ctx.db.get(args.transactionId);
    if (!updated) throw new DomainError('INSUFFICIENT_PERMISSION');
    await applyTransactionBalanceDelta(ctx, transaction, updated);
    const revision = await recordSyncChange(
      ctx,
      user._id,
      'transactions',
      args.transactionId,
      updatedAt,
      { ...updated, _id: args.transactionId },
      undefined,
      args.clientMutationId,
    );
    await storeMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.update',
      args.transactionId,
      args.transactionId,
      revision,
      updatedAt,
    );
    return args.transactionId;
  },
});
export const softDelete = mutation({
  args: {
    transactionId: v.id('transactions'),
    clientMutationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    const previousReceipt = await getMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.delete',
    );
    if (previousReceipt) {
      const previousId = ctx.db.normalizeId('transactions', previousReceipt.resultEntityId ?? '');
      if (!previousId) throw new Error('INVALID_MUTATION_RECEIPT');
      return previousId;
    }
    const transaction = await ctx.db.get(args.transactionId);
    if (
      !transaction ||
      transaction.ownerId !== user._id ||
      transaction.deletedAt !== undefined ||
      transaction.groupId !== undefined
    )
      throw new DomainError('INSUFFICIENT_PERMISSION');
    const deletedAt = Date.now();
    await ctx.db.patch(args.transactionId, { deletedAt, updatedAt: deletedAt });
    const updated = await ctx.db.get(args.transactionId);
    if (!updated) throw new DomainError('INSUFFICIENT_PERMISSION');
    await applyTransactionBalanceDelta(ctx, transaction, updated);
    const revision = await recordSyncChange(
      ctx,
      user._id,
      'transactions',
      args.transactionId,
      deletedAt,
      { ...updated, _id: args.transactionId },
      undefined,
      args.clientMutationId,
    );
    await storeMutationReceipt(
      ctx,
      user._id,
      args.clientMutationId,
      'transaction.delete',
      args.transactionId,
      args.transactionId,
      revision,
      deletedAt,
    );
    return args.transactionId;
  },
});

const MAX_BULK_TRANSACTIONS = 25;
const batchMutationIdValidator = v.string();

function bulkMutationKey(operation: 'add' | 'edit' | 'trash', batchId: string, index: number) {
  return `bulk-${operation}:${batchId}:${index}`;
}

function assertBatchMutationId(value: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
    throw new Error('INVALID_BATCH_MUTATION_ID');
}

type BulkStatus = 'created' | 'updated' | 'trashed' | 'rejected' | 'not_applied';
type BulkResult = {
  ok: boolean;
  operation: 'add' | 'edit' | 'trash';
  itemCount: number;
  succeeded: number;
  failed: number;
  blocked: number;
  results: Array<{
    index: number;
    status: BulkStatus;
    transactionId?: string;
    title?: string;
    amountMinor?: bigint;
    currency?: string;
    changedFields?: string[];
    code?: string;
    replayed?: boolean;
  }>;
};

type BulkRowContext = {
  transactionId?: string;
  title?: string;
  amountMinor?: bigint;
  currency?: string;
};
type BulkRowError = BulkRowContext & { code: string };

function canonicalizeBatchValue(value: unknown): unknown {
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  if (Array.isArray(value)) return value.map(canonicalizeBatchValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => [key, canonicalizeBatchValue((value as Record<string, unknown>)[key])]),
  );
}

function sameBatchValue(left: unknown, right: unknown): boolean {
  return (
    JSON.stringify(canonicalizeBatchValue(left)) === JSON.stringify(canonicalizeBatchValue(right))
  );
}

async function batchFingerprint(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(canonicalizeBatchValue(value))),
  );
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function bulkManifestKey(operation: 'add' | 'edit' | 'trash', batchId: string) {
  return `bulk-${operation}:${batchId}:manifest`;
}

async function readBulkReplay(
  ctx: MutationCtx,
  userId: Id<'users'>,
  key: string,
  operation: string,
  fingerprint: string,
  itemCount: number,
): Promise<{ kind: 'missing' } | { kind: 'conflict' } | { kind: 'replay'; result: BulkResult }> {
  const receipt = await getMutationReceipt(ctx, userId, key, operation);
  if (!receipt) return { kind: 'missing' };
  const payload = receipt.resultPayload as
    { fingerprint?: unknown; itemCount?: unknown; result?: BulkResult } | undefined;
  if (
    receipt.operation !== operation ||
    payload?.fingerprint !== fingerprint ||
    payload.itemCount !== itemCount ||
    !payload.result ||
    payload.result.results.length !== itemCount
  )
    return { kind: 'conflict' };
  return {
    kind: 'replay',
    result: {
      ...payload.result,
      results: payload.result.results.map((row) => ({ ...row, replayed: true })),
    },
  };
}

async function bulkRowsHaveReceipts(
  ctx: MutationCtx,
  userId: Id<'users'>,
  keys: string[],
  operation: string,
): Promise<boolean> {
  const receipts = await Promise.all(
    keys.map((key) => getMutationReceipt(ctx, userId, key, operation)),
  );
  return receipts.some(Boolean);
}

async function storeBulkManifest(
  ctx: MutationCtx,
  userId: Id<'users'>,
  key: string,
  operation: string,
  fingerprint: string,
  result: BulkResult,
) {
  await storeMutationReceipt(
    ctx,
    userId,
    key,
    operation,
    { fingerprint, itemCount: result.itemCount, result },
    undefined,
    undefined,
    Date.now(),
  );
}

function bulkFailure(
  operation: BulkResult['operation'],
  itemCount: number,
  errors: Map<number, BulkRowError>,
  context?: BulkRowContext[],
): BulkResult {
  return {
    ok: false,
    operation,
    itemCount,
    succeeded: 0,
    failed: errors.size,
    blocked: Math.max(0, itemCount - errors.size),
    results: Array.from({ length: itemCount }, (_, index) => {
      const error = errors.get(index);
      const row = context?.[index];
      return {
        index,
        status: error ? 'rejected' : 'not_applied',
        ...(row?.transactionId ? { transactionId: row.transactionId } : {}),
        ...(row?.title ? { title: row.title } : {}),
        ...(row?.amountMinor !== undefined ? { amountMinor: row.amountMinor } : {}),
        ...(row?.currency ? { currency: row.currency } : {}),
        ...(error?.transactionId ? { transactionId: error.transactionId } : {}),
        ...(error?.title ? { title: error.title } : {}),
        ...(error?.amountMinor !== undefined ? { amountMinor: error.amountMinor } : {}),
        ...(error?.currency ? { currency: error.currency } : {}),
        ...(error ? { code: error.code } : {}),
      };
    }),
  };
}

function errorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return /^[A-Z][A-Z0-9_]{1,79}$/.test(message) ? message : 'INVALID_TRANSACTION';
}

function checkBulkSize(size: number) {
  if (size < 1 || size > MAX_BULK_TRANSACTIONS) throw new Error('INVALID_BULK_SIZE');
}

/**
 * Add a bounded set of personal transactions atomically. Each row gets a deterministic receipt
 * key derived from the batch UUID, so retrying the same batch returns the original transaction ids.
 */
export const bulkAdd = mutation({
  args: {
    batchMutationId: batchMutationIdValidator,
    transactions: v.array(
      v.object({
        accountId: v.id('accounts'),
        type: v.union(
          v.literal('expense'),
          v.literal('income'),
          v.literal('transfer'),
          v.literal('refund'),
          v.literal('adjustment'),
        ),
        amountMinor: v.int64(),
        currency: v.string(),
        categoryId: v.optional(v.id('categories')),
        title: v.string(),
        merchant: v.optional(v.string()),
        note: v.optional(v.string()),
        transferAccountId: v.optional(v.id('accounts')),
        occurredAt: v.number(),
        hasTime: v.optional(v.boolean()),
        items: v.optional(v.array(lineItemValidator)),
      }),
    ),
  },
  handler: async (ctx, args): Promise<BulkResult> => {
    const user = await requireUser(ctx);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    checkBulkSize(args.transactions.length);
    assertBatchMutationId(args.batchMutationId);

    const keys = args.transactions.map((_, index) =>
      bulkMutationKey('add', args.batchMutationId, index),
    );
    const rowContext = args.transactions.map((row) => ({
      title: row.title,
      amountMinor: row.amountMinor,
      currency: row.currency,
    }));
    const manifestKey = bulkManifestKey('add', args.batchMutationId);
    const manifestOperation = 'transaction.bulk.add';
    const fingerprint = await batchFingerprint(args.transactions);
    const replay = await readBulkReplay(
      ctx,
      user._id,
      manifestKey,
      manifestOperation,
      fingerprint,
      args.transactions.length,
    );
    if (replay.kind === 'replay') return replay.result;
    if (replay.kind === 'conflict')
      return bulkFailure(
        'add',
        args.transactions.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );
    if (await bulkRowsHaveReceipts(ctx, user._id, keys, 'transaction.create'))
      return bulkFailure(
        'add',
        args.transactions.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );

    const errors = new Map<number, BulkRowError>();
    const prepared: Array<{
      key: string;
      title: string;
      record: Record<string, unknown>;
      amountMinor: bigint;
      currency: string;
      occurredAt: number;
      categoryId?: Id<'categories'>;
      type: string;
    } | null> = [];
    for (let index = 0; index < args.transactions.length; index++) {
      const row = args.transactions[index]!;
      try {
        const [account, transferAccount, category] = await Promise.all([
          ctx.db.get(row.accountId),
          row.transferAccountId ? ctx.db.get(row.transferAccountId) : Promise.resolve(null),
          row.categoryId ? ctx.db.get(row.categoryId) : Promise.resolve(null),
        ]);
        if (!account) throw new DomainError('INSUFFICIENT_PERMISSION');
        if (!row.title.trim() || !Number.isSafeInteger(row.occurredAt) || row.occurredAt <= 0)
          throw new Error('INVALID_TRANSACTION');
        if (row.type === 'transfer' && transferAccount?.archivedAt !== undefined)
          throw new Error('ACCOUNT_ARCHIVED');
        const items = personalLineItems(row.items, row.amountMinor);
        const result = createTransaction(
          user._id,
          {
            ownerId: user._id,
            accountId: row.accountId,
            type: row.type,
            amountMinor: row.amountMinor,
            currency: row.currency,
            categoryId: row.categoryId,
            title: row.title,
            merchant: row.merchant,
            note: row.note?.trim() || undefined,
            transferAccountId: row.transferAccountId,
            occurredAt: row.occurredAt,
            hasTime: row.hasTime,
            clientMutationId: keys[index]!,
          },
          {
            account,
            transferAccount: transferAccount ?? undefined,
            processedMutation: null,
            category: category ?? undefined,
          },
        );
        const {
          clientMutationId: _clientMutationId,
          signedAmountMinor: _signedAmountMinor,
          ...resultRecord
        } = result;
        prepared[index] = {
          key: keys[index]!,
          title: result.title,
          amountMinor: row.amountMinor,
          currency: row.currency,
          occurredAt: row.occurredAt,
          categoryId: row.categoryId,
          type: row.type,
          record: {
            ...resultRecord,
            ownerId: user._id,
            accountId: row.accountId,
            transferAccountId: row.transferAccountId,
            ...(row.hasTime !== undefined ? { hasTime: row.hasTime } : {}),
            ...(items ? { items } : {}),
          },
        };
      } catch (error) {
        prepared[index] = null;
        errors.set(index, { code: errorCode(error), title: row.title });
      }
    }
    if (errors.size) return bulkFailure('add', args.transactions.length, errors, rowContext);

    const results: BulkResult['results'] = [];
    const balanceDeltas = new Map<Id<'accounts'>, bigint>();
    for (let index = 0; index < prepared.length; index++) {
      const row = prepared[index]!;
      if (!row) throw new Error('BULK_PREFLIGHT_FAILED');
      const transactionId = await ctx.db.insert('transactions', row.record as never);
      accumulateTransactionBalanceDelta(
        ctx,
        balanceDeltas,
        null,
        row.record as unknown as BalanceAffectingTransaction,
      );
      const updatedAt = (row.record.updatedAt as number) ?? Date.now();
      const revision = await recordSyncChange(
        ctx,
        user._id,
        'transactions',
        transactionId,
        updatedAt,
        { ...row.record, _id: transactionId },
        undefined,
        row.key,
      );
      await storeMutationReceipt(
        ctx,
        user._id,
        row.key,
        'transaction.create',
        transactionId,
        transactionId,
        revision,
        updatedAt,
      );
      if (row.type === 'expense')
        await notifyCategoryLimit(ctx, user._id, {
          categoryId: row.categoryId,
          currency: row.currency,
          occurredAt: row.occurredAt,
          amountMinor: row.amountMinor,
        });
      await createNotification(
        ctx,
        user._id,
        `transaction:${transactionId}`,
        'transaction',
        'transaction',
        String(transactionId),
        'Transaction recorded',
        row.title,
      );
      results.push({
        index,
        status: 'created',
        transactionId,
        title: row.title,
        amountMinor: row.amountMinor,
        currency: row.currency,
      });
    }
    await applyAccountBalanceDeltas(ctx, balanceDeltas);
    const result: BulkResult = {
      ok: true,
      operation: 'add',
      itemCount: results.length,
      succeeded: results.length,
      failed: 0,
      blocked: 0,
      results,
    };
    await storeBulkManifest(ctx, user._id, manifestKey, manifestOperation, fingerprint, result);
    return result;
  },
});

/** Edit personal transactions atomically and reject stale rows using `expectedUpdatedAt`. */
export const bulkEdit = mutation({
  args: {
    batchMutationId: batchMutationIdValidator,
    transactions: v.array(
      v.object({
        transactionId: v.id('transactions'),
        expectedUpdatedAt: v.number(),
        accountId: v.id('accounts'),
        type: v.union(
          v.literal('expense'),
          v.literal('income'),
          v.literal('transfer'),
          v.literal('refund'),
        ),
        amountMinor: v.int64(),
        currency: v.string(),
        categoryId: v.optional(v.id('categories')),
        title: v.string(),
        merchant: v.optional(v.string()),
        note: v.optional(v.string()),
        transferAccountId: v.optional(v.id('accounts')),
        occurredAt: v.number(),
        hasTime: v.optional(v.boolean()),
        items: v.optional(v.array(lineItemValidator)),
      }),
    ),
  },
  handler: async (ctx, args): Promise<BulkResult> => {
    const user = await requireUser(ctx);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    checkBulkSize(args.transactions.length);
    assertBatchMutationId(args.batchMutationId);
    const rowContext = args.transactions.map((row) => ({
      transactionId: String(row.transactionId),
      title: row.title,
      amountMinor: row.amountMinor,
      currency: row.currency,
    }));
    const keys = args.transactions.map((_, index) =>
      bulkMutationKey('edit', args.batchMutationId, index),
    );
    const manifestKey = bulkManifestKey('edit', args.batchMutationId);
    const manifestOperation = 'transaction.bulk.edit';
    const fingerprint = await batchFingerprint(args.transactions);
    const replay = await readBulkReplay(
      ctx,
      user._id,
      manifestKey,
      manifestOperation,
      fingerprint,
      args.transactions.length,
    );
    if (replay.kind === 'replay') return replay.result;
    if (replay.kind === 'conflict')
      return bulkFailure(
        'edit',
        args.transactions.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );
    if (await bulkRowsHaveReceipts(ctx, user._id, keys, 'transaction.update'))
      return bulkFailure(
        'edit',
        args.transactions.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );

    const errors = new Map<number, BulkRowError>();
    const seen = new Set<string>();
    args.transactions.forEach((row, index) => {
      const key = String(row.transactionId);
      if (seen.has(key))
        errors.set(index, { code: 'DUPLICATE_TRANSACTION_ID', transactionId: key });
      seen.add(key);
    });
    if (errors.size) return bulkFailure('edit', args.transactions.length, errors, rowContext);

    const prepared: Array<{
      transactionId: Id<'transactions'>;
      before: Doc<'transactions'>;
      key: string;
      title: string;
      patch: Record<string, unknown>;
      amountMinor: bigint;
      currency: string;
      changedFields: string[];
    } | null> = [];
    for (let index = 0; index < args.transactions.length; index++) {
      const row = args.transactions[index]!;
      try {
        const transaction = await ctx.db.get(row.transactionId);
        if (
          !transaction ||
          transaction.ownerId !== user._id ||
          transaction.deletedAt !== undefined ||
          transaction.groupId !== undefined
        )
          throw new DomainError('INSUFFICIENT_PERMISSION');
        if (transaction.updatedAt !== row.expectedUpdatedAt)
          throw new DomainError('TRANSACTION_CHANGED');
        const [account, transferAccount, category] = await Promise.all([
          ctx.db.get(row.accountId),
          row.transferAccountId ? ctx.db.get(row.transferAccountId) : Promise.resolve(null),
          row.categoryId ? ctx.db.get(row.categoryId) : Promise.resolve(null),
        ]);
        if (!account || account.ownerId !== user._id)
          throw new DomainError('INSUFFICIENT_PERMISSION');
        assertCurrency(row.currency);
        assertPositiveAmount(row.amountMinor);
        assertAccountCanReceiveTransaction(account);
        if (account.currency !== row.currency) throw new DomainError('INVALID_CURRENCY');
        if (row.categoryId !== undefined) {
          if (
            !category ||
            category.ownerId !== user._id ||
            category.archivedAt !== undefined ||
            (row.type !== 'expense' && row.type !== 'income' && row.type !== 'refund')
          )
            throw new Error('INVALID_CATEGORY');
        }
        if (row.type === 'transfer') {
          if (
            !transferAccount ||
            transferAccount.ownerId !== user._id ||
            transferAccount.archivedAt !== undefined ||
            transferAccount.currency !== row.currency ||
            String(transferAccount._id) === String(account._id)
          )
            throw new DomainError('INVALID_CURRENCY');
        } else if (row.transferAccountId !== undefined) {
          throw new DomainError('INVALID_SPLIT');
        }
        if (row.type !== 'transfer' && !row.categoryId) throw new Error('INVALID_CATEGORY');
        if (!row.title.trim() || !Number.isSafeInteger(row.occurredAt) || row.occurredAt <= 0)
          throw new Error('INVALID_TRANSACTION');
        const items =
          row.items !== undefined
            ? personalLineItems(row.items, row.amountMinor)
            : keptLineItems(transaction.items, row.amountMinor);
        const merchant = row.merchant?.trim() || undefined;
        const note = row.note?.trim() || undefined;
        const changedFields = [
          String(transaction.accountId) !== String(row.accountId) ? 'account' : undefined,
          transaction.type !== row.type ? 'type' : undefined,
          transaction.amountMinor !== row.amountMinor ? 'amount' : undefined,
          transaction.currency !== row.currency ? 'currency' : undefined,
          transaction.categoryId !== row.categoryId ? 'category' : undefined,
          transaction.title !== row.title.trim() ? 'title' : undefined,
          transaction.merchant !== merchant ? 'merchant' : undefined,
          transaction.note !== note ? 'note' : undefined,
          transaction.transferAccountId !== row.transferAccountId ? 'transfer account' : undefined,
          transaction.occurredAt !== row.occurredAt ? 'date' : undefined,
          transaction.hasTime !== row.hasTime ? 'time' : undefined,
          !sameBatchValue(transaction.items ?? [], items ?? []) ? 'line items' : undefined,
        ].filter((field): field is string => field !== undefined);
        const updatedAt = Date.now();
        prepared[index] = {
          transactionId: row.transactionId,
          before: transaction,
          key: keys[index]!,
          title: row.title.trim(),
          amountMinor: row.amountMinor,
          currency: row.currency,
          changedFields,
          patch: {
            items,
            accountId: row.accountId,
            type: row.type,
            amountMinor: row.amountMinor,
            currency: row.currency,
            categoryId: row.categoryId,
            title: row.title.trim(),
            merchant,
            note,
            transferAccountId: row.transferAccountId,
            occurredAt: row.occurredAt,
            hasTime: row.hasTime,
            updatedAt,
          },
        };
      } catch (error) {
        prepared[index] = null;
        errors.set(index, {
          code: errorCode(error),
          transactionId: String(row.transactionId),
          title: row.title,
        });
      }
    }
    if (errors.size) return bulkFailure('edit', args.transactions.length, errors, rowContext);

    const results: BulkResult['results'] = [];
    const balanceDeltas = new Map<Id<'accounts'>, bigint>();
    for (let index = 0; index < prepared.length; index++) {
      const row = prepared[index]!;
      if (!row) throw new Error('BULK_PREFLIGHT_FAILED');
      await ctx.db.patch(row.transactionId, row.patch as never);
      const updated = await ctx.db.get(row.transactionId);
      if (!updated) throw new DomainError('INSUFFICIENT_PERMISSION');
      accumulateTransactionBalanceDelta(ctx, balanceDeltas, row.before, updated);
      const updatedAt = updated.updatedAt;
      const revision = await recordSyncChange(
        ctx,
        user._id,
        'transactions',
        row.transactionId,
        updatedAt,
        { ...updated, _id: row.transactionId },
        undefined,
        row.key,
      );
      await storeMutationReceipt(
        ctx,
        user._id,
        row.key,
        'transaction.update',
        row.transactionId,
        row.transactionId,
        revision,
        updatedAt,
      );
      results.push({
        index,
        status: 'updated',
        transactionId: row.transactionId,
        title: row.title,
        amountMinor: row.amountMinor,
        currency: row.currency,
        changedFields: row.changedFields,
      });
    }
    await applyAccountBalanceDeltas(ctx, balanceDeltas);
    const result: BulkResult = {
      ok: true,
      operation: 'edit',
      itemCount: results.length,
      succeeded: results.length,
      failed: 0,
      blocked: 0,
      results,
    };
    await storeBulkManifest(ctx, user._id, manifestKey, manifestOperation, fingerprint, result);
    return result;
  },
});

/** Move a bounded set of owned personal transactions to recoverable Trash, atomically. */
export const bulkTrash = mutation({
  args: {
    batchMutationId: batchMutationIdValidator,
    transactionIds: v.array(v.id('transactions')),
  },
  handler: async (ctx, args): Promise<BulkResult> => {
    const user = await requireUser(ctx);
    if (!user) throw new DomainError('AUTH_REQUIRED');
    checkBulkSize(args.transactionIds.length);
    assertBatchMutationId(args.batchMutationId);
    const errors = new Map<number, { code: string; transactionId?: string; title?: string }>();
    const seen = new Set<string>();
    args.transactionIds.forEach((transactionId, index) => {
      const key = String(transactionId);
      if (seen.has(key))
        errors.set(index, { code: 'DUPLICATE_TRANSACTION_ID', transactionId: key });
      seen.add(key);
    });
    if (errors.size) return bulkFailure('trash', args.transactionIds.length, errors);

    const keys = args.transactionIds.map((_, index) =>
      bulkMutationKey('trash', args.batchMutationId, index),
    );
    const rowContext = args.transactionIds.map((transactionId) => ({
      transactionId: String(transactionId),
    }));
    const manifestKey = bulkManifestKey('trash', args.batchMutationId);
    const manifestOperation = 'transaction.bulk.trash';
    const fingerprint = await batchFingerprint(args.transactionIds);
    const replay = await readBulkReplay(
      ctx,
      user._id,
      manifestKey,
      manifestOperation,
      fingerprint,
      args.transactionIds.length,
    );
    if (replay.kind === 'replay') return replay.result;
    if (replay.kind === 'conflict')
      return bulkFailure(
        'trash',
        args.transactionIds.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );
    if (await bulkRowsHaveReceipts(ctx, user._id, keys, 'transaction.delete'))
      return bulkFailure(
        'trash',
        args.transactionIds.length,
        new Map([[0, { code: 'BATCH_IDEMPOTENCY_CONFLICT' }]]),
        rowContext,
      );

    const transactions = await Promise.all(
      args.transactionIds.map((transactionId) => ctx.db.get(transactionId)),
    );
    transactions.forEach((transaction, index) => {
      if (
        !transaction ||
        transaction.ownerId !== user._id ||
        transaction.deletedAt !== undefined ||
        transaction.groupId !== undefined
      )
        errors.set(index, {
          code: 'INSUFFICIENT_PERMISSION',
          transactionId: String(args.transactionIds[index]),
          ...(transaction?.ownerId === user._id
            ? {
                title: transaction.title,
                amountMinor: transaction.amountMinor,
                currency: transaction.currency,
              }
            : {}),
        });
    });
    if (errors.size) return bulkFailure('trash', args.transactionIds.length, errors, rowContext);

    const now = Date.now();
    const results: BulkResult['results'] = [];
    const balanceDeltas = new Map<Id<'accounts'>, bigint>();
    for (let index = 0; index < args.transactionIds.length; index++) {
      const transactionId = args.transactionIds[index]!;
      const transaction = transactions[index]!;
      await ctx.db.patch(transactionId, { deletedAt: now, updatedAt: now });
      const updated = await ctx.db.get(transactionId);
      if (!updated) throw new DomainError('INSUFFICIENT_PERMISSION');
      accumulateTransactionBalanceDelta(ctx, balanceDeltas, transaction, updated);
      const revision = await recordSyncChange(
        ctx,
        user._id,
        'transactions',
        transactionId,
        now,
        { ...updated, _id: transactionId },
        undefined,
        keys[index],
      );
      await storeMutationReceipt(
        ctx,
        user._id,
        keys[index]!,
        'transaction.delete',
        transactionId,
        transactionId,
        revision,
        now,
      );
      results.push({
        index,
        status: 'trashed',
        transactionId,
        title: transaction.title,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
      });
    }
    await applyAccountBalanceDeltas(ctx, balanceDeltas);
    const result: BulkResult = {
      ok: true,
      operation: 'trash',
      itemCount: results.length,
      succeeded: results.length,
      failed: 0,
      blocked: 0,
      results,
    };
    await storeBulkManifest(ctx, user._id, manifestKey, manifestOperation, fingerprint, result);
    return result;
  },
});
