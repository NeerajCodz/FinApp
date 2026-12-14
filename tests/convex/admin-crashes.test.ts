import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { CRASH_POLICY } from '../../convex/admin/crashes';
import {
  cleanBreadcrumbs,
  detectSkew,
  fingerprint,
  isApiMismatch,
  normalizeMessage,
  parseStack,
  scrubStack,
  scrubText,
  stripRoute,
} from '../../convex/admin/crashDomain';
import { createCrashReporter, describeError } from '../../convex/shared/crashReporter';
import { BACKEND_INFO } from '../../convex/shared/version';

const modules = import.meta.glob('../../convex/**/*.ts');

const V8_STACK = `TypeError: Cannot read properties of undefined (reading 'map')
    at GroupList (https://fin.example/_next/static/chunks/app/(finance)/groups/page-3f2a1c9e.js:12:345)
    at renderWithHooks (https://fin.example/_next/static/chunks/node_modules/react-dom/cjs/react-dom.js:1:2)
    at loadGroups (https://fin.example/_next/static/chunks/app/(finance)/groups/page-3f2a1c9e.js:40:10)`;

describe('scrubbing', () => {
  it('removes emails, amounts, long numbers, ids and quoted values', () => {
    const scrubbed = scrubText(
      'Failed to save "Dinner at Marios" for sam@example.com: ₹1,250.50 and 12.99 (ref 99887766, id k57abcdefghijklmnopqrstuvwx)',
    );
    expect(scrubbed).not.toMatch(/Marios|sam@example|1,250|12\.99|99887766|k57abc/);
    expect(scrubbed).toContain('<email>');
    expect(scrubbed).toContain('<amount>');
    expect(scrubbed).toContain('"<str>"');
  });

  it('keeps versions, code identifiers and Convex function paths', () => {
    expect(scrubText("Could not find public function for 'admin/crashes:report'")).toBe(
      "Could not find public function for 'admin/crashes:report'",
    );
    expect(scrubText("Cannot read properties of undefined (reading 'map')")).toContain("'map'");
    expect(scrubText('Client 1.11.2 talks to backend 1.10.1')).toBe(
      'Client 1.11.2 talks to backend 1.10.1',
    );
    expect(scrubText("Unknown category 'Groceries and rent'")).toContain("'<str>'");
  });

  it('caps sizes and keeps line numbers in stacks while scrubbing URLs', () => {
    expect(scrubText('x'.repeat(5000)).length).toBeLessThanOrEqual(500);
    const stack = scrubStack(
      `Error: bad value "4111 1111"\n    at save (https://fin.example/app.js?token=secret:10:20)`,
    );
    expect(stack).toContain('app.js');
    expect(stack).not.toContain('secret');
    expect(stack).not.toContain('4111');
  });

  it('strips ids and usernames from routes and keeps breadcrumbs to event kinds', () => {
    expect(stripRoute('/group/k57abc123def456ghi789/expenses?tab=2')).toBe('/group/:id/expenses');
    expect(stripRoute('/profile/@sam')).toBe('/profile/:user');
    expect(stripRoute('/transaction/123')).toBe('/transaction/:n');
    const crumbs = cleanBreadcrumbs([
      'nav:/group/k57abc123def456ghi789',
      'action:note "rent 500.00"',
      ...Array.from({ length: 30 }, (_, index) => `action:tap${index}`),
    ]);
    expect(crumbs).toHaveLength(20);
    expect(crumbs.join(' ')).not.toMatch(/rent|500/);
  });
});

