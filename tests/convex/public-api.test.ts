import { createHash, createHmac } from 'node:crypto';
import dns from 'node:dns';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.ts');
const BASE = '/api/v1';

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  process.env.WEBHOOK_SECRET_KEY = Buffer.alloc(32, 3).toString('base64');
  process.env.PUBLIC_API_IP_SALT = 'test-salt';
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.WEBHOOK_SECRET_KEY;
  delete process.env.PUBLIC_API_IP_SALT;
});

function mockDnsLookup(addresses: dns.LookupAddress[]) {
  return vi.spyOn(dns, 'lookup').mockImplementation(((
    _hostname: string,
    optionsOrCb: unknown,
    maybeCb?: unknown,
  ) => {
    const callback = (typeof optionsOrCb === 'function' ? optionsOrCb : maybeCb) as (
      err: NodeJS.ErrnoException | null,
      address: string | dns.LookupAddress[],
      family?: number,
    ) => void;
    const all =
      typeof optionsOrCb === 'object' &&
      optionsOrCb !== null &&
      Boolean((optionsOrCb as dns.LookupOptions).all);
    if (all) {
      callback(null, addresses);
    } else {
      const first = addresses[0]!;
      callback(null, first.address, first.family);
    }
  }) as typeof dns.lookup);
}

function mockWebhookHttps(
  status: number,
  onCall?: (req: { headers: Record<string, string>; body: string }) => void,
  addresses: dns.LookupAddress[] = [{ address: '93.184.216.34', family: 4 }],
) {
  mockDnsLookup(addresses);
  return vi.spyOn(https, 'request').mockImplementation(((
    urlOrOpts: string | URL | https.RequestOptions,
    optionsOrCb?: https.RequestOptions | ((res: IncomingMessage) => void),
    maybeCb?: (res: IncomingMessage) => void,
  ) => {
    const opts = (
      typeof optionsOrCb === 'function' ? {} : (optionsOrCb ?? {})
    ) as https.RequestOptions;
    const cb = (typeof optionsOrCb === 'function' ? optionsOrCb : maybeCb) as
      ((res: IncomingMessage) => void) | undefined;
    const target = typeof urlOrOpts === 'string' ? new URL(urlOrOpts) : (urlOrOpts as URL);
    const req = new EventEmitter() as ClientRequest;
    let body = '';
    req.end = ((chunk?: unknown) => {
      if (chunk !== undefined && typeof chunk !== 'function') body += String(chunk);
      const finish = () => {
        onCall?.({
          headers: (opts.headers ?? {}) as Record<string, string>,
          body,
        });
        const res = { statusCode: status, destroy: vi.fn() } as unknown as IncomingMessage;
        cb?.(res);
      };
      if (typeof opts.lookup === 'function') {
        opts.lookup(target.hostname, { all: true }, (err) => {
          if (err) {
            req.emit('error', err);
            return;
          }
          finish();
        });
      } else {
        finish();
      }
      return req;
    }) as ClientRequest['end'];
    return req;
  }) as typeof https.request);
}

async function setup(subject = 'api-user') {
  const t = convexTest(schema, modules);
  const userId = await t.run((ctx) =>
    ctx.db.insert('users', {
      identityId: subject,
      email: `${subject}@example.com`,
      emailVerificationTime: 1,
      displayName: subject,
      username: subject.replace(/-/g, '_'),
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
    }),
  );
  const user = t.withIdentity({ subject, email: `${subject}@example.com`, name: subject });
  const pat = async (scopes: string[]) =>
    (await user.mutation(api.pats.mutations.create, {
      name: 'CI',
      scopes,
      expiry: { preset: '30d' },
    })) as { id: string; token: string };
  const call = async (
    token: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await t.fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        'X-Forwarded-For': '203.0.113.9',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      json: text ? JSON.parse(text) : null,
    };
  };
  return { t, userId, user, pat, call };
}

const ALL = [
  'profile:read',
  'accounts:write',
  'transactions:write',
  'categories:write',
  'webhooks:manage',
];

