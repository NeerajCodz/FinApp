import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { QueryCtx } from '../../convex/_generated/server';
import schema from '../../convex/schema';
import { search as searchUsersQuery } from '../../convex/users/queries';

const modules = import.meta.glob('../../convex/**/*.ts');

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const user = (email: string, username: string) =>
      ctx.db.insert('users', {
        email,
        username,
        displayName: username,
        emailVerificationTime: now,
      });
    const aliceId = await user('alice@example.com', 'alice');
    const bobId = await user('bob@example.com', 'bobby');
    const session = (userId: typeof aliceId) =>
      ctx.db.insert('authSessions', { userId, expirationTime: now + 86_400_000 });
    const laptop = await session(aliceId);
    const phone = await session(aliceId);
    const old = await ctx.db.insert('authSessions', { userId: aliceId, expirationTime: now - 1 });
    const bobSession = await session(bobId);
    await ctx.db.insert('authRefreshTokens', {
      sessionId: phone,
      expirationTime: now + 86_400_000,
    } as never);
    return { aliceId, bobId, laptop, phone, old, bobSession };
  });
  const alice = (session = ids.laptop) => t.withIdentity({ subject: `${ids.aliceId}|${session}` });
  const bob = t.withIdentity({ subject: `${ids.bobId}|${ids.bobSession}` });
  return { t, ids, alice, bob };
}

