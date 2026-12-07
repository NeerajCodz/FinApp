import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { mutation, type MutationCtx } from '../_generated/server';
import { requireUser } from '../shared/auth';
import { requireListAccess, activeLinkByToken } from './access';

async function listUserStates(ctx: MutationCtx, listId: Id<'transactionLists'>, userId: Id<'users'>) {
  const rows = await ctx.db
    .query('transactionListUserStates')
    .withIndex('by_list_user', (q) => q.eq('listId', listId).eq('userId', userId))
    .collect();
  return rows.sort((left, right) => right.updatedAt - left.updatedAt);
}

async function writeState(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  userId: Id<'users'>,
  patch: {
    archivedAt?: number;
    removedAt?: number;
    sourceLinkId?: Id<'transactionListLinks'>;
    sourceLinkToken?: string;
    clearArchived?: boolean;
    clearSourceLinkId?: boolean;
    clearSourceLinkToken?: boolean;
  },
) {
  const states = await listUserStates(ctx, listId, userId);
  const existing = states[0] ?? null;
  for (const duplicate of states.slice(1)) await ctx.db.delete(duplicate._id);
  const now = Date.now();
  const statePatch = {
    ...(patch.archivedAt !== undefined
      ? { archivedAt: patch.archivedAt }
      : patch.clearArchived
        ? { archivedAt: undefined }
        : {}),
    ...(patch.removedAt !== undefined
      ? { removedAt: patch.removedAt }
      : {}),
    ...(patch.sourceLinkId !== undefined ? { sourceLinkId: patch.sourceLinkId } : {}),
    ...(patch.sourceLinkToken !== undefined ? { sourceLinkToken: patch.sourceLinkToken } : {}),
    ...(patch.clearSourceLinkId ? { sourceLinkId: undefined } : {}),
    ...(patch.clearSourceLinkToken ? { sourceLinkToken: undefined } : {}),
    updatedAt: now,
  };
  if (existing) {
    await ctx.db.patch(existing._id, statePatch);
  } else {
    await ctx.db.insert('transactionListUserStates', {
      listId,
      userId,
      ...(patch.sourceLinkId !== undefined ? { sourceLinkId: patch.sourceLinkId } : {}),
      ...(patch.sourceLinkToken !== undefined ? { sourceLinkToken: patch.sourceLinkToken } : {}),
      ...(patch.archivedAt !== undefined ? { archivedAt: patch.archivedAt } : {}),
      ...(patch.removedAt !== undefined ? { removedAt: patch.removedAt } : {}),
      createdAt: now,
      updatedAt: now,
    });
  }
}

/** Store an authenticated visit through an active bearer link in the user's list directory. */
export const rememberLinkVisit = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const link = await activeLinkByToken(ctx, token);
    if (!link) throw new Error('LIST_LINK_INVALID');
    const sourceState = link.legacy
      ? { sourceLinkToken: link.token, clearSourceLinkId: true }
      : link.linkId
        ? { sourceLinkId: link.linkId, clearSourceLinkToken: true }
        : null;
    if (!sourceState) throw new Error('LIST_LINK_INVALID');
    await writeState(ctx, link.listId, user._id, sourceState);
    return { listId: link.listId, role: link.role };
  },
});

/** Hide a list from the caller's directory without changing any other user's access. */
export const archive = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const access = await requireListAccess(ctx, listId, user);
    if (access.role === 'owner') throw new Error('OWNER_MUST_LEAVE_LIST_TO_REMOVE');
    await writeState(ctx, listId, user._id, { archivedAt: Date.now() });
    return true;
  },
});

/** Return a list to the caller's normal directory. */
export const unarchive = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    await requireListAccess(ctx, listId, user);
    await writeState(ctx, listId, user._id, { clearArchived: true });
    return true;
  },
});

/** Remove the caller's direct membership/directory access, without revoking a held bearer link. */
export const removeForMe = mutation({
  args: { listId: v.id('transactionLists') },
  handler: async (ctx, { listId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const access = await requireListAccess(ctx, listId, user);
    if (access.role === 'owner') throw new Error('OWNER_MUST_LEAVE_LIST_TO_REMOVE');
    await writeState(ctx, listId, user._id, { removedAt: Date.now() });
    return true;
  },
});