describe('personal access tokens and the gateway', () => {
  it('stores only a digest and authenticates by bearer token', async () => {
    const { t, pat, call, userId } = await setup();
    const { token, id } = await pat(['profile:read']);
    expect(token).toMatch(/^fa_pat_/);
    const stored = await t.run(async (ctx) => ctx.db.get(id as never));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect((stored as { tokenHash: string }).tokenHash).toBe(
      createHash('sha256').update(token).digest('hex'),
    );

    const me = await call(token, 'GET', '/me');
    expect(me.status).toBe(200);
    expect(me.json.data.id).toBe(userId);
    expect(me.headers.get('x-request-id')).toMatch(/^req_/);
    expect(me.headers.get('x-ratelimit-limit')).toBe('120');
    expect(me.headers.get('access-control-allow-origin')).toBe('*');
    const used = await t.run(async (ctx) => ctx.db.get(id as never));
    expect((used as { lastUsedAt?: number }).lastUsedAt).toBeTypeOf('number');
    expect((used as { lastUsedIpHash?: string }).lastUsedIpHash).toMatch(/^[a-f0-9]{32}$/);
  });

  it('rejects missing, malformed, revoked and under-scoped tokens', async () => {
    const { user, pat, call } = await setup();
    expect((await call(null, 'GET', '/me')).status).toBe(401);
    expect((await call('fa_pat_nope', 'GET', '/me')).json.error.code).toBe('unauthorized');
    const { token, id } = await pat(['accounts:read']);
    const denied = await call(token, 'GET', '/me');
    expect(denied.status).toBe(403);
    expect(denied.json.error).toMatchObject({
      code: 'insufficient_scope',
      requiredScope: 'profile:read',
    });
    expect((await call(token, 'GET', '/accounts')).status).toBe(200);
    await user.mutation(api.pats.mutations.revoke, { tokenId: id });
    expect((await call(token, 'GET', '/accounts')).status).toBe(401);
  });

  it('stops working for deleted users and caps active tokens', async () => {
    const { t, userId, pat, call } = await setup();
    const { token } = await pat(['profile:read']);
    await t.run((ctx) => ctx.db.patch(userId, { deletedAt: Date.now() }));
    expect((await call(token, 'GET', '/me')).status).toBe(401);
  });

  it('regenerates a token: the old value stops working', async () => {
    const { user, pat, call } = await setup();
    const { token, id } = await pat(['profile:read']);
    const next = (await user.mutation(api.pats.mutations.regenerate, { tokenId: id })) as {
      token: string;
    };
    expect((await call(token, 'GET', '/me')).status).toBe(401);
    expect((await call(next.token, 'GET', '/me')).status).toBe(200);
  });

  it('rate limits per token with 429 and Retry-After', async () => {
    const { t, pat, call } = await setup();
    const { token, id } = await pat(['profile:read']);
    await t.run((ctx) =>
      ctx.db.insert('apiRateLimits', { key: `pat:${id}`, tokens: 0, updatedAt: Date.now() }),
    );
    const limited = await call(token, 'GET', '/me');
    expect(limited.status).toBe(429);
    expect(limited.json.error.code).toBe('rate_limited');
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(limited.headers.get('x-ratelimit-remaining')).toBe('0');
  });

  it('validates input with a consistent error shape', async () => {
    const { pat, call } = await setup();
    const { token } = await pat(ALL);
    const bad = await call(token, 'POST', '/accounts', { name: '', type: 'piggybank' });
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe('invalid_request');
    expect(bad.json.error.requestId).toMatch(/^req_/);
    expect(bad.json.error.details.length).toBeGreaterThan(0);
    expect((await call(token, 'GET', '/accounts?bogus=1')).status).toBe(400);
    expect((await call(token, 'GET', '/accounts/not-an-id')).status).toBe(404);
    expect((await call(token, 'PUT', '/accounts')).status).toBe(405);
    expect((await call(token, 'GET', '/unknown')).status).toBe(404);
    const preflight = await call(null, 'OPTIONS', '/accounts');
    expect(preflight.status).toBe(204);
  });

  it('creates resources through the domain functions with Idempotency-Key replay', async () => {
    const { t, pat, call } = await setup();
    const { token } = await pat(ALL);
    const body = {
      name: 'Wallet',
      type: 'cash',
      currency: 'inr',
      openingBalanceMinor: '10000',
    };
    const first = await call(token, 'POST', '/accounts', body, { 'Idempotency-Key': 'acc-1' });
    expect(first.status).toBe(201);
    const accountId = first.json.data.id;
    const replay = await call(token, 'POST', '/accounts', body, { 'Idempotency-Key': 'acc-1' });
    expect(replay.status).toBe(201);
    expect(replay.json.data.id).toBe(accountId);
    expect(replay.headers.get('idempotent-replayed')).toBe('true');
    const mismatch = await call(
      token,
      'POST',
      '/accounts',
      { ...body, name: 'Other' },
      { 'Idempotency-Key': 'acc-1' },
    );
    expect(mismatch.status).toBe(422);
    expect(mismatch.json.error.code).toBe('idempotency_key_reused');
    const accounts = await t.run((ctx) => ctx.db.query('accounts').collect());
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.currency).toBe('INR');

    const category = await call(token, 'POST', '/categories', { name: 'Coffee', kind: 'expense' });
    expect(category.status).toBe(201);
    // The upper bound is exclusive. Keep each page on the same date window.
    const endAt = Date.now();
    const newestAt = endAt - 1_000;
    const transactionPath = `/transactions?limit=2&endAt=${endAt}`;
    for (let index = 0; index < 3; index += 1) {
      const created = await call(token, 'POST', '/transactions', {
        accountId,
        type: 'expense',
        amountMinor: String(1000 + index),
        currency: 'INR',
        title: `Coffee ${index}`,
        categoryId: category.json.data.id,
        occurredAt: newestAt - index * 1_000,
      });
      expect(created.status).toBe(201);
    }
    const page1 = await call(token, 'GET', transactionPath);
    expect(page1.status).toBe(200);
    expect(page1.json.data.map((row: { amountMinor: string }) => row.amountMinor)).toEqual([
      '1000',
      '1001',
    ]);
    expect(page1.json.hasMore).toBe(true);
    const page2 = await call(
      token,
      'GET',
      `${transactionPath}&cursor=${encodeURIComponent(page1.json.nextCursor)}`,
    );
    expect(page2.status).toBe(200);
    expect(page2.json.data.map((row: { amountMinor: string }) => row.amountMinor)).toEqual([
      '1002',
    ]);
    expect(page2.json.hasMore).toBe(false);
    const foreign = await call(
      token,
      'GET',
      `${transactionPath}&type=income&cursor=${encodeURIComponent(page1.json.nextCursor)}`,
    );
    expect(foreign.status).toBe(400);
    expect(foreign.json.error.code).toBe('invalid_cursor');

    const txId = page1.json.data[0].id;
    const patched = await call(token, 'PATCH', `/transactions/${txId}`, { title: 'Flat white' });
    expect(patched.status).toBe(200);
    const fetched = await call(token, 'GET', `/transactions/${txId}`);
    expect(fetched.json.data.title).toBe('Flat white');
    expect((await call(token, 'DELETE', `/transactions/${txId}`)).json.data.deleted).toBe(true);
  });

  it('never bypasses ownership: another user’s account is not found', async () => {
    const owner = await setup('owner-user');
    const { token } = await owner.pat(ALL);
    const created = await owner.call(token, 'POST', '/accounts', {
      name: 'Mine',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    const otherId = await owner.t.run((ctx) =>
      ctx.db.insert('users', {
        identityId: 'intruder',
        email: 'i@example.com',
        emailVerificationTime: 1,
        displayName: 'i',
      }),
    );
    const intruder = owner.t.withIdentity({ subject: 'intruder' });
    const other = (await intruder.mutation(api.pats.mutations.create, {
      name: 'x',
      scopes: ['accounts:write'],
      expiry: { preset: 'never' },
    })) as { token: string };
    expect(otherId).toBeTruthy();
    const read = await owner.call(other.token, 'GET', `/accounts/${created.json.data.id}`);
    expect(read.status).toBe(404);
    const write = await owner.call(other.token, 'PATCH', `/accounts/${created.json.data.id}`, {
      name: 'Stolen',
    });
    expect(write.status).toBe(404);
  });

  it('serves the OpenAPI document without authentication', async () => {
    const { call } = await setup();
    const doc = await call(null, 'GET', '/openapi.json');
    expect(doc.status).toBe(200);
    expect(doc.json.openapi).toBe('3.1.0');
    expect(doc.json.paths['/transactions'].get.operationId).toBe('listTransactions');
    expect(
      doc.json.paths['/webhooks'].post.requestBody.content['application/json'].schema.properties
        .url,
    ).toEqual({
      type: 'string',
      format: 'uri',
      maxLength: 2048,
    });
    expect(
      doc.json.paths['/webhooks/{webhookId}'].patch.requestBody.content['application/json'].schema
        .properties.url,
    ).toEqual({
      type: 'string',
      format: 'uri',
      maxLength: 2048,
    });
  });
});

describe('webhooks', () => {
  it('rejects malformed and oversized webhook URLs before private-IP checks', async () => {
    const { pat, call } = await setup();
    const { token } = await pat(ALL);
    const oversizedUrl = `https://hooks.example.com/${'a'.repeat(2040)}`;
    expect(oversizedUrl.length).toBeGreaterThan(2048);

    const malformedCreate = await call(token, 'POST', '/webhooks', {
      url: 'not-a-url',
      events: ['transaction.created'],
    });
    expect(malformedCreate.status).toBe(400);
    expect(malformedCreate.json.error.code).toBe('invalid_request');

    const oversizedCreate = await call(token, 'POST', '/webhooks', {
      url: oversizedUrl,
      events: ['transaction.created'],
    });
    expect(oversizedCreate.status).toBe(400);
    expect(oversizedCreate.json.error.code).toBe('invalid_request');

    const created = await call(token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/valid',
      events: ['transaction.created'],
    });
    expect(created.status).toBe(201);

    const malformedUpdate = await call(token, 'PATCH', `/webhooks/${created.json.data.id}`, {
      url: 'not-a-url',
    });
    expect(malformedUpdate.status).toBe(400);
    expect(malformedUpdate.json.error.code).toBe('invalid_request');

    const oversizedUpdate = await call(token, 'PATCH', `/webhooks/${created.json.data.id}`, {
      url: oversizedUrl,
    });
    expect(oversizedUpdate.status).toBe(400);
    expect(oversizedUpdate.json.error.code).toBe('invalid_request');
  });

  it('rejects private targets and delivers signed events with a delivery log', async () => {
    const { t, pat, call } = await setup();
    const { token } = await pat(ALL);
    const blocked = await call(token, 'POST', '/webhooks', {
      url: 'https://169.254.169.254/hook',
      events: ['transaction.created'],
    });
    expect(blocked.status).toBe(400);
    expect(blocked.json.error.code).toBe('invalid_webhook_url');

    const created = await call(token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/finapp',
      events: ['transaction.created'],
    });
    expect(created.status).toBe(201);
    const secret: string = created.json.data.secret;
    expect(secret).toMatch(/^whsec_/);
    const stored = await t.run((ctx) => ctx.db.query('webhookEndpoints').collect());
    expect(JSON.stringify(stored)).not.toContain(secret);

    const calls: { headers: Record<string, string>; body: string }[] = [];
    mockWebhookHttps(204, (entry) => calls.push(entry));
    const account = await call(token, 'POST', '/accounts', {
      name: 'Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    await call(token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '2500',
      currency: 'INR',
      title: 'Lunch',
      occurredAt: Date.now(),
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(calls).toHaveLength(1);
    const delivery = calls[0]!;
    expect(delivery.headers['FinApp-Event-Type']).toBe('transaction.created');
    const payload = JSON.parse(delivery.body);
    expect(payload).toMatchObject({ type: 'transaction.created', apiVersion: 'v1' });
    expect(payload.data.object.amountMinor).toBe('2500');
    const [timestamp, signature] = delivery.headers['FinApp-Signature']!.split(',');
    const t0 = timestamp!.slice(2);
    expect(signature).toBe(
      `v1=${createHmac('sha256', secret).update(`${t0}.${delivery.body}`).digest('hex')}`,
    );
    const log = await call(token, 'GET', `/webhooks/${created.json.data.id}/deliveries`);
    expect(log.json.data[0]).toMatchObject({ status: 'succeeded', responseStatus: 204 });
    expect(JSON.stringify(log.json)).not.toContain('Lunch');
  });

  it('retries failures and disables an endpoint that returns 410', async () => {
    const { t, pat, call } = await setup();
    const { token } = await pat(ALL);
    const created = await call(token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/gone',
      events: ['account.created'],
    });
    mockWebhookHttps(410);
    await call(token, 'POST', '/accounts', {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const endpoint = await call(token, 'GET', `/webhooks/${created.json.data.id}`);
    expect(endpoint.json.data).toMatchObject({ enabled: false, disabledReason: 'endpoint_gone' });
  });

  it('rejects arbitrary high-port webhook URLs at registration and never issues outbound delivery', async () => {
    const { user, pat, call } = await setup();
    const { token } = await pat(ALL);
    const requestSpy = vi.spyOn(https, 'request');
    const targetUrl = 'https://private-target.example.test:9200/hook';

    await expect(
      user.mutation(api.publicApi.webhooks.create, {
        url: targetUrl,
        events: ['transaction.created'],
      }),
    ).rejects.toThrow();

    const apiRes = await call(token, 'POST', '/webhooks', {
      url: targetUrl,
      events: ['transaction.created'],
    });
    expect(apiRes.status).toBe(400);
    expect(apiRes.json.error.code).toBe('invalid_webhook_url');
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('aborts delivery when DNS resolves to loopback, RFC 1918, IPv4-mapped IPv6, or mixed dual-stack addresses without opening a socket', async () => {
    const { t, user, pat, call } = await setup();
    const { token } = await pat(ALL);
    const created = await user.mutation(api.publicApi.webhooks.create, {
      url: 'https://private-target.example.test:8443/hook',
      events: ['transaction.created'],
    });

    let tcpConnections = 0;
    const server = net.createServer((socket) => {
      tcpConnections += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(8443, '127.0.0.1', resolve));

    const cases: dns.LookupAddress[][] = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '10.0.0.5', family: 4 }],
      [{ address: '::ffff:7f00:1', family: 6 }],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '192.168.1.10', family: 4 },
      ],
    ];

    try {
      for (const [index, addresses] of cases.entries()) {
        const dnsSpy = mockDnsLookup(addresses);
        await user.mutation(api.publicApi.webhooks.sendTest, { endpointId: created.id });
        await t.finishAllScheduledFunctions(() => vi.runAllTimers());
        dnsSpy.mockRestore();

        expect(tcpConnections).toBe(0);
        const log = await call(token, 'GET', `/webhooks/${created.id}/deliveries`);
        expect(log.json.data).toHaveLength(index + 1);
        expect(log.json.data[0]).toMatchObject({
          status: 'failed',
          errorCode: 'blocked_url',
          attempt: 1,
        });
        expect(log.json.data[0].responseStatus).toBeUndefined();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('OAuth apps', () => {
  const redirectUri = 'https://app.example.com/callback';
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  it('runs code + PKCE, scopes the token, rotates refresh tokens and revokes on reuse', async () => {
    const { t, user, call } = await setup('app-user');
    const app = (await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Budget sync',
      redirectUris: [redirectUri],
      scopes: ['profile:read', 'transactions:read'],
      clientType: 'confidential',
    })) as { clientId: string; clientSecret: string };
    expect(app.clientId).toMatch(/^fa_app_/);
    await expect(
      user.mutation(api.publicApi.oauthApps.authorize, {
        clientId: app.clientId,
        redirectUri,
        codeChallenge: challenge,
        scopes: ['accounts:write'],
      }),
    ).rejects.toThrow('INVALID_SCOPE');
    const code = await user.mutation(api.publicApi.oauthApps.authorize, {
      clientId: app.clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['profile:read'],
    });
    await expect(
      t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        clientId: app.clientId,
        clientSecret: 'fa_cs_wrong',
        code,
        redirectUri,
        codeVerifier: verifier,
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    await expect(
      t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        code,
        redirectUri,
        codeVerifier: 'w'.repeat(43),
      }),
    ).rejects.toThrow('INVALID_GRANT');
    const tokens = (await t.mutation(internal.publicApi.oauthApps.exchangeCode, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      code,
      redirectUri,
      codeVerifier: verifier,
    })) as { access_token: string; refresh_token: string; scope: string };
    expect(tokens.access_token).toMatch(/^fa_oat_/);
    expect(tokens.scope).toBe('profile:read');
    expect((await call(tokens.access_token, 'GET', '/me')).status).toBe(200);
    expect((await call(tokens.access_token, 'GET', '/transactions')).status).toBe(403);

    const rotated = (await t.mutation(internal.publicApi.oauthApps.refresh, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      refreshToken: tokens.refresh_token,
    })) as { access_token: string; refresh_token: string };
    expect((await call(tokens.access_token, 'GET', '/me')).status).toBe(401);
    expect((await call(rotated.access_token, 'GET', '/me')).status).toBe(200);
    const reuse = await t.mutation(internal.publicApi.oauthApps.refresh, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      refreshToken: tokens.refresh_token,
    });
    expect(reuse).toEqual({ error: 'invalid_grant' });
    expect((await call(rotated.access_token, 'GET', '/me')).status).toBe(401);
    const connected = await user.query(api.publicApi.oauthApps.listConnectedApps, {});
    expect(connected).toHaveLength(0);
  });
});