describe('privacy preferences', () => {
  it('defaults to open and saves partial changes', async () => {
    const { alice } = await fixture();
    expect(await alice().query(api.security.privacy, {})).toEqual({
      showActive: true,
      showLastSeen: true,
      discoverable: true,
      friendRequests: 'everyone',
      signInAlerts: true,
    });
    expect(
      await alice().mutation(api.security.updatePrivacy, {
        discoverable: false,
        showLastSeen: false,
      }),
    ).toMatchObject({ discoverable: false, showLastSeen: false, showActive: true });
    expect(await alice().query(api.security.privacy, {})).toEqual({
      showActive: true,
      showLastSeen: false,
      discoverable: false,
      friendRequests: 'everyone',
      signInAlerts: true,
    });
  });

  it('hides people who turned off discovery, except for their exact username', async () => {
    const { alice, bob } = await fixture();
    expect((await alice().query(api.users.queries.search, { query: 'bob' })).length).toBe(1);
    await bob.mutation(api.security.updatePrivacy, { discoverable: false });
    expect(await alice().query(api.users.queries.search, { query: 'bob' })).toEqual([]);
    expect((await alice().query(api.users.queries.search, { query: 'bobby' })).length).toBe(1);
  });

  it('continues people search past more than 20 hidden and deleted accounts and returns empty for suspended callers', async () => {
    const { t, ids, alice, bob } = await fixture();
    await bob.mutation(api.security.updatePrivacy, { discoverable: false });
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 25; index++) {
        const username = `bo_hidden_${String(index).padStart(2, '0')}`;
        const userId = await ctx.db.insert('users', {
          email: `${username}@example.com`,
          username,
          displayName: username,
          emailVerificationTime: now,
        });
        await ctx.db.insert('userSettings', {
          userId,
          currency: 'USD',
          timezone: 'UTC',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: {},
          updatedAt: now,
          discoverable: false,
        });
      }
      await ctx.db.insert('users', {
        email: 'bo_deleted@example.com',
        username: 'bo_deleted',
        displayName: 'Deleted User',
        emailVerificationTime: now,
        deletedAt: now,
      });
      await ctx.db.insert('users', {
        email: 'bo_visible@example.com',
        username: 'bo_visible',
        displayName: 'Visible User',
        emailVerificationTime: now,
      });
    });

    const results = await alice().query(api.users.queries.search, { query: 'bo' });
    expect(results.map((person) => person.username)).toEqual(['bo_visible']);

    await t.run(async (ctx) => {
      await ctx.db.insert('accountRestrictions', {
        userId: ids.aliceId,
        kind: 'suspension',
        reason: 'test-suspension',
        createdBy: ids.bobId,
        createdAt: Date.now(),
      });
    });
    expect(await alice().query(api.users.queries.search, { query: 'bo' })).toEqual([]);
  });

  it('uses the by_username index without full-table scans and batches privacyFor lookups in parallel', async () => {
    const { t, ids } = await fixture();
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 25; index++) {
        const username = `indexed_${String(index).padStart(2, '0')}`;
        const userId = await ctx.db.insert('users', {
          email: `${username}@example.com`,
          username,
          displayName: username,
          emailVerificationTime: now,
        });
        await ctx.db.insert('userSettings', {
          userId,
          currency: 'USD',
          timezone: 'UTC',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: {},
          updatedAt: now,
          discoverable: true,
        });
      }
      const hiddenExactId = await ctx.db.insert('users', {
        email: 'hidden_exact@example.com',
        username: 'hidden_exact',
        displayName: 'Hidden Exact',
        emailVerificationTime: now,
      });
      await ctx.db.insert('userSettings', {
        userId: hiddenExactId,
        currency: 'USD',
        timezone: 'UTC',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: {},
        appLockPreferences: {},
        updatedAt: now,
        discoverable: false,
      });
      for (let index = 0; index < 200; index++) {
        const username = `zzz_other_${String(index).padStart(3, '0')}`;
        await ctx.db.insert('users', {
          email: `${username}@example.com`,
          username,
          displayName: username,
          emailVerificationTime: now,
        });
      }
    });

    const runInstrumented = async (queryText: string) => {
      const metrics = {
        fullTableScans: 0,
        usersDocsRead: 0,
        userSettingsDocsRead: 0,
        privacyWaves: 0,
        inFlightPrivacy: 0,
        maxConcurrentPrivacy: 0,
      };
      const wrapQuery = (builder: object, table: string, indexed: boolean): object =>
        new Proxy(builder, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver) as unknown;
            if (prop === 'withIndex') {
              return (...args: unknown[]) =>
                wrapQuery((value as (...a: unknown[]) => object).apply(target, args), table, true);
            }
            if (prop === 'filter' || prop === 'order') {
              return (...args: unknown[]) =>
                wrapQuery(
                  (value as (...a: unknown[]) => object).apply(target, args),
                  table,
                  indexed,
                );
            }
            if (prop === 'collect') {
              return async (...args: unknown[]) => {
                if (!indexed && table === 'users') metrics.fullTableScans += 1;
                const rows = await (value as (...a: unknown[]) => Promise<unknown[]>).apply(
                  target,
                  args,
                );
                if (table === 'users') metrics.usersDocsRead += rows.length;
                if (table === 'userSettings') metrics.userSettingsDocsRead += rows.length;
                return rows;
              };
            }
            if (prop === 'unique' || prop === 'first') {
              return async (...args: unknown[]) => {
                const isPrivacy = table === 'userSettings';
                if (isPrivacy) {
                  if (metrics.inFlightPrivacy === 0) metrics.privacyWaves += 1;
                  metrics.inFlightPrivacy += 1;
                  metrics.maxConcurrentPrivacy = Math.max(
                    metrics.maxConcurrentPrivacy,
                    metrics.inFlightPrivacy,
                  );
                }
                try {
                  const row = await (value as (...a: unknown[]) => Promise<unknown>).apply(
                    target,
                    args,
                  );
                  if (row) {
                    if (table === 'users') metrics.usersDocsRead += 1;
                    if (table === 'userSettings') metrics.userSettingsDocsRead += 1;
                  }
                  return row;
                } finally {
                  if (isPrivacy) metrics.inFlightPrivacy -= 1;
                }
              };
            }
            if (prop === Symbol.asyncIterator) {
              return () => {
                if (!indexed && table === 'users') metrics.fullTableScans += 1;
                const iter = (value as () => AsyncIterator<unknown>).apply(target);
                return {
                  async next() {
                    const step = await iter.next();
                    if (!step.done && table === 'users') metrics.usersDocsRead += 1;
                    return step;
                  },
                  return: iter.return ? () => iter.return!() : undefined,
                };
              };
            }
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });

      const handler = (
        searchUsersQuery as unknown as {
          _handler: (
            ctx: QueryCtx,
            args: { query: string },
          ) => Promise<Array<{ username?: string }>>;
        }
      )._handler;

      const results = await t
        .withIdentity({ subject: `${ids.aliceId}|${ids.laptop}` })
        .run(async (ctx) => {
          const wrappedDb = new Proxy(ctx.db, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver) as unknown;
              if (prop === 'query') {
                return (table: string) =>
                  wrapQuery((value as (t: string) => object).call(target, table), table, false);
              }
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
          return handler({ ...ctx, db: wrappedDb } as unknown as QueryCtx, { query: queryText });
        });

      return { results, metrics };
    };

    const prefixRun = await runInstrumented('indexed_');
    expect(prefixRun.results).toHaveLength(20);
    expect(prefixRun.metrics.fullTableScans).toBe(0);
    expect(prefixRun.metrics.usersDocsRead).toBe(20);
    expect(prefixRun.metrics.userSettingsDocsRead).toBe(20);
    expect(prefixRun.metrics.privacyWaves).toBe(1);
    expect(prefixRun.metrics.maxConcurrentPrivacy).toBe(20);

    const exactRun = await runInstrumented('hidden_exact');
    expect(exactRun.results.map((person) => person.username)).toEqual(['hidden_exact']);
    expect(exactRun.metrics.fullTableScans).toBe(0);
    expect(exactRun.metrics.usersDocsRead).toBe(1);
    expect(exactRun.metrics.userSettingsDocsRead).toBe(0);
    expect(exactRun.metrics.privacyWaves).toBe(0);
  });
  it('applies discoverability to group profile suggestions but allows an exact username', async () => {
    const { alice, bob } = await fixture();
    await bob.mutation(api.security.updatePrivacy, { discoverable: false });
    expect(
      (
        await alice().query(api.users.queries.searchGroupProfiles, {
          query: 'bo',
          paginationOpts: { numItems: 100, cursor: null },
        })
      ).page,
    ).toEqual([]);
    expect(
      (
        await alice().query(api.users.queries.searchGroupProfiles, {
          query: 'bobby',
          paginationOpts: { numItems: 100, cursor: null },
        })
      ).page.map((user) => user.username),
    ).toEqual(['bobby']);
  });

  it('continues group-profile search beyond 1,000 hidden users', async () => {
    const { t, alice, bob } = await fixture();
    await bob.mutation(api.security.updatePrivacy, { discoverable: false });
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 1_050; index++) {
        const username = `bobby_${String(index).padStart(4, '0')}`;
        const userId = await ctx.db.insert('users', {
          email: `${username}@example.com`,
          username,
          displayName: username,
          emailVerificationTime: now,
        });
        await ctx.db.insert('userSettings', {
          userId,
          currency: 'USD',
          timezone: 'UTC',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: {},
          updatedAt: now,
          discoverable: false,
        });
      }
      await ctx.db.insert('users', {
        email: 'bozz@example.com',
        username: 'bozz',
        displayName: 'bozz',
        emailVerificationTime: now,
      });
    });
    const viewer = alice();
    const found: string[] = [];
    let cursor: string | null = null;
    let isDone = false;
    while (!isDone) {
      const result: {
        page: Array<{ username?: string }>;
        continueCursor: string;
        isDone: boolean;
      } = await viewer.query(api.users.queries.searchGroupProfiles, {
        query: 'bo',
        paginationOpts: { numItems: 100, cursor },
      });
      found.push(...result.page.map((user) => user.username ?? ''));
      cursor = result.continueCursor;
      isDone = result.isDone;
    }
    expect(found).toEqual(['bozz']);
  });

  it('enforces discoverability in mcp.searchPeople on prefix queries while allowing exact username lookups', async () => {
    const { t, bob } = await fixture();
    const { privateId, privateSession } = await t.run(async (ctx) => {
      const now = Date.now();
      const privateId = await ctx.db.insert('users', {
        email: 'alice_private@example.com',
        username: 'alice_private',
        displayName: 'Alice Private',
        emailVerificationTime: now,
      });
      await ctx.db.insert('users', {
        email: 'alpha_public@example.com',
        username: 'alpha_public',
        displayName: 'Alpha Public',
        emailVerificationTime: now,
      });
      const privateSession = await ctx.db.insert('authSessions', {
        userId: privateId,
        expirationTime: now + 86_400_000,
      });
      return { privateId, privateSession };
    });

    const alicePrivate = t.withIdentity({ subject: `${privateId}|${privateSession}` });
    await alicePrivate.mutation(api.security.updatePrivacy, { discoverable: false });

    const prefixResults = await bob.query(api.mcp.searchPeople, { query: 'al' });
    expect(prefixResults.map((person) => person.username)).toEqual(['alice', 'alpha_public']);

    const exactResults = await bob.query(api.mcp.searchPeople, { query: 'alice_private' });
    expect(exactResults.map((person) => person.username)).toEqual(['alice_private']);
  });

  it('continues mcp.searchPeople past more than 20 hidden accounts to return discoverable matches', async () => {
    const { t, alice, bob } = await fixture();
    await bob.mutation(api.security.updatePrivacy, { discoverable: false });
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let index = 0; index < 30; index++) {
        const username = `bo_hidden_${String(index).padStart(2, '0')}`;
        const userId = await ctx.db.insert('users', {
          email: `${username}@example.com`,
          username,
          displayName: username,
          emailVerificationTime: now,
        });
        await ctx.db.insert('userSettings', {
          userId,
          currency: 'USD',
          timezone: 'UTC',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: {},
          updatedAt: now,
          discoverable: false,
        });
      }
      await ctx.db.insert('users', {
        email: 'bo_deleted@example.com',
        username: 'bo_deleted',
        displayName: 'Deleted User',
        emailVerificationTime: now,
        deletedAt: now,
      });
      await ctx.db.insert('users', {
        email: 'bo_visible@example.com',
        username: 'bo_visible',
        displayName: 'Visible User',
        emailVerificationTime: now,
      });
    });

    const results = await alice().query(api.mcp.searchPeople, { query: 'bo' });
    expect(results.map((person) => person.username)).toEqual(['bo_visible']);
  });

  it('refuses friend requests when they are turned off', async () => {
    const { ids, alice, bob } = await fixture();
    await bob.mutation(api.security.updatePrivacy, { friendRequests: 'nobody' });
    await expect(
      alice().mutation(api.social.mutations.sendRequest, { recipientId: ids.bobId }),
    ).rejects.toThrow('FRIEND_REQUESTS_OFF');
  });
});

