import type { Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';

/** Returns whether any live app record still owns this stored file. */
export async function storageInUse(
  ctx: MutationCtx,
  storageId: Id<'_storage'>,
  ignoredReceiptUploadId?: Id<'aiReceiptUploads'>,
): Promise<boolean> {
  const [
    receipt,
    directMessage,
    groupMessage,
    attachment,
    attachmentUpload,
    receiptUploads,
    avatar,
    user,
  ] = await Promise.all([
    ctx.db
      .query('receipts')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('directMessages')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('groupMessages')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('finaiAttachments')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('finaiAttachmentUploads')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('aiReceiptUploads')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .take(2),
    ctx.db
      .query('avatars')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first(),
    ctx.db
      .query('users')
      .withIndex('by_avatarStorageId', (q) => q.eq('avatarStorageId', String(storageId)))
      .first(),
  ]);
  return Boolean(
    receipt ||
    directMessage ||
    groupMessage ||
    attachment ||
    attachmentUpload ||
    receiptUploads.some((upload) => upload._id !== ignoredReceiptUploadId) ||
    avatar ||
    user,
  );
}

/** Deletes a stored file only when it exists and no live app record references it. */
export async function deleteStorageIfUnused(
  ctx: MutationCtx,
  storageId: Id<'_storage'>,
  ignoredReceiptUploadId?: Id<'aiReceiptUploads'>,
): Promise<boolean> {
  if (await storageInUse(ctx, storageId, ignoredReceiptUploadId)) return false;
  if (!(await ctx.db.system.get('_storage', storageId))) return false;
  await ctx.storage.delete(storageId);
  return true;
}