describe('fingerprinting', () => {
  it('parses V8 and Gecko frames and normalizes bundle hashes', () => {
    const frames = parseStack(V8_STACK);
    expect(frames[0]).toMatchObject({
      fn: 'GroupList',
      file: 'app/(finance)/groups/page.js',
      line: 12,
    });
    expect(frames[1]!.inApp).toBe(false);
    expect(parseStack('save@http://x/main.js:3:4')[0]).toMatchObject({ fn: 'save', line: 3 });
  });

  it('groups the same bug across rebuilds and variable values', () => {
    const a = fingerprint({ name: 'TypeError', message: 'Item 42 not found', stack: V8_STACK });
    const b = fingerprint({
      name: 'TypeError',
      message: 'Item 7 not found',
      stack: V8_STACK.replace(/page-3f2a1c9e/g, 'page-77aa88bb').replace(/:12:345/, ':14:2'),
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(
      fingerprint({ name: 'RangeError', message: 'Item 42 not found', stack: V8_STACK }),
    ).not.toBe(a);
    expect(normalizeMessage('Timeout after 3000 ms at 0xdeadbeef')).toBe(
      'Timeout after <n> ms at <hex>',
    );
  });
});

describe('version skew', () => {
  const backend = {
    version: '1.10.1',
    apiVersion: 1,
    minimumMobileVersion: '1.10.0',
    minimumWebVersion: '1.10.0',
  };

  it('flags a client ahead of the backend (Android 1.11.2 against 1.10.1)', () => {
    expect(detectSkew({ platform: 'android', clientVersion: '1.11.2', backend })).toMatchObject({
      skew: true,
      kind: 'client-ahead',
    });
    expect(detectSkew({ platform: 'android', clientVersion: '1.10.3', backend }).skew).toBe(false);
  });

  it('flags clients below the minimum, API version drift and API-mismatch errors', () => {
    expect(detectSkew({ platform: 'web', clientVersion: '1.9.9', backend }).kind).toBe(
      'client-too-old',
    );
    expect(
      detectSkew({ platform: 'ios', clientVersion: '1.10.1', backend, clientApiVersion: 2 }).kind,
    ).toBe('api-version');
    expect(
      detectSkew({
        platform: 'android',
        clientVersion: '1.10.1',
        backend: null,
        message: "Could not find public function for 'trash:restore'",
      }).kind,
    ).toBe('api-mismatch');
    expect(isApiMismatch('ArgumentValidationError: Object contains extra field `x`')).toBe(true);
  });
});

describe('client reporter', () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      get: (key: string) => data.get(key) ?? null,
      set: (key: string, value: string) => void data.set(key, value),
      data,
    };
  }

  it('queues offline, flushes later, dedupes and rate-limits', async () => {
    const storage = memoryStorage();
    let now = 1_000_000;
    const reporter = createCrashReporter({
      storage,
      platform: 'web',
      appVersion: '1.12.0',
      now: () => now,
      environment: () => ({ route: '/group/k57abc123def456ghi789', online: false }),
    });
    reporter.breadcrumb('nav', '/group/k57abc123def456ghi789');
    const id = reporter.capture(new TypeError('boom sam@example.com'), { kind: 'global' });
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(reporter.capture(new TypeError('boom sam@example.com'), { kind: 'global' })).toBeNull();
    for (let index = 0; index < 10; index += 1) {
      now += 1000;
      reporter.capture(new Error(`other ${index}x`), { kind: 'manual' });
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    const queued = JSON.parse(storage.data.get('finapp.crash.queue.v1')!) as {
      message: string;
      route: string;
      breadcrumbs: string[];
    }[];
    expect(queued.length).toBe(5);
    expect(queued[0]!.message).toBe('boom <email>');
    expect(queued[0]!.route).toBe('/group/:id');
    expect(queued[0]!.breadcrumbs).toEqual(['nav:/group/:id']);
    const sent: unknown[] = [];
    reporter.setSender(async (payload) => void sent.push(payload));
    await reporter.flush();
    expect(sent).toHaveLength(5);
    expect(JSON.parse(storage.data.get('finapp.crash.queue.v1')!)).toEqual([]);
  });

  it('extracts Convex error codes and API mismatches', () => {
    expect(
      describeError({ name: 'ConvexError', message: 'x', data: { code: 'ACCOUNT_SUSPENDED' } })
        .convexCode,
    ).toBe('ACCOUNT_SUSPENDED');
    expect(describeError(new Error("Could not find public function for 'x:y'")).convexCode).toBe(
      'FUNCTION_NOT_FOUND',
    );
  });
});