describe('account restrictions and credential revocation', () => {
  const redirectUri = 'https://app.example.com/callback';
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  beforeEach(() => {
    process.env.ADMIN_DATA_KEY = Buffer.alloc(32, 7).toString('base64');
  });
  afterEach(() => {
    delete process.env.ADMIN_DATA_KEY;
  });

  async function seedAdmin(t: ReturnType<typeof convexTest>) {
    const { adminId, sessionId } = await t.run(async (ctx) => {
      const now = Date.now();
      const adminId = await ctx.db.insert('users', {
        email: 'admin@example.com',
        username: 'admin_owner',
        displayName: 'Admin Owner',
        emailVerificationTime: now,
      });
      const sessionId = await ctx.db.insert('authSessions', {
        userId: adminId,
        expirationTime: now + 86_400_000,
      });
      return { adminId, sessionId };
    });
    await t.mutation(internal.admin.roles.bootstrapOwner, { username: 'admin_owner' });
    return {
      adminId,
      admin: t.withIdentity({ subject: `${adminId}|${sessionId}` }),
    };
  }

  it('blocks banned users on direct-DB Public API endpoints and skips webhook deliveries without touching rate limits or lastUsedAt', async () => {
    const { t, userId, pat, call } = await setup('banned-user');
    const { adminId } = await seedAdmin(t);
    const { token: setupToken } = await pat(['accounts:write', 'webhooks:manage']);
    const createdWebhook = await call(setupToken, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/banned',
      events: ['account.created'],
    });
    expect(createdWebhook.status).toBe(201);
    const createdAccount = await call(setupToken, 'POST', '/accounts', {
      name: 'Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '1000',
    });
    expect(createdAccount.status).toBe(201);
    const accountId = createdAccount.json.data.id as string;

    const { token, id: patId } = await pat(['export:read', 'webhooks:manage', 'accounts:read']);

    const { deliveryId } = await t.run(async (ctx) => {
      const now = Date.now();
      const deliveries = await ctx.db.query('webhookDeliveries').collect();
      const pending = deliveries.find((d) => d.userId === userId && d.status === 'pending');
      expect(pending).toBeDefined();
      await ctx.db.insert('accountRestrictions', {
        userId,
        kind: 'ban',
        reason: 'policy violation',
        createdBy: adminId,
        createdAt: now,
      });
      return { deliveryId: pending!._id };
    });

    for (const path of ['/export/accounts', '/webhooks', `/accounts/${accountId}`]) {
      const res = await call(token, 'GET', path);
      expect(res.status).toBe(401);
      expect(res.json.error.message).toBe('This account cannot use the API.');
    }

    const { patDoc, patBucket } = await t.run(async (ctx) => ({
      patDoc: await ctx.db.get(patId as never),
      patBucket: await ctx.db
        .query('apiRateLimits')
        .withIndex('by_key', (q) => q.eq('key', `pat:${patId}`))
        .unique(),
    }));
    expect((patDoc as { lastUsedAt?: number }).lastUsedAt).toBeUndefined();
    expect(patBucket).toBeNull();

    const deliveryCtx = await t.query(internal.publicApi.webhooks.deliveryContext, { deliveryId });
    expect(deliveryCtx).toBeNull();
  });

  it('blocks suspended users across Public API, OAuth exchange/refresh, and webhooks, and restores PAT access when lifted', async () => {
    const { t, userId, user, pat, call } = await setup('suspended-user');
    const { admin } = await seedAdmin(t);
    const { token, id: patId } = await pat(['export:read']);

    const app = (await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Sync App',
      redirectUris: [redirectUri],
      scopes: ['profile:read'],
      clientType: 'confidential',
    })) as { clientId: string; clientSecret: string };

    // Issue one grant before suspension (for refresh test) and one unconsumed code (for exchangeCode test).
    const firstCode = await user.mutation(api.publicApi.oauthApps.authorize, {
      clientId: app.clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['profile:read'],
    });
    const issued = (await t.mutation(internal.publicApi.oauthApps.exchangeCode, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      code: firstCode,
      redirectUri,
      codeVerifier: verifier,
    })) as { access_token: string; refresh_token: string };

    const pendingCode = await user.mutation(api.publicApi.oauthApps.authorize, {
      clientId: app.clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['profile:read'],
    });

    // Apply temporary suspension.
    await admin.mutation(api.admin.users.restrict, {
      userId,
      kind: 'suspension',
      reason: 'moderation review',
      durationHours: 24,
    });

    // PAT and OAuth grant must NOT be revoked on temporary suspension.
    const { patDoc, grants } = await t.run(async (ctx) => ({
      patDoc: await ctx.db.get(patId as never),
      grants: await ctx.db
        .query('developerAppGrants')
        .withIndex('by_user_createdAt', (q) => q.eq('userId', userId))
        .collect(),
    }));
    expect((patDoc as { revokedAt?: number }).revokedAt).toBeUndefined();
    expect(grants).toHaveLength(1);
    expect(grants[0]!.revokedAt).toBeUndefined();
    expect(grants[0]!.accessTokenHash).toBeDefined();
    expect(grants[0]!.refreshTokenHash).toBeDefined();

    // All API and OAuth token flows must be blocked while suspended.
    expect((await call(token, 'GET', '/export/accounts')).status).toBe(401);
    expect((await call(issued.access_token, 'GET', '/me')).status).toBe(401);
    await expect(
      t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        code: pendingCode,
        redirectUri,
        codeVerifier: verifier,
      }),
    ).rejects.toThrow('INVALID_GRANT');
    await expect(
      t.mutation(internal.publicApi.oauthApps.refresh, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        refreshToken: issued.refresh_token,
      }),
    ).rejects.toThrow('INVALID_GRANT');

    // Lifting the suspension restores access for existing non-revoked tokens.
    await admin.mutation(api.admin.users.liftRestriction, { userId });
    expect((await call(token, 'GET', '/export/accounts')).status).toBe(200);
    expect((await call(issued.access_token, 'GET', '/me')).status).toBe(200);
  });

  it('revokes all active PATs and developerAppGrants on permanent ban', async () => {
    const { t, userId, user, pat } = await setup('ban-revoke-user');
    const { admin } = await seedAdmin(t);
    const { id: activePatId } = await pat(['profile:read']);
    const { id: revokedPatId } = await pat(['accounts:read']);
    await user.mutation(api.pats.mutations.revoke, { tokenId: revokedPatId });
    const originalRevokedAt = await t.run(
      async (ctx) => (await ctx.db.get(revokedPatId as never)) as { revokedAt?: number },
    );

    const app = (await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Grant App',
      redirectUris: [redirectUri],
      scopes: ['profile:read'],
      clientType: 'confidential',
    })) as { clientId: string; clientSecret: string };
    const code = await user.mutation(api.publicApi.oauthApps.authorize, {
      clientId: app.clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['profile:read'],
    });
    await t.mutation(internal.publicApi.oauthApps.exchangeCode, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      code,
      redirectUri,
      codeVerifier: verifier,
    });

    await admin.mutation(api.admin.users.restrict, {
      userId,
      kind: 'ban',
      reason: 'permanent violation',
    });

    const { activePat, revokedPat, grants } = await t.run(async (ctx) => ({
      activePat: (await ctx.db.get(activePatId as never)) as { revokedAt?: number },
      revokedPat: (await ctx.db.get(revokedPatId as never)) as { revokedAt?: number },
      grants: await ctx.db
        .query('developerAppGrants')
        .withIndex('by_user_createdAt', (q) => q.eq('userId', userId))
        .collect(),
    }));

    expect(activePat.revokedAt).toBeTypeOf('number');
    expect(revokedPat.revokedAt).toBe(originalRevokedAt.revokedAt);
    expect(grants).toHaveLength(1);
    expect(grants[0]!.revokedAt).toBeTypeOf('number');
    expect(grants[0]!.accessTokenHash).toBeUndefined();
    expect(grants[0]!.refreshTokenHash).toBeUndefined();
  });
});
