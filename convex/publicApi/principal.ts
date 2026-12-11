import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { activeRestriction } from '../admin/restrictions';

/**
 * Whether an account may use API credentials. Deleted accounts and accounts with an active ban
 * or suspension in `accountRestrictions` cannot use tokens or receive webhooks.
 */
export async function isActiveUser(
  ctx: { db: QueryCtx['db'] },
  user: Doc<'users'> | null | undefined,
): Promise<boolean> {
  if (!user || user.deletedAt !== undefined) return false;
  return (await activeRestriction(ctx, user._id)) === null;
}

/** Personal access tokens a user may hold at once (active, not revoked or expired). */
export const MAX_ACTIVE_TOKENS = 25;
export const MAX_APPS_PER_USER = 10;
export const MAX_WEBHOOKS_PER_USER = 10;
