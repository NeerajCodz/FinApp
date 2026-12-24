import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import schema from '../../convex/schema';
import type { MutationCtx } from '../../convex/_generated/server';

const modules = import.meta.glob('../../convex/**/*.ts');

async function createUser(
  ctx: MutationCtx,
  username: string,
  options: { verified?: boolean; deleted?: boolean } = {},
) {
  return ctx.db.insert('users', {
    username,
    displayName: username,
    email: `${username}@example.com`,
    ...(options.verified === false ? {} : { emailVerificationTime: 1 }),
    ...(options.deleted ? { deletedAt: Date.now() } : {}),
  });
}

async function connect(ctx: MutationCtx, first: Id<'users'>, second: Id<'users'>) {
  const [userLowId, userHighId] =
    String(first) < String(second) ? [first, second] : [second, first];
  await ctx.db.insert('friendships', { userLowId, userHighId, createdAt: Date.now() });
}

describe('social discovery and relationship summaries', () => {
  it('suggests verified friends-of-friends and excludes existing connections and pending requests', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const actor = await createUser(ctx, 'actor');
      const firstFriend = await createUser(ctx, 'first_friend');
      const secondFriend = await createUser(ctx, 'second_friend');
      const candidate = await createUser(ctx, 'candidate');
      const outgoing = await createUser(ctx, 'outgoing');
      const incoming = await createUser(ctx, 'incoming');
      const direct = await createUser(ctx, 'direct');
      const unverified = await createUser(ctx, 'unverified', { verified: false });
      const deleted = await createUser(ctx, 'deleted', { deleted: true });
      await connect(ctx, actor, firstFriend);
      await connect(ctx, actor, secondFriend);
      await connect(ctx, actor, direct);
      await connect(ctx, firstFriend, candidate);
      await connect(ctx, secondFriend, candidate);
      await connect(ctx, firstFriend, outgoing);
      await connect(ctx, firstFriend, incoming);
      await connect(ctx, firstFriend, unverified);
      await connect(ctx, firstFriend, deleted);
      await ctx.db.insert('friendRequests', {
        requesterId: actor,
        recipientId: outgoing,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('friendRequests', {
        requesterId: incoming,
        recipientId: actor,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      });
      return { actor, candidate };
    });
    const actor = t.withIdentity({ subject: `${fixture.actor}|session` });

    const suggestions = await actor.query(api.social.queries.suggestions, {});

    expect(suggestions).toMatchObject([
      { id: fixture.candidate, username: 'candidate', mutualFriendCount: 2 },
    ]);
    expect(suggestions.map((row) => row.username)).not.toContain('direct');
    expect(suggestions.map((row) => row.username)).not.toContain('outgoing');
    expect(suggestions.map((row) => row.username)).not.toContain('incoming');
    expect(suggestions.map((row) => row.username)).not.toContain('unverified');
    expect(suggestions.map((row) => row.username)).not.toContain('deleted');
  });

  it('excludes candidates who disable discovery or friend requests from suggestions', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const alice = await createUser(ctx, 'alice');
      const bob = await createUser(ctx, 'bob');
      const hiddenBoth = await createUser(ctx, 'carol_hidden');
      const hiddenDiscovery = await createUser(ctx, 'erin_undiscoverable');
      const hiddenRequests = await createUser(ctx, 'frank_no_requests');
      const visibleDefault = await createUser(ctx, 'dave_public');
      const visibleExplicit = await createUser(ctx, 'grace_open');
      await connect(ctx, alice, bob);
      await connect(ctx, bob, hiddenBoth);
      await connect(ctx, bob, hiddenDiscovery);
      await connect(ctx, bob, hiddenRequests);
      await connect(ctx, bob, visibleDefault);
      await connect(ctx, bob, visibleExplicit);
      return {
        alice,
        hiddenBoth,
        hiddenDiscovery,
        hiddenRequests,
        visibleDefault,
        visibleExplicit,
      };
    });

    const alice = t.withIdentity({ subject: `${fixture.alice}|session` });
    const hiddenBoth = t.withIdentity({ subject: `${fixture.hiddenBoth}|session` });
    const hiddenDiscovery = t.withIdentity({ subject: `${fixture.hiddenDiscovery}|session` });
    const hiddenRequests = t.withIdentity({ subject: `${fixture.hiddenRequests}|session` });
    const visibleExplicit = t.withIdentity({ subject: `${fixture.visibleExplicit}|session` });

    await hiddenBoth.mutation(api.security.updatePrivacy, {
      discoverable: false,
      friendRequests: 'nobody',
    });
    await hiddenDiscovery.mutation(api.security.updatePrivacy, {
      discoverable: false,
      friendRequests: 'everyone',
    });
    await hiddenRequests.mutation(api.security.updatePrivacy, {
      discoverable: true,
      friendRequests: 'nobody',
    });
    await visibleExplicit.mutation(api.security.updatePrivacy, {
      discoverable: true,
      friendRequests: 'everyone',
    });

    const suggestions = await alice.query(api.social.queries.suggestions, {});

    expect(suggestions.map((row) => row.username)).toEqual(['dave_public', 'grace_open']);
    expect(suggestions.find((row) => row.id === fixture.hiddenBoth)).toBeUndefined();
    expect(suggestions.find((row) => row.id === fixture.hiddenDiscovery)).toBeUndefined();
    expect(suggestions.find((row) => row.id === fixture.hiddenRequests)).toBeUndefined();
  });

  it('fills suggestions with discoverable candidates even when top ranked candidates are hidden', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const now = Date.now();
      const alice = await createUser(ctx, 'alice_fill');
      const friendOne = await createUser(ctx, 'friend_one');
      const friendTwo = await createUser(ctx, 'friend_two');
      await connect(ctx, alice, friendOne);
      await connect(ctx, alice, friendTwo);

      for (let index = 0; index < 40; index++) {
        const hiddenUser = await createUser(ctx, `hidden_${String(index).padStart(2, '0')}`);
        await connect(ctx, friendOne, hiddenUser);
        await connect(ctx, friendTwo, hiddenUser);
        await ctx.db.insert('userSettings', {
          userId: hiddenUser,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: { enabled: false, fallback: 'device-pin' },
          updatedAt: now,
          ...(index % 2 === 0 ? { discoverable: false } : { friendRequests: 'nobody' }),
        });
      }

      for (let index = 0; index < 14; index++) {
        const visibleUser = await createUser(ctx, `visible_${String(index).padStart(2, '0')}`);
        await connect(ctx, friendOne, visibleUser);
      }

      return { alice };
    });

    const alice = t.withIdentity({ subject: `${fixture.alice}|session` });
    const suggestions = await alice.query(api.social.queries.suggestions, {});

    expect(suggestions).toHaveLength(12);
    expect(suggestions.every((row) => row.username?.startsWith('visible_'))).toBe(true);
    expect(suggestions.every((row) => row.mutualFriendCount === 1)).toBe(true);
  });

  it('returns only mutual friends and groups shared by the viewer and profile', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const viewer = await createUser(ctx, 'viewer');
      const person = await createUser(ctx, 'person');
      const mutual = await createUser(ctx, 'mutual');
      const unrelated = await createUser(ctx, 'unrelated');
      await connect(ctx, viewer, mutual);
      await connect(ctx, person, mutual);
      const sharedGroup = await ctx.db.insert('groups', {
        ownerId: viewer,
        name: 'Shared trip',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      const privateGroup = await ctx.db.insert('groups', {
        ownerId: viewer,
        name: 'Viewer only',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedGroup,
        userId: viewer,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedGroup,
        userId: person,
        role: 'member',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: sharedGroup,
        userId: mutual,
        role: 'member',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: privateGroup,
        userId: viewer,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId: privateGroup,
        userId: unrelated,
        role: 'member',
        joinedAt: 1,
      });
      return { viewer, person, sharedGroup };
    });
    const viewer = t.withIdentity({ subject: `${fixture.viewer}|session` });

    const relation = await viewer.query(api.social.queries.relationship, {
      userId: fixture.person,
    });

    expect(relation).toMatchObject({
      profile: { username: 'person', displayName: 'person' },
      status: 'none',
      mutualFriends: [{ username: 'mutual' }],
      sharedGroups: [{ id: fixture.sharedGroup, name: 'Shared trip', memberCount: 3 }],
    });
    expect(relation && 'email' in relation.profile).toBe(false);
  });

  it('distinguishes incoming and outgoing requests and does not reveal relationship state when signed out', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const viewer = await createUser(ctx, 'viewer');
      const incoming = await createUser(ctx, 'incoming');
      const outgoing = await createUser(ctx, 'outgoing');
      await ctx.db.insert('friendRequests', {
        requesterId: incoming,
        recipientId: viewer,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('friendRequests', {
        requesterId: viewer,
        recipientId: outgoing,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      });
      return { viewer, incoming, outgoing };
    });
    const viewer = t.withIdentity({ subject: `${fixture.viewer}|session` });

    const [incoming, outgoing, anonymous] = await Promise.all([
      viewer.query(api.social.queries.relationship, { userId: fixture.incoming }),
      viewer.query(api.social.queries.relationship, { userId: fixture.outgoing }),
      t.query(api.social.queries.relationship, { userId: fixture.incoming }),
    ]);

    expect(incoming?.status).toBe('incoming');
    expect(
      incoming && 'incomingRequestId' in incoming ? incoming.incomingRequestId : undefined,
    ).toBeDefined();
    expect(outgoing?.status).toBe('outgoing');
    expect(
      outgoing && 'outgoingRequestId' in outgoing ? outgoing.outgoingRequestId : undefined,
    ).toBeDefined();
    expect(anonymous?.status).toBe('unknown');
    expect(anonymous?.mutualFriends).toEqual([]);
  });
  it('includes avatar URLs in social request and people search profiles', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const viewer = await createUser(ctx, 'viewer');
      const profile = await createUser(ctx, 'profile');
      const avatarUrl = 'https://images.example.test/profile.png';
      await ctx.db.patch(profile, { image: avatarUrl });
      await ctx.db.insert('friendRequests', {
        requesterId: viewer,
        recipientId: profile,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      });
      return { viewer, profile, avatarUrl };
    });
    const viewer = t.withIdentity({ subject: `${fixture.viewer}|session` });

    const [requests, results] = await Promise.all([
      viewer.query(api.social.queries.requests, {}),
      viewer.query(api.users.queries.search, { query: 'profile' }),
    ]);

    expect(requests.outgoing).toMatchObject([
      { user: { id: fixture.profile, avatarUrl: fixture.avatarUrl } },
    ]);
    expect(results).toMatchObject([{ id: fixture.profile, avatarUrl: fixture.avatarUrl }]);
    expect(results[0]).not.toHaveProperty('image');
  });
  it('bounds username prefix search and excludes the viewer and deleted profiles', async () => {
    const t = convexTest(schema, modules);
    const viewerId = await t.run(async (ctx) => {
      const viewer = await createUser(ctx, 'match_viewer');
      await createUser(ctx, 'match_00', { deleted: true });
      await createUser(ctx, 'unrelated');
      for (let i = 0; i < 25; i++) {
        await createUser(ctx, `match_${String(i + 1).padStart(2, '0')}`);
      }
      return viewer;
    });
    const viewer = t.withIdentity({ subject: `${viewerId}|session` });
    const results = await viewer.query(api.users.queries.searchGroupProfiles, {
      query: ' @MATCH_',
      paginationOpts: { numItems: 100, cursor: null },
    });

    expect(results.page).toHaveLength(20);
    expect(results.page.map((person) => person.username)).toEqual(
      Array.from({ length: 20 }, (_, i) => `match_${String(i + 1).padStart(2, '0')}`),
    );
    expect(
      (
        await viewer.query(api.users.queries.searchGroupProfiles, {
          query: 'm',
          paginationOpts: { numItems: 100, cursor: null },
        })
      ).page,
    ).toEqual([]);
    expect(
      (
        await t.query(api.users.queries.searchGroupProfiles, {
          query: 'match',
          paginationOpts: { numItems: 100, cursor: null },
        })
      ).page,
    ).toEqual([]);
  });

  it('bounds people search to 20 sorted matches, normalizes @ prefixes, excludes caller and deleted users, and returns exact profile fields', async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const viewer = await createUser(ctx, 'match_viewer');
      await createUser(ctx, 'match_00', { deleted: true });
      await createUser(ctx, 'unrelated');
      const featured = await ctx.db.insert('users', {
        username: 'match_01',
        displayName: 'Featured Match',
        email: 'match_01@example.com',
        emailVerificationTime: 1,
        gender: 'female',
        avatarId: 'avatar_01',
        image: 'https://images.example.test/match_01.png',
      });
      for (let i = 2; i <= 25; i++) {
        await createUser(ctx, `match_${String(i).padStart(2, '0')}`);
      }
      return { viewer, featured };
    });
    const viewer = t.withIdentity({ subject: `${fixture.viewer}|session` });

    const results = await viewer.query(api.users.queries.search, { query: '  @MATCH_  ' });

    expect(results).toHaveLength(20);
    expect(results.map((person) => person.username)).toEqual(
      Array.from({ length: 20 }, (_, i) => `match_${String(i + 1).padStart(2, '0')}`),
    );
    expect(results[0]).toEqual({
      id: fixture.featured,
      displayName: 'Featured Match',
      username: 'match_01',
      gender: 'female',
      avatarId: 'avatar_01',
      avatarUrl: 'https://images.example.test/match_01.png',
    });
    expect(Object.keys(results[0]!).sort()).toEqual([
      'avatarId',
      'avatarUrl',
      'displayName',
      'gender',
      'id',
      'username',
    ]);
    expect(results.some((person) => person.username === 'match_viewer')).toBe(false);
    expect(results.some((person) => person.username === 'match_00')).toBe(false);
    expect(await viewer.query(api.users.queries.search, { query: '   @@@  ' })).toEqual([]);
    expect(await t.query(api.users.queries.search, { query: 'match_' })).toEqual([]);
  });
});
