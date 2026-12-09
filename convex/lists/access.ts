import type { Id, Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

/** Both query and mutation database contexts support the reads used by list access checks. */
export type ListAccessCtx = QueryCtx | MutationCtx;

export type ListRole = 'owner' | 'editor' | 'viewer';
export type LinkRole = Exclude<ListRole, 'owner'>;

export type PresentedListLink = { token: string } | { linkId: Id<'transactionListLinks'> };

export type ActiveListLink = {
  list: Doc<'transactionLists'>;
  listId: Id<'transactionLists'>;
  role: LinkRole;
  token: string;
  linkId?: Id<'transactionListLinks'>;
  expiresAt?: number;
  /** `legacy` represents transactionLists.publicToken, which is view-only. */
  legacy: boolean;
};

export type ListAccessSource = 'owner' | 'grant' | 'link';

export type ResolvedListAccess = {
  list: Doc<'transactionLists'>;
  user: Doc<'users'> | null;
  role: ListRole;
  source: ListAccessSource;
  /** Present when link access supplied or resolved from a user's link directory entry. */
  link?: ActiveListLink;
};

export type RequireListAccessOptions = {
  /** Optional bearer token or link row id presented with this request. */
  presentedLink?: PresentedListLink;
  /** Minimum role required by the mutation. Defaults to viewer. */
  minimumRole?: ListRole;
};

function isActiveList(list: Doc<'transactionLists'> | null): list is Doc<'transactionLists'> {
  return Boolean(list && list.deletedAt === undefined && list.trashedAt === undefined);
}

function isActiveLinkRow(link: Doc<'transactionListLinks'>, now: number): boolean {
  return link.revokedAt === undefined && (link.expiresAt === undefined || link.expiresAt > now);
}

function roleRank(role: ListRole): number {
  return role === 'owner' ? 3 : role === 'editor' ? 2 : 1;
}

function strongerRole(left: ListRole | null, right: ListRole): ListRole {
  return !left || roleRank(right) > roleRank(left) ? right : left;
}

function normalizedEmail(user: Doc<'users'>): string | undefined {
  const email = user.email?.trim().toLowerCase();
  return email || undefined;
}

/**
 * Read a list record by ID. Callers that grant access must still use getListAccess or one of the
 * `require*` helpers, which reject deleted and trashed lists.
 */
export async function getListById(
  ctx: ListAccessCtx,
  listId: Id<'transactionLists'>,
): Promise<Doc<'transactionLists'> | null> {
  return ctx.db.get(listId);
}

/**
 * Resolve an active new-style bearer link by token. Legacy publicToken values are also accepted
 * when their list is still in `link` mode, with an enforced viewer role.
 */
export async function activeLinkByToken(
  ctx: ListAccessCtx,
  token: string,
  now = Date.now(),
): Promise<ActiveListLink | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;

  const link = await ctx.db
    .query('transactionListLinks')
    .withIndex('by_token', (q) => q.eq('token', token))
    .unique();
  if (link) {
    if (!isActiveLinkRow(link, now)) return null;
    const list = await getListById(ctx, link.listId);
    if (!isActiveList(list)) return null;
    return {
      list,
      listId: list._id,
      role: link.role,
      token: link.token,
      linkId: link._id,
      expiresAt: link.expiresAt,
      legacy: false,
    };
  }

  const list = await ctx.db
    .query('transactionLists')
    .withIndex('by_publicToken', (q) => q.eq('publicToken', token))
    .unique();
  // Legacy bearer links remain view-only until their owner clears the token explicitly. A
  // named-share change must not silently revoke a previously shared link.
  if (!isActiveList(list) || list.publicToken !== token) return null;
  return { list, listId: list._id, role: 'viewer', token, legacy: true };
}

/** Resolve a new-style link row and validate revocation, expiry, and list lifecycle. */
export async function activeLinkById(
  ctx: ListAccessCtx,
  linkId: Id<'transactionListLinks'>,
  now = Date.now(),
): Promise<ActiveListLink | null> {
  const link = await ctx.db.get(linkId);
  if (!link || !isActiveLinkRow(link, now)) return null;
  const list = await getListById(ctx, link.listId);
  if (!isActiveList(list)) return null;
  return {
    list,
    listId: list._id,
    role: link.role,
    token: link.token,
    linkId: link._id,
    expiresAt: link.expiresAt,
    legacy: false,
  };
}