describe('devices', () => {
  it('alerts for a later sign-in after the prior session expires, but not the first sign-in', async () => {
    const { t } = await fixture();
    const first = await t.run(async (ctx) => {
      const now = Date.now();
      const userId = await ctx.db.insert('users', {
        email: 'first-login@example.com',
        username: 'first_login',
        emailVerificationTime: now,
      });
      const sessionId = await ctx.db.insert('authSessions', {
        userId,
        expirationTime: now + 86_400_000,
      });
      return { userId, sessionId };
    });
    const asSession = (sessionId: typeof first.sessionId) =>
      t.withIdentity({ subject: `${first.userId}|${sessionId}` });

    await asSession(first.sessionId).mutation(api.security.touchSession, {
      platform: 'ios',
      label: 'Safari on iPhone',
    });
    expect(
      await t.run(async (ctx) =>
        (await ctx.db.query('notifications').collect()).filter(
          (row) => row.recipientId === first.userId,
        ),
      ),
    ).toEqual([]);

    const nextSession = await t.run(async (ctx) => {
      await ctx.db.patch(first.sessionId, { expirationTime: Date.now() - 1 });
      await ctx.db.delete(first.sessionId);
      return ctx.db.insert('authSessions', {
        userId: first.userId,
        expirationTime: Date.now() + 86_400_000,
      });
    });
    await asSession(nextSession).mutation(api.security.touchSession, {
      platform: 'web',
      label: 'Chrome on Windows',
    });
    await asSession(nextSession).mutation(api.security.touchSession, {
      platform: 'web',
      label: 'Chrome on Windows',
    });

    const alerts = await t.run(async (ctx) =>
      (await ctx.db.query('notifications').collect()).filter(
        (row) => row.recipientId === first.userId,
      ),
    );
    expect(alerts.map((row) => row.title)).toEqual(['New sign-in to your account']);
    expect(alerts[0]?.body).toContain('Chrome on Windows signed in.');
  });

  it('alerts when another active session has no device record yet', async () => {
    const { t, ids, alice } = await fixture();
    await alice(ids.phone).mutation(api.security.touchSession, {
      platform: 'android',
      label: 'Pixel 8',
    });
    const alerts = await t.run(async (ctx) =>
      (await ctx.db.query('notifications').collect()).filter(
        (row) => row.recipientId === ids.aliceId,
      ),
    );
    expect(alerts.map((row) => row.title)).toEqual(['New sign-in to your account']);
    expect(alerts[0]?.body).toContain('Pixel 8 signed in.');
  });

  it('lists active sessions with labels, marks this one, and alerts on a new device', async () => {
    const { t, ids, alice } = await fixture();
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert('sessionDevices', {
        sessionId: ids.laptop,
        userId: ids.aliceId,
        platform: 'web',
        label: 'Chrome on Windows',
        createdAt: now,
        lastSeenAt: now,
      });
    });
    await alice(ids.laptop).mutation(api.security.touchSession, {
      platform: 'web',
      label: 'Chrome on Windows',
    });
    await alice(ids.phone).mutation(api.security.touchSession, {
      platform: 'android',
      label: 'Pixel 8',
    });
    const sessions = await alice(ids.laptop).query(api.security.sessions, {});
    expect(sessions.map((row) => [row.label, row.platform, row.current])).toEqual([
      ['Chrome on Windows', 'web', true],
      ['Pixel 8', 'android', false],
    ]);
    const alerts = await t.run(async (ctx) =>
      (await ctx.db.query('notifications').collect()).filter(
        (row) => row.recipientId === ids.aliceId,
      ),
    );
    expect(alerts.map((row) => [row.type, row.title])).toEqual([
      ['security', 'New sign-in to your account'],
    ]);
    expect(alerts.some((row) => row.body.startsWith('Pixel 8 signed in.'))).toBe(true);
  });

  it('signs out one device or every other device, never the current one', async () => {
    const { t, ids, alice, bob } = await fixture();
    await expect(
      alice().mutation(api.security.signOutSession, { sessionId: ids.laptop }),
    ).rejects.toThrow('CURRENT_SESSION');
    await expect(
      bob.mutation(api.security.signOutSession, { sessionId: ids.phone }),
    ).rejects.toThrow('SESSION_NOT_FOUND');
    await alice().mutation(api.security.signOutSession, { sessionId: ids.phone });
    expect(await t.run((ctx) => ctx.db.get(ids.phone))).toBeNull();
    expect(await t.run((ctx) => ctx.db.query('authRefreshTokens').collect())).toEqual([]);

    expect(await alice().mutation(api.security.signOutOtherSessions, {})).toBe(1); // the expired one
    expect((await alice().query(api.security.sessions, {})).map((row) => row.id)).toEqual([
      ids.laptop,
    ]);
    expect(await t.run((ctx) => ctx.db.get(ids.bobSession))).not.toBeNull();
  });
});

describe('account deletion request', () => {
  it('records and cancels a request, notifying the user each time', async () => {
    const { t, alice } = await fixture();
    const at = await alice().mutation(api.security.requestDeletion, {});
    expect(at).toEqual(expect.any(Number));
    expect(await alice().query(api.security.privacy, {})).toMatchObject({
      deletionRequestedAt: at,
    });
    await alice().mutation(api.security.requestDeletion, { cancel: true });
    expect(await alice().query(api.security.privacy, {})).not.toHaveProperty('deletionRequestedAt');
    const notifications = await t.run((ctx) => ctx.db.query('notifications').collect());
    expect(notifications.map((row) => row.title)).toEqual([
      'Account deletion requested',
      'Account deletion cancelled',
    ]);
    expect(notifications.map((row) => row.entityType)).toEqual([
      'accountDeletion',
      'accountDeletion',
    ]);
  });
});
