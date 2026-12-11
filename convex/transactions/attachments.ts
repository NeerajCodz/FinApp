/**
 * Files attached to a transaction (receipt photos, bills, PDFs), stored in the `receipts` table.
 * The client asks for an upload URL, uploads the file to Convex storage, then calls `attach`
 * with the transaction's cloud id. Only the transaction owner adds or removes files; group
 * members can see the files of a group expense.
 */
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from '../_generated/server';
import { getOptionalUser, requireUser } from '../shared/auth';
import { deleteStorageIfUnused, storageInUse } from '../shared/storage';
import { recordSyncChange } from '../sync/common';
import { trackUpload } from '../admin/usage';

export const transactionAttachmentLimits = {
  maxBytes: 10 * 1024 * 1024,
  maxPerTransaction: 10,
  mimeTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'image/gif',
    'application/pdf',
  ],
} as const;

/** Normalized mime type when it is an accepted attachment type, else null. */
export function acceptedAttachmentType(value: string | null | undefined): string | null {
  const type = value?.split(';')[0]?.trim().toLowerCase();
  if (!type) return null;
  const normalized = type === 'image/jpg' ? 'image/jpeg' : type;
  return (transactionAttachmentLimits.mimeTypes as readonly string[]).includes(normalized)
    ? normalized
    : null;
}

async function ownedTransaction(
  ctx: MutationCtx,
  userId: Id<'users'>,
  transactionId: string,
): Promise<Doc<'transactions'>> {
  const id = ctx.db.normalizeId('transactions', transactionId);
  const transaction = id ? await ctx.db.get(id) : null;
  if (!transaction || transaction.deletedAt !== undefined)
    throw new Error('TRANSACTION_UNAVAILABLE');
  if (transaction.ownerId !== userId) throw new Error('INSUFFICIENT_PERMISSION');
  return transaction;
}

async function canView(
  ctx: QueryCtx,
  userId: Id<'users'>,
  transaction: Doc<'transactions'>,
): Promise<boolean> {
  if (transaction.ownerId === userId) return true;
  const groupId = transaction.groupId ? ctx.db.normalizeId('groups', transaction.groupId) : null;
  if (!groupId) return false;
  const membership = await ctx.db
    .query('groupMembers')
    .withIndex('by_group_user', (q) => q.eq('groupId', groupId).eq('userId', userId))
    .unique();
  return Boolean(membership);
}

/** An upload URL for one attachment. */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    return {
      uploadUrl: await ctx.storage.generateUploadUrl(),
      maxBytes: transactionAttachmentLimits.maxBytes,
      mimeTypes: [...transactionAttachmentLimits.mimeTypes],
    };
  },
});

/** Links an uploaded file to a transaction. Idempotent by storage id. */
export const attach = mutation({
  args: {
    transactionId: v.string(),
    storageId: v.id('_storage'),
    mimeType: v.string(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const existing = await ctx.db
      .query('receipts')
      .withIndex('by_storage', (q) => q.eq('storageId', args.storageId))
      .first();
    if (existing) {
      if (existing.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
      return existing._id;
    }
    const transaction = await ownedTransaction(ctx, user._id, args.transactionId);
    if (await storageInUse(ctx, args.storageId)) throw new Error('INSUFFICIENT_PERMISSION');
    const metadata = await ctx.db.system.get('_storage', args.storageId);
    if (!metadata) throw new Error('UPLOAD_NOT_FOUND');
    const mimeType = acceptedAttachmentType(metadata.contentType ?? args.mimeType);
    const size = metadata.size;
    if (!mimeType || !(size > 0) || size > transactionAttachmentLimits.maxBytes) {
      await deleteStorageIfUnused(ctx, args.storageId);
      throw new Error(!mimeType ? 'UNSUPPORTED_FILE_TYPE' : 'FILE_TOO_LARGE');
    }
    const current = await ctx.db
      .query('receipts')
      .withIndex('by_transaction', (q) => q.eq('transactionId', transaction._id))
      .take(transactionAttachmentLimits.maxPerTransaction);
    if (current.length >= transactionAttachmentLimits.maxPerTransaction)
      throw new Error('TOO_MANY_ATTACHMENTS');
    const now = Date.now();
    const document = {
      transactionId: transaction._id,
      ownerId: user._id,
      storageId: args.storageId,
      mimeType,
      size,
      createdAt: now,
    };
    const id = await ctx.db.insert('receipts', document);
    await trackUpload(ctx, user._id, size);
    await recordSyncChange(ctx, user._id, 'receipts', String(id), now, { _id: id, ...document });
    return id;
  },
});

/** Files on a transaction, newest last, with short-lived download URLs. */
export const list = query({
  args: { transactionId: v.string() },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user) return [];
    const id = ctx.db.normalizeId('transactions', args.transactionId);
    const transaction = id ? await ctx.db.get(id) : null;
    if (!transaction || !(await canView(ctx, user._id, transaction))) return [];
    const rows = await ctx.db
      .query('receipts')
      .withIndex('by_transaction', (q) => q.eq('transactionId', transaction._id))
      .take(transactionAttachmentLimits.maxPerTransaction * 2);
    return Promise.all(
      rows.map(async (row) => ({
        id: row._id,
        url: await ctx.storage.getUrl(row.storageId),
        mimeType: row.mimeType,
        size: row.size,
        createdAt: row.createdAt,
        canRemove: row.ownerId === user._id,
      })),
    );
  },
});

/** Removes one attachment and its stored file. */
export const remove = mutation({
  args: { id: v.id('receipts') },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const row = await ctx.db.get(args.id);
    if (!row) return null;
    if (row.ownerId !== user._id) throw new Error('INSUFFICIENT_PERMISSION');
    const now = Date.now();
    await recordSyncChange(ctx, user._id, 'receipts', String(row._id), now, undefined, now);
    await ctx.db.delete(row._id);
    await deleteStorageIfUnused(ctx, row.storageId);
    return null;
  },
});