export function isIntrinsicListOwner(list: Doc<'transactionLists'>, userId: Id<'users'>) {
  return list.ownerId === userId || (list.creatorId === userId && list.creatorLeftAt === undefined);
}

async function userStateForList(
  ctx: ListAccessCtx,
  listId: Id<'transactionLists'>,
  userId: Id<'users'>,
) {
  const states = await ctx.db
    .query('transactionListUserStates')
    .withIndex('by_list_user', (q) => q.eq('listId', listId).eq('userId', userId))
    .collect();
  return states.sort((left, right) => right.updatedAt - left.updatedAt)[0] ?? null;
}

/**
 * Resolve access for a list ID. The strongest role from a direct grant and a valid link wins. A link can be
 * presented on this request or recorded in the user's directory. `removedAt` blocks direct and recorded-directory access but
 * a separately presented valid link remains usable. `archivedAt` affects mine only.
 */
export async function getListAccess(
  ctx: ListAccessCtx,
  listId: Id<'transactionLists'>,
  user: Doc<'users'> | null,
  presentedLink?: PresentedListLink,
  now = Date.now(),
): Promise<ResolvedListAccess | null> {
  const list = await getListById(ctx, listId);
  if (!isActiveList(list)) return null;

  let directAccess: ResolvedListAccess | null = null;
  let state: Awaited<ReturnType<typeof userStateForList>> | null = null;
  if (user) {
    // Directory flags can hide a membership but cannot demote the recorded owner or creator.
    if (isIntrinsicListOwner(list, user._id)) return { list, user, role: 'owner', source: 'owner' };
    state = await userStateForList(ctx, list._id, user._id);
    if (state?.removedAt === undefined) {
      const matches = await ctx.db
        .query('transactionListShares')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .collect();
      const email = normalizedEmail(user);
      const emailMatches = email
        ? await ctx.db
            .query('transactionListShares')
            .withIndex('by_email', (q) => q.eq('email', email))
            .collect()
        : [];
      const grants = [...matches, ...emailMatches.filter((grant) => !grant.userId)].filter(
        (grant) => grant.listId === list._id,
      );
      const directRole = grants.reduce<ListRole | null>(
        (role, grant) => strongerRole(role, grant.role ?? 'viewer'),
        null,
      );
      if (directRole) directAccess = { list, user, role: directRole, source: 'grant' };
    }
  }

  let link: ActiveListLink | null = null;
  if (presentedLink) {
    link =
      'token' in presentedLink
        ? await activeLinkByToken(ctx, presentedLink.token, now)
        : await activeLinkById(ctx, presentedLink.linkId, now);
  } else if (user) {
    if (state?.removedAt === undefined) {
      if (state?.sourceLinkId) link = await activeLinkById(ctx, state.sourceLinkId, now);
      else if (state?.sourceLinkToken)
        link = await activeLinkByToken(ctx, state.sourceLinkToken, now);
    }
  }

  if (!link || link.listId !== list._id) return directAccess;

  const linkAccess: ResolvedListAccess = { list, user, role: link.role, source: 'link', link };
  if (!directAccess || roleRank(linkAccess.role) > roleRank(directAccess.role)) return linkAccess;
  return directAccess;
}

/**
 * Require an authenticated, server-resolved user to have access to a list. Mutations should pass
 * the user returned by `requireUser(ctx)`; clients must never supply a role or actor ID.
 */
export async function requireListAccess(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  user: Doc<'users'>,
  options: RequireListAccessOptions = {},
): Promise<ResolvedListAccess> {
  const access = await getListAccess(ctx, listId, user, options.presentedLink);
  if (!access) throw new Error('LIST_NOT_FOUND_OR_ACCESS_DENIED');
  const minimumRole = options.minimumRole ?? 'viewer';
  if (roleRank(access.role) < roleRank(minimumRole)) throw new Error('INSUFFICIENT_PERMISSION');
  return access;
}

/** Require direct owner-level access for list administration. A bearer link can never satisfy it. */
export async function requireListOwner(
  ctx: MutationCtx,
  listId: Id<'transactionLists'>,
  user: Doc<'users'>,
): Promise<ResolvedListAccess> {
  const access = await requireListAccess(ctx, listId, user, { minimumRole: 'owner' });
  if (access.source !== 'owner' && access.source !== 'grant')
    throw new Error('INSUFFICIENT_PERMISSION');
  return access;
}