describe('crash ingest', () => {
  const previousKey = process.env.ADMIN_DATA_KEY;
  beforeAll(() => {
    process.env.ADMIN_DATA_KEY = Buffer.alloc(32, 5).toString('base64');
  });
  afterAll(() => {
    if (previousKey === undefined) delete process.env.ADMIN_DATA_KEY;
    else process.env.ADMIN_DATA_KEY = previousKey;
  });

  const payload = (overrides: Record<string, unknown> = {}) => ({
    clientId: Math.random().toString(16).slice(2).padEnd(16, '0') + 'aaaaaaaaaaaaaaaa',
    installId: 'b'.repeat(32),
    kind: 'render',
    name: 'TypeError',
    message: "Cannot read properties of undefined (reading 'map')",
    stack: V8_STACK,
    platform: 'android',
    appVersion: '1.10.1',
    online: true,
    occurredAt: Date.now(),
    breadcrumbs: ['nav:/groups'],
    ...overrides,
  });

  it('groups, encrypts, alerts staff, tracks regressions and links tickets', async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', { username: 'owner', displayName: 'Owner' });
      const userId = await ctx.db.insert('users', { username: 'member', displayName: 'Member' });
      const exp = Date.now() + 86_400_000;
      return {
        ownerId,
        userId,
        ownerSession: await ctx.db.insert('authSessions', { userId: ownerId, expirationTime: exp }),
        userSession: await ctx.db.insert('authSessions', { userId, expirationTime: exp }),
      };
    });
    await t.mutation(internal.admin.roles.bootstrapOwner, { username: 'owner' });
    const owner = t.withIdentity({ subject: `${ids.ownerId}|${ids.ownerSession}` });
    const member = t.withIdentity({ subject: `${ids.userId}|${ids.userSession}` });

    const first = payload();
    await member.mutation(api.admin.crashes.report, first);
    await member.mutation(api.admin.crashes.report, payload());
    const groups = await t.run((ctx) => ctx.db.query('crashGroups').collect());
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 2, userCount: 1, status: 'new' });
    const report = await t.run((ctx) => ctx.db.query('crashReports').first());
    expect(report!.details).not.toContain('GroupList');
    expect(report!.installHash).not.toContain('bbbb');

    // New-group alert and notification for staff.
    expect((await owner.query(api.admin.crashes.alerts, {})).map((alert) => alert.kind)).toContain(
      'new',
    );
    await expect(member.query(api.admin.crashes.alerts, {})).rejects.toThrow(/ADMIN_FORBIDDEN/);

    // Resolved in 1.12.0: an old 1.11.0 client still crashing stays resolved; 1.12.0 regresses.
    const groupId = groups[0]!._id;
    await owner.mutation(api.admin.crashes.updateGroup, {
      groupId,
      status: 'resolved',
      resolvedInVersion: '1.12.0',
    });
    await member.mutation(api.admin.crashes.report, payload({ appVersion: '1.11.0' }));
    expect((await t.run((ctx) => ctx.db.get(groupId)))!.status).toBe('resolved');
    await member.mutation(api.admin.crashes.report, payload({ appVersion: '1.12.0' }));
    expect((await t.run((ctx) => ctx.db.get(groupId)))!.status).toBe('regressed');

    // Version skew against this backend raises a skew alert.
    const ahead = `${Number(BACKEND_INFO.version.split('.')[0]) + 1}.0.0`;
    await member.mutation(api.admin.crashes.report, payload({ appVersion: ahead }));
    const kinds = (await owner.query(api.admin.crashes.alerts, {})).map((alert) => alert.kind);
    expect(kinds).toEqual(expect.arrayContaining(['regression', 'skew']));

    // A ticket opened from the crash screen links to the group.
    const ticketId = await member.mutation(api.support.tickets.create, {
      category: 'bug',
      subject: 'App crashed',
      message: 'It crashed when opening groups.',
      crashClientId: first.clientId,
    });
    const detail = await owner.query(api.admin.crashes.groupDetail, { groupId });
    expect(detail!.tickets.map((ticket) => ticket.id)).toContain(ticketId);
    expect(detail!.sample!.frames[0]!.fn).toBe('GroupList');
  });

  it('rejects malformed reports and rate-limits per install', async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.admin.crashes.report, payload({ platform: 'toaster' })),
    ).rejects.toThrow(/CRASH_REJECTED/);
    await t.run(async (ctx) => {
      const { hashIdentifier } = await import('../../convex/admin/crypto');
      const installHash = await hashIdentifier(`install:${'b'.repeat(32)}`);
      const groupId = await ctx.db.insert('crashGroups', {
        fingerprint: 'x',
        name: 'E',
        title: 't',
        status: 'new',
        count: 0,
        userCount: 0,
        affectedUserIds: [],
        versions: [],
        platforms: [],
        lastVersion: '1.0.0',
        skewCount: 0,
        firstSeen: Date.now(),
        lastSeen: Date.now(),
      });
      for (let index = 0; index < 60; index += 1)
        await ctx.db.insert('crashReports', {
          groupId,
          clientId: `c${index}`,
          installHash,
          kind: 'manual',
          platform: 'web',
          appVersion: '1.0.0',
          backendVersion: '1.0.0',
          online: true,
          details: 'a1:x:y',
          occurredAt: Date.now(),
          receivedAt: Date.now(),
        });
    });
    expect(await t.mutation(api.admin.crashes.report, payload())).toMatchObject({
      accepted: false,
    });
  });

  it('caps unauthenticated callers rotating installId and clientId and bounds staff alerts', async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert('users', { username: 'owner', displayName: 'Owner' });
    });
    await t.mutation(internal.admin.roles.bootstrapOwner, { username: 'owner' });

    let accepted = 0;
    for (let i = 0; i < CRASH_POLICY.perInstallPerHour + 2; i += 1) {
      const hex = i.toString(16).padStart(16, '0');
      const res = await t.mutation(api.admin.crashes.report, {
        clientId: `cccc0000${hex}`,
        installId: `11110000${hex}`,
        kind: 'render',
        name: `VerifyError${i}`,
        message: `Synthetic verification marker ${i}`,
        platform: 'web',
        appVersion: '1.10.1',
        online: true,
        occurredAt: Date.now(),
        breadcrumbs: ['nav:/verify'],
      });
      if (res.accepted) accepted += 1;
    }

    const [reports, groups, alerts, notifications] = await t.run(async (ctx) => [
      await ctx.db.query('crashReports').collect(),
      await ctx.db.query('crashGroups').collect(),
      await ctx.db.query('crashAlerts').collect(),
      await ctx.db.query('notifications').collect(),
    ]);

    expect(accepted).toBe(CRASH_POLICY.unauthenticatedNewGroupsPerHour);
    expect(accepted).toBeLessThanOrEqual(CRASH_POLICY.unauthenticatedPerHour);
    expect(reports).toHaveLength(CRASH_POLICY.unauthenticatedNewGroupsPerHour);
    expect(groups).toHaveLength(CRASH_POLICY.unauthenticatedNewGroupsPerHour);
    expect(alerts.length).toBeLessThanOrEqual(CRASH_POLICY.alertsPerHour);
    expect(notifications.length).toBeLessThanOrEqual(CRASH_POLICY.alertsPerHour);
  });

  it('enforces unauthenticatedPerHour without starving authenticated users and prevents unauthenticated regression reopening', async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', { username: 'owner', displayName: 'Owner' });
      const userId = await ctx.db.insert('users', { username: 'member', displayName: 'Member' });
      const exp = Date.now() + 86_400_000;
      return {
        ownerId,
        userId,
        ownerSession: await ctx.db.insert('authSessions', { userId: ownerId, expirationTime: exp }),
        userSession: await ctx.db.insert('authSessions', { userId, expirationTime: exp }),
      };
    });
    await t.mutation(internal.admin.roles.bootstrapOwner, { username: 'owner' });
    const owner = t.withIdentity({ subject: `${ids.ownerId}|${ids.ownerSession}` });
    const member = t.withIdentity({ subject: `${ids.userId}|${ids.userSession}` });

    // Seed one existing resolved crash group via an authenticated report.
    await member.mutation(api.admin.crashes.report, payload({ appVersion: '1.10.1' }));
    const group = (await t.run((ctx) => ctx.db.query('crashGroups').first()))!;
    await owner.mutation(api.admin.crashes.updateGroup, {
      groupId: group._id,
      status: 'resolved',
      resolvedInVersion: '1.12.0',
    });

    // Unauthenticated callers rotating installId against the existing group hit unauthenticatedPerHour
    // and cannot reopen the resolved group as regressed.
    let unauthAccepted = 0;
    for (let i = 0; i < CRASH_POLICY.unauthenticatedPerHour + 5; i += 1) {
      const hex = i.toString(16).padStart(16, '0');
      const res = await t.mutation(
        api.admin.crashes.report,
        payload({
          clientId: `aaaa0000${hex}`,
          installId: `22220000${hex}`,
          appVersion: '1.12.0',
        }),
      );
      if (res.accepted) unauthAccepted += 1;
    }

    expect(unauthAccepted).toBe(CRASH_POLICY.unauthenticatedPerHour);
    expect((await t.run((ctx) => ctx.db.get(group._id)))!.status).toBe('resolved');

    // Authenticated user is NOT starved by the unauthenticated burst and CAN reopen the resolved group.
    const authRes = await member.mutation(
      api.admin.crashes.report,
      payload({
        clientId: `bbbb0000${'1'.padStart(16, '0')}`,
        installId: `33330000${'1'.padStart(16, '0')}`,
        appVersion: '1.12.0',
      }),
    );
    expect(authRes).toMatchObject({ accepted: true, duplicate: false });
    expect((await t.run((ctx) => ctx.db.get(group._id)))!.status).toBe('regressed');
  });

  it('caps authenticated users across rotated installIds and enforces global cap while keeping clientId dedupe', async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', { username: 'member', displayName: 'Member' });
      const otherId = await ctx.db.insert('users', { username: 'other', displayName: 'Other' });
      const exp = Date.now() + 86_400_000;
      return {
        userId,
        otherId,
        userSession: await ctx.db.insert('authSessions', { userId, expirationTime: exp }),
        otherSession: await ctx.db.insert('authSessions', { userId: otherId, expirationTime: exp }),
      };
    });
    const member = t.withIdentity({ subject: `${ids.userId}|${ids.userSession}` });
    const other = t.withIdentity({ subject: `${ids.otherId}|${ids.otherSession}` });

    // Seed perUserPerHour reports for `member` across distinct installHashes.
    const existingClientId = `dddd0000${'0'.padStart(16, '0')}`;
    await t.run(async (ctx) => {
      const now = Date.now();
      const groupId = await ctx.db.insert('crashGroups', {
        fingerprint: 'user-cap-fp',
        name: 'Error',
        title: 'user cap',
        status: 'new',
        count: CRASH_POLICY.perUserPerHour,
        userCount: 1,
        affectedUserIds: [ids.userId],
        versions: [],
        platforms: [],
        lastVersion: '1.10.1',
        skewCount: 0,
        firstSeen: now,
        lastSeen: now,
      });
      for (let i = 0; i < CRASH_POLICY.perUserPerHour; i += 1) {
        const hex = i.toString(16).padStart(16, '0');
        await ctx.db.insert('crashReports', {
          groupId,
          clientId: `dddd0000${hex}`,
          userId: ids.userId,
          installHash: `install-hash-${i}`,
          kind: 'manual',
          platform: 'web',
          appVersion: '1.10.1',
          backendVersion: '1.10.1',
          online: true,
          details: 'a1:x:y',
          occurredAt: now,
          receivedAt: now,
        });
      }
    });

    // Rotating installId does not bypass perUserPerHour for `member`.
    expect(
      await member.mutation(
        api.admin.crashes.report,
        payload({
          clientId: `eeee0000${'1'.padStart(16, '0')}`,
          installId: `99990000${'1'.padStart(16, '0')}`,
        }),
      ),
    ).toEqual({ accepted: false, duplicate: false });

    // Fill up to globalPerHour with other reports.
    await t.run(async (ctx) => {
      const now = Date.now();
      const group = (await ctx.db.query('crashGroups').first())!;
      const remaining = CRASH_POLICY.globalPerHour - CRASH_POLICY.perUserPerHour;
      for (let i = 0; i < remaining; i += 1) {
        await ctx.db.insert('crashReports', {
          groupId: group._id,
          clientId: `ffff0000${i.toString(16).padStart(16, '0')}`,
          installHash: `global-hash-${i}`,
          kind: 'manual',
          platform: 'web',
          appVersion: '1.10.1',
          backendVersion: '1.10.1',
          online: true,
          details: 'a1:x:y',
          occurredAt: now,
          receivedAt: now,
        });
      }
    });

    // Global cap blocks even a different authenticated user with a fresh installId.
    expect(
      await other.mutation(
        api.admin.crashes.report,
        payload({
          clientId: `eeee0000${'2'.padStart(16, '0')}`,
          installId: `88880000${'2'.padStart(16, '0')}`,
        }),
      ),
    ).toEqual({ accepted: false, duplicate: false });

    // Idempotent deduplication by clientId still works even when caps are full.
    expect(
      await member.mutation(api.admin.crashes.report, payload({ clientId: existingClientId })),
    ).toEqual({ accepted: true, duplicate: true });
  });

  it('caps hourly crashAlerts and staff notifications at alertsPerHour and bounds overview group reads', async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', { username: 'owner', displayName: 'Owner' });
      const userId = await ctx.db.insert('users', { username: 'member', displayName: 'Member' });
      const exp = Date.now() + 86_400_000;
      return {
        ownerId,
        userId,
        ownerSession: await ctx.db.insert('authSessions', { userId: ownerId, expirationTime: exp }),
        userSession: await ctx.db.insert('authSessions', { userId, expirationTime: exp }),
      };
    });
    await t.mutation(internal.admin.roles.bootstrapOwner, { username: 'owner' });
    const owner = t.withIdentity({ subject: `${ids.ownerId}|${ids.ownerSession}` });
    const member = t.withIdentity({ subject: `${ids.userId}|${ids.userSession}` });

    // Authenticated user creates more new crash groups than alertsPerHour.
    const totalNewGroups = CRASH_POLICY.alertsPerHour + 5;
    for (let i = 0; i < totalNewGroups; i += 1) {
      const hex = i.toString(16).padStart(16, '0');
      const res = await member.mutation(
        api.admin.crashes.report,
        payload({
          clientId: `abcd0000${hex}`,
          installId: `dcba0000${hex}`,
          name: `UniqueAuthError${i}`,
          message: `Unique auth error message ${i}`,
          stack: undefined,
        }),
      );
      expect(res.accepted).toBe(true);
    }

    const [alerts, notifications] = await t.run(async (ctx) => [
      await ctx.db.query('crashAlerts').collect(),
      await ctx.db.query('notifications').collect(),
    ]);
    expect(alerts).toHaveLength(CRASH_POLICY.alertsPerHour);
    expect(notifications).toHaveLength(CRASH_POLICY.alertsPerHour);

    // Seed beyond overviewMaxGroups and confirm overview stays bounded.
    await t.run(async (ctx) => {
      const now = Date.now();
      const extra = CRASH_POLICY.overviewMaxGroups - totalNewGroups + 5;
      for (let i = 0; i < extra; i += 1) {
        await ctx.db.insert('crashGroups', {
          fingerprint: `bulk-fp-${i}`,
          name: 'BulkError',
          title: `bulk ${i}`,
          status: 'resolved',
          count: 1,
          userCount: 0,
          affectedUserIds: [],
          versions: [],
          platforms: [],
          lastVersion: '1.10.1',
          skewCount: 0,
          firstSeen: now - 10_000,
          lastSeen: now - 10_000 - i,
        });
      }
    });

    const overview = await owner.query(api.admin.crashes.overview, { days: 14 });
    expect(overview.totals.groups).toBe(CRASH_POLICY.overviewMaxGroups);
  });
});
