import { paginationOptsValidator } from 'convex/server';
import { hasTotp } from '../mfa';
import { privacyFor } from '../security';
import { internalQuery, query } from '../_generated/server';
import { v } from 'convex/values';
import { getOptionalUser } from '../shared/auth';
import { normalizeUsername, usernameProblem, type UsernameProblem } from './domain';
import { avatarUrlForUser } from '../avatars/helpers';
import type { Doc } from '../_generated/dataModel';

export const loginEmailForUsername = internalQuery({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const normalizedUsername = normalizeUsername(username);
    if (!/^[a-z0-9_]{3,32}$/.test(normalizedUsername)) return null;
    const user = await ctx.db
      .query('users')
      .withIndex('by_username', (query) => query.eq('username', normalizedUsername))
      .unique();
    return user && user.deletedAt === undefined ? (user.email?.toLowerCase() ?? null) : null;
  },
});
export const current = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    return { ...user, avatarUrl: await avatarUrlForUser(ctx, user) };
  },
});

export type UsernameAvailability =
  { status: 'available' | 'current' | 'taken' } | { status: 'invalid'; problem: UsernameProblem };

/** Live check for the profile editor: whether the signed-in user can take this username. */
export const usernameAvailability = query({
  args: { username: v.string() },
  handler: async (ctx, { username }): Promise<UsernameAvailability | null> => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const problem = usernameProblem(username);
    if (problem) return { status: 'invalid', problem };
    const normalized = normalizeUsername(username);
    if (normalized === user.username) return { status: 'current' };
    const owner = await ctx.db
      .query('users')
      .withIndex('by_username', (query) => query.eq('username', normalized))
      .first();
    return { status: owner && owner._id !== user._id ? 'taken' : 'available' };
  },
});

export const twoFactorEnabledForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    if (!user || user.deletedAt !== undefined) return false;
    const settings = await ctx.db
      .query('userSettings')
      .withIndex('by_user', (query) => query.eq('userId', userId))
      .unique();
    // An authenticator app always means a second step at sign-in.
    return (
      (settings?.twoFactorEnabled ?? user.signupTwoFactorEnabled ?? false) ||
      (await hasTotp(ctx, userId))
    );
  },
});

export const twoFactorEnabledForEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const user = await ctx.db
      .query('users')
      .withIndex('email', (query) => query.eq('email', email.toLowerCase()))
      .unique();
    if (!user || user.deletedAt !== undefined) return false;
    const settings = await ctx.db
      .query('userSettings')
      .withIndex('by_user', (query) => query.eq('userId', user._id))
      .unique();
    return (
      (settings?.twoFactorEnabled ?? user.signupTwoFactorEnabled ?? false) ||
      (await hasTotp(ctx, user._id))
    );
  },
});

export const securityPreferences = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    const settings = await ctx.db
      .query('userSettings')
      .withIndex('by_user', (query) => query.eq('userId', user._id))
      .unique();
    return {
      twoFactorEnabled: settings?.twoFactorEnabled ?? user.signupTwoFactorEnabled ?? false,
    };
  },
});

const PEOPLE_SEARCH_RESULT_LIMIT = 20;
const PEOPLE_SEARCH_SCAN_CAP = 1_000;

export const search = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const current = await getOptionalUser(ctx);
    if (!current) return [];
    const searchTerm = normalizeUsername(args.query);
    if (!searchTerm) return [];
    const candidates = ctx.db
      .query('users')
      .withIndex('by_username', (q) =>
        q.gte('username', searchTerm).lte('username', `${searchTerm}\uffff`),
      );
    // People who turned off discovery only show up for their exact username.
    const visible: Doc<'users'>[] = [];
    let pending: Doc<'users'>[] = [];
    let scanned = 0;

    const flushPending = async () => {
      if (pending.length === 0) return;
      const batch = pending;
      pending = [];
      const privacies = await Promise.all(batch.map((user) => privacyFor(ctx, user._id)));
      for (
        let index = 0;
        index < batch.length && visible.length < PEOPLE_SEARCH_RESULT_LIMIT;
        index++
      ) {
        const candidate = batch[index];
        if (candidate && privacies[index]?.discoverable) visible.push(candidate);
      }
    };

    for await (const user of candidates) {
      scanned += 1;
      if (user._id !== current._id && user.deletedAt === undefined) {
        if (user.username === searchTerm) {
          await flushPending();
          if (visible.length < PEOPLE_SEARCH_RESULT_LIMIT) visible.push(user);
        } else {
          pending.push(user);
          if (pending.length >= PEOPLE_SEARCH_RESULT_LIMIT - visible.length) {
            await flushPending();
          }
        }
      }
      if (visible.length >= PEOPLE_SEARCH_RESULT_LIMIT || scanned >= PEOPLE_SEARCH_SCAN_CAP) break;
    }

    if (visible.length < PEOPLE_SEARCH_RESULT_LIMIT) {
      await flushPending();
    }

    return Promise.all(
      visible.map(async (user) => ({
        id: user._id,
        displayName: user.displayName ?? user.name ?? 'Finapp user',
        username: user.username,
        gender: user.gender,
        avatarId: user.avatarId,
        avatarUrl: (await avatarUrlForUser(ctx, user)) ?? undefined,
      })),
    );
  },
});

const GROUP_PROFILE_SEARCH_PAGE_SIZE = 100;

export const searchGroupProfiles = query({
  args: { query: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const current = await getOptionalUser(ctx);
    if (!current) return { page: [], isDone: true, continueCursor: '' };
    const searchTerm = normalizeUsername(args.query);
    if (!/^[a-z0-9_]{2,32}$/.test(searchTerm))
      return { page: [], isDone: true, continueCursor: '' };
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > GROUP_PROFILE_SEARCH_PAGE_SIZE
    )
      throw new Error('INVALID_PAGINATION');
    const candidates = await ctx.db
      .query('users')
      .withIndex('by_username', (q) =>
        q.gte('username', searchTerm).lte('username', `${searchTerm}\uffff`),
      )
      .filter((q) =>
        q.and(q.neq(q.field('_id'), current._id), q.eq(q.field('deletedAt'), undefined)),
      )
      .paginate(args.paginationOpts);
    const visible: Doc<'users'>[] = [];
    for (const user of candidates.page) {
      if (user.username === searchTerm || (await privacyFor(ctx, user._id)).discoverable)
        visible.push(user);
      if (visible.length === 20) break;
    }
    return {
      ...candidates,
      page: await Promise.all(
        visible.map(async (user) => ({
          id: user._id,
          displayName: user.displayName ?? user.name ?? 'Finapp user',
          username: user.username,
          gender: user.gender,
          avatarId: user.avatarId,
          avatarUrl: (await avatarUrlForUser(ctx, user)) ?? undefined,
        })),
      ),
    };
  },
});
export const publicProfile = query({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const normalized = normalizeUsername(username);
    if (!/^[a-z0-9_]{3,32}$/.test(normalized)) return null;
    const user = await ctx.db
      .query('users')
      .withIndex('by_username', (q) => q.eq('username', normalized))
      .unique();
    if (!user || user.deletedAt !== undefined) return null;
    return {
      id: user._id,
      username: user.username,
      displayName: user.displayName ?? user.name ?? 'Finapp user',
      ...(user.avatarId === undefined ? {} : { avatarId: user.avatarId }),
      ...(user.bio ? { bio: user.bio } : {}),
      avatarUrl: await avatarUrlForUser(ctx, user),
    };
  },
});
