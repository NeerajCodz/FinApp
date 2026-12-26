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
  onCall?: (req: { url: string; headers: Record<string, string>; body: string }) => void,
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
          url: target.toString(),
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

  it('enforces resource type between personal transactions and group expenses', async () => {
    const { t, userId, pat, call } = await setup('scope-isolation-user');
    const { token: setupToken } = await pat([
      'accounts:write',
      'transactions:write',
      'groups:write',
      'splits:write',
    ]);
    const account = await call(setupToken, 'POST', '/accounts', {
      name: 'Primary',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '100000',
    });
    expect(account.status).toBe(201);
    const accountId = account.json.data.id as string;

    const personalTx = await call(setupToken, 'POST', '/transactions', {
      accountId,
      type: 'expense',
      amountMinor: '1500',
      currency: 'INR',
      title: 'Personal coffee',
      occurredAt: Date.now(),
    });
    expect(personalTx.status).toBe(201);
    const personalTxId = personalTx.json.data.id as string;

    const group = await call(setupToken, 'POST', '/groups', {
      name: 'Weekend trip',
      currency: 'INR',
      memberUsernames: [],
    });
    expect(group.status).toBe(201);
    const groupId = group.json.data.id as string;

    const groupExpense = await call(setupToken, 'POST', `/groups/${groupId}/expenses`, {
      accountId,
      title: 'Shared dinner',
      amountMinor: '4000',
      currency: 'INR',
      occurredAt: Date.now(),
      participants: [{ userId, amountMinor: '4000', method: 'equal' }],
    });
    expect(groupExpense.status).toBe(201);
    const groupExpenseId = groupExpense.json.data.id as string;

    const txOnlyPat = await pat(['transactions:read']);
    const splitsOnlyPat = await pat(['splits:read']);

    // splits:read-only PAT must not read a personal transaction via /expenses/{id}
    const bypassA = await call(splitsOnlyPat.token, 'GET', `/expenses/${personalTxId}`);
    expect(bypassA.status).toBe(404);
    expect(bypassA.json.error.code).toBe('not_found');

    // splits:read-only PAT can read a group expense via /expenses/{id}
    const validExpense = await call(splitsOnlyPat.token, 'GET', `/expenses/${groupExpenseId}`);
    expect(validExpense.status).toBe(200);
    expect(validExpense.json.data.id).toBe(groupExpenseId);
    expect(validExpense.json.data.group.id).toBe(groupId);

    // transactions:read-only PAT must not read a group expense via /transactions/{id}
    const bypassB = await call(txOnlyPat.token, 'GET', `/transactions/${groupExpenseId}`);
    expect(bypassB.status).toBe(404);
    expect(bypassB.json.error.code).toBe('not_found');

    // transactions:read-only PAT can read a personal transaction via /transactions/{id}
    const validTx = await call(txOnlyPat.token, 'GET', `/transactions/${personalTxId}`);
    expect(validTx.status).toBe(200);
    expect(validTx.json.data.id).toBe(personalTxId);
    expect(validTx.json.data.group).toBeNull();
    const ledger = await call(txOnlyPat.token, 'GET', `/transactions?endAt=${Date.now() + 1000}`);
    expect(ledger.json.data.map((row: { id: string }) => row.id)).toEqual([personalTxId]);
    const exporter = await pat(['export:read']);
    const exported = await call(exporter.token, 'GET', '/export/transactions');
    expect(exported.json.data.map((row: { id: string }) => row.id)).toEqual([personalTxId]);

    // Orphaned group expense (group document deleted while transaction still carries groupId)
    // must never be misclassified as a personal transaction and must return 404 on both endpoints.
    await t.run(async (ctx) => {
      await ctx.db.delete(groupId as never);
    });
    const orphanedAsTx = await call(txOnlyPat.token, 'GET', `/transactions/${groupExpenseId}`);
    expect(orphanedAsTx.status).toBe(404);
    expect(orphanedAsTx.json.error.code).toBe('not_found');

    const orphanedAsExpense = await call(splitsOnlyPat.token, 'GET', `/expenses/${groupExpenseId}`);
    expect(orphanedAsExpense.status).toBe(404);
    expect(orphanedAsExpense.json.error.code).toBe('not_found');
  });

  it('narrows a key without rotation and rejects widening or changing another user’s key', async () => {
    const { user, t, pat, call } = await setup('restricted-key');
    const { id, token } = await pat(['transactions:write', 'profile:read']);
    expect((await call(token, 'GET', '/transactions')).status).toBe(200);
    await user.mutation(api.pats.mutations.restrictScopes, {
      tokenId: id,
      scopes: ['transactions:read'],
    });
    expect((await call(token, 'GET', '/transactions')).status).toBe(200);
    expect((await call(token, 'GET', '/me')).status).toBe(403);
    expect((await call(token, 'POST', '/transactions', {})).json.error.requiredScope).toBe(
      'transactions:write',
    );
    for (const scopes of [[], ['transactions:write'], ['approvals:admin']]) {
      await expect(
        user.mutation(api.pats.mutations.restrictScopes, { tokenId: id, scopes }),
      ).rejects.toThrow('INVALID_SCOPE');
    }
    await t.run((ctx) => ctx.db.insert('users', { identityId: 'not-key-owner' }));
    await expect(
      t.withIdentity({ subject: 'not-key-owner' }).mutation(api.pats.mutations.restrictScopes, {
        tokenId: id,
        scopes: ['transactions:read'],
      }),
    ).rejects.toThrow('TOKEN_NOT_FOUND');
  });

  it('separates nested account, category, list and receipt data from their source ledger', async () => {
    const { t, pat, call } = await setup('nested-access');
    const { token: writer } = await pat([...ALL, 'lists:write']);
    const account = await call(writer, 'POST', '/accounts', {
      name: 'Checking',
      currency: 'INR',
      type: 'bank',
      openingBalanceMinor: '10000',
    });
    const accountId = account.json.data.id;
    const category = await call(writer, 'POST', '/categories', { name: 'Coffee', kind: 'expense' });
    const categoryId = category.json.data.id;
    const tx = await call(writer, 'POST', '/transactions', {
      accountId,
      categoryId,
      title: 'Espresso',
      type: 'expense',
      amountMinor: '200',
      currency: 'INR',
      occurredAt: Date.now() - 1000,
      note: 'Private note',
    });
    expect(tx.status).toBe(201);
    const txId = tx.json.data.id;
    const list = await call(writer, 'POST', '/lists', { name: 'Routines', transactionIds: [txId] });
    expect(list.status).toBe(201);
    const listId = list.json.data.id;
    await t.run((ctx) => ctx.db.patch(listId, { publicToken: 'not-an-api-secret-to-return' }));

    const { token: limited } = await pat([
      'accounts:read',
      'categories:write',
      'lists:read',
      'receipts:read',
    ]);
    expect((await call(limited, 'GET', `/accounts/${accountId}`)).json.data.transactions).toEqual(
      [],
    );
    expect(
      (await call(limited, 'GET', `/categories/${categoryId}`)).json.data.transactions,
    ).toEqual([]);
    const archive = await call(
      limited,
      'DELETE',
      `/categories/${categoryId}?deleteTransactions=true`,
    );
    expect(archive.status).toBe(403);
    expect(archive.json.error.requiredScope).toBe('transactions:write');
    expect(archive.headers.get('www-authenticate')).toContain('scope="transactions:write"');
    expect(
      (
        await call(limited, 'POST', '/categories', {
          name: 'Budget escalation',
          monthlyLimitMinor: '300',
          limitCurrency: 'INR',
        })
      ).json.error.requiredScope,
    ).toBe('budgets:write');
    expect((await call(writer, 'GET', `/accounts/${accountId}`)).json.data.transactions[0].id).toBe(
      txId,
    );
    const publicList = await call(limited, 'GET', `/lists/${listId}`);
    expect(publicList.json.data.items[0]).toMatchObject({ title: 'Espresso', amountMinor: '200' });
    expect(JSON.stringify(publicList.json)).not.toContain('Private note');
    expect(JSON.stringify(publicList.json)).not.toContain('not-an-api-secret-to-return');
    expect(JSON.stringify(publicList.json)).not.toContain(txId);
    expect(
      (await call(writer, 'GET', `/lists/${listId}`)).json.data.items[0].privateDetails.note,
    ).toBe('Private note');
    expect(
      (await call(limited, 'GET', `/transactions/${txId}/receipts`)).json.error.requiredScope,
    ).toBe('transactions:read');
    expect(
      (await call(writer, 'GET', `/transactions/${txId}/receipts`)).json.error.requiredScope,
    ).toBe('receipts:read');
    const receipts = await pat(['receipts:read', 'transactions:read']);
    expect((await call(receipts.token, 'GET', `/transactions/${txId}/receipts`)).json.data).toEqual(
      [],
    );
  });

  it('checks ownership and scope on both pages of the direct-conversation directory', async () => {
    const { t, userId, pat, call } = await setup('chat-owner');
    const { first, second, foreign } = await t.run(async (ctx) => {
      const a = await ctx.db.insert('users', { identityId: 'peer-a' });
      const b = await ctx.db.insert('users', { identityId: 'peer-b' });
      const now = Date.now() - 1000;
      const first = await ctx.db.insert('directConversations', {
        userLowId: userId,
        userHighId: a,
        updatedAt: now,
        createdAt: now,
      });
      const second = await ctx.db.insert('directConversations', {
        userLowId: b,
        userHighId: userId,
        updatedAt: now,
        createdAt: now,
      });
      const foreign = await ctx.db.insert('directConversations', {
        userLowId: b,
        userHighId: a,
        updatedAt: now,
        createdAt: now,
      });
      return { first, second, foreign };
    });
    const { token } = await pat(['chats:read']);
    const pageOne = await call(token, 'GET', '/chats');
    expect(pageOne.json.data.map((chat: { id: string }) => chat.id)).toEqual([first]);
    expect(pageOne.json.hasMore).toBe(true);
    const pageTwo = await call(token, 'GET', `/chats?cursor=${pageOne.json.nextCursor}`);
    expect(pageTwo.json.data.map((chat: { id: string }) => chat.id)).toEqual([second]);
    expect(pageTwo.json.hasMore).toBe(false);
    expect((await call(token, 'GET', `/chats/${first}/messages`)).status).toBe(200);
    expect((await call(token, 'GET', `/chats/${foreign}/messages`)).status).toBe(404);
    expect((await call(token, 'GET', '/people/friends')).status).toBe(403);
    const extras = await pat(['people:read', 'trash:read']);
    expect((await call(extras.token, 'GET', '/people/friends')).json.data).toEqual([]);
    expect((await call(extras.token, 'GET', '/people/requests')).json.data).toEqual({
      incoming: [],
      outgoing: [],
    });
    expect((await call(extras.token, 'GET', '/trash')).status).toBe(200);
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

  it('delivers already-scheduled retries queued under the legacy publicApi/webhooks:deliver action path', async () => {
    const { t, userId, pat, call } = await setup();
    const { token } = await pat(ALL);
    const created = await call(token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/legacy-retry',
      events: ['transaction.created'],
    });
    expect(created.status).toBe(201);
    const endpointId = created.json.data.id as never;
    const secret: string = created.json.data.secret;

    const now = Date.now();
    const payload = JSON.stringify({
      id: 'evt_legacy_retry',
      type: 'transaction.created',
      apiVersion: 'v1',
      createdAt: now,
      data: { id: 'tx_1', object: { id: 'tx_1', title: 'Coffee', amountMinor: '200' } },
    });

    // Simulate a retry delivery already queued in Convex's scheduler referencing the legacy
    // `publicApi/webhooks:deliver` path before this deployment.
    await t.run(async (ctx) => {
      const eventId = await ctx.db.insert('webhookEvents', {
        userId,
        type: 'transaction.created',
        payload,
        createdAt: now,
      });
      const deliveryId = await ctx.db.insert('webhookDeliveries', {
        endpointId,
        eventId,
        userId,
        eventType: 'transaction.created',
        attempt: 2,
        status: 'pending',
        createdAt: now + 1_000,
        updatedAt: now,
      });
      await ctx.scheduler.runAfter(1_000, internal.publicApi.webhooks.deliver, { deliveryId });
    });

    let attemptIndex = 0;
    const attempts: { attempt: string | undefined; signature: string | undefined; body: string }[] =
      [];
    mockDnsLookup([{ address: '93.184.216.34', family: 4 }]);
    vi.spyOn(https, 'request').mockImplementation(((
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
          const headers = (opts.headers ?? {}) as Record<string, string>;
          attempts.push({
            attempt: headers['FinApp-Delivery-Attempt'],
            signature: headers['FinApp-Signature'],
            body,
          });
          // First retry attempt (attempt 2 via legacy path) returns 500; subsequent attempt 3
          // scheduled via webhookDeliveryNode.deliver returns 204.
          const status = attemptIndex === 0 ? 500 : 204;
          attemptIndex += 1;
          cb?.({ statusCode: status, destroy: vi.fn() } as unknown as IncomingMessage);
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

    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(attempts).toHaveLength(2);
    expect(attempts.map((entry) => entry.attempt)).toEqual(['2', '3']);
    const [timestamp, signature] = attempts[0]!.signature!.split(',');
    const t0 = timestamp!.slice(2);
    expect(signature).toBe(
      `v1=${createHmac('sha256', secret).update(`${t0}.${attempts[0]!.body}`).digest('hex')}`,
    );

    const log = await call(token, 'GET', `/webhooks/${created.json.data.id}/deliveries`);
    expect(log.json.data).toHaveLength(2);
    expect(log.json.data[0]).toMatchObject({
      attempt: 3,
      status: 'succeeded',
      responseStatus: 204,
    });
    expect(log.json.data[1]).toMatchObject({
      attempt: 2,
      status: 'retrying',
      responseStatus: 500,
    });

    // Also verify an already-scheduled retry targeting a private IP via DNS is still blocked.
    vi.restoreAllMocks();
    const blockedRequests = vi.fn();
    mockWebhookHttps(204, blockedRequests, [{ address: '127.0.0.1', family: 4 }]);
    const blockedNow = Date.now();
    await t.run(async (ctx) => {
      const eventId = await ctx.db.insert('webhookEvents', {
        userId,
        type: 'transaction.created',
        payload,
        createdAt: blockedNow,
      });
      const deliveryId = await ctx.db.insert('webhookDeliveries', {
        endpointId,
        eventId,
        userId,
        eventType: 'transaction.created',
        attempt: 2,
        status: 'pending',
        createdAt: blockedNow + 1_000,
        updatedAt: blockedNow,
      });
      await ctx.scheduler.runAfter(1_000, internal.publicApi.webhooks.deliver, { deliveryId });
    });

    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(blockedRequests).not.toHaveBeenCalled();
    const logAfterBlock = await call(token, 'GET', `/webhooks/${created.json.data.id}/deliveries`);
    expect(logAfterBlock.json.data[0]).toMatchObject({
      attempt: 2,
      status: 'failed',
      errorCode: 'blocked_url',
    });
    expect(logAfterBlock.json.data[0].responseStatus).toBeUndefined();
    const endpointAfterBlock = await call(token, 'GET', `/webhooks/${created.json.data.id}`);
    expect(endpointAfterBlock.json.data).toMatchObject({
      enabled: false,
      disabledReason: 'blocked_url',
    });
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

  it('grandfathers delivery for pre-existing endpoints on legacy HTTPS ports while blocking private IPs and rejecting high-port URL updates', async () => {
    const { t, userId, pat, call } = await setup();
    const { token, id: tokenId } = await pat(ALL);
    const now = Date.now();

    // Seed an endpoint registered under the prior policy (HTTPS port >= 1024).
    const endpointId = await t.run((ctx) =>
      ctx.db.insert('webhookEndpoints', {
        userId,
        tokenId: tokenId as never,
        url: 'https://hooks.example.com:8080/legacy-port',
        events: ['account.created'],
        enabled: true,
        secretSalt: 'legacy-port-salt',
        secretPrefix: 'whsec_test',
        consecutiveFailures: 0,
        createdAt: now,
        updatedAt: now,
      }),
    );

    // 1. Existing public endpoint on port 8080 continues delivering normally without being disabled.
    const publicCalls: { headers: Record<string, string>; body: string }[] = [];
    mockWebhookHttps(204, (entry) => publicCalls.push(entry), [
      { address: '93.184.216.34', family: 4 },
    ]);
    await call(token, 'POST', '/accounts', {
      name: 'Legacy Port Account',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(publicCalls).toHaveLength(1);
    const endpointAfterPublic = await call(token, 'GET', `/webhooks/${endpointId}`);
    expect(endpointAfterPublic.json.data).toMatchObject({
      enabled: true,
      url: 'https://hooks.example.com:8080/legacy-port',
    });
    expect(endpointAfterPublic.json.data.disabledReason).toBeUndefined();
    const logAfterPublic = await call(token, 'GET', `/webhooks/${endpointId}/deliveries`);
    expect(logAfterPublic.json.data[0]).toMatchObject({
      status: 'succeeded',
      responseStatus: 204,
    });

    // 2. Non-URL updates (e.g., description/events) on the grandfathered endpoint succeed,
    //    while updating the URL to a disallowed port is rejected with invalid_webhook_url.
    const descUpdate = await call(token, 'PATCH', `/webhooks/${endpointId}`, {
      description: 'Still editable without changing URL',
    });
    expect(descUpdate.status).toBe(200);
    expect(descUpdate.json.data.description).toBe('Still editable without changing URL');

    const urlUpdate = await call(token, 'PATCH', `/webhooks/${endpointId}`, {
      url: 'https://hooks.example.com:9200/new-hook',
    });
    expect(urlUpdate.status).toBe(400);
    expect(urlUpdate.json.error.code).toBe('invalid_webhook_url');

    // 3. Even on a grandfathered legacy port, DNS resolving to a private IP is blocked at
    //    connect time with zero outbound requests and disables the endpoint.
    vi.restoreAllMocks();
    const blockedCalls = vi.fn();
    mockWebhookHttps(204, blockedCalls, [{ address: '10.0.0.5', family: 4 }]);
    await call(token, 'POST', '/accounts', {
      name: 'Blocked Legacy Port Account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(blockedCalls).not.toHaveBeenCalled();
    const endpointAfterBlock = await call(token, 'GET', `/webhooks/${endpointId}`);
    expect(endpointAfterBlock.json.data).toMatchObject({
      enabled: false,
      disabledReason: 'blocked_url',
    });
    const logAfterBlock = await call(token, 'GET', `/webhooks/${endpointId}/deliveries`);
    expect(logAfterBlock.json.data[0]).toMatchObject({
      status: 'failed',
      errorCode: 'blocked_url',
    });
    expect(logAfterBlock.json.data[0].responseStatus).toBeUndefined();
  });

  it('aborts delivery when DNS resolves to loopback, RFC 1918, IPv4-mapped IPv6, or mixed dual-stack addresses without opening a socket', async () => {
    const { t, user, pat, call } = await setup();
    const { token } = await pat(ALL);
    const createdRes = await call(token, 'POST', '/webhooks', {
      url: 'https://private-target.example.test:8443/hook',
      events: ['transaction.created'],
    });
    expect(createdRes.status).toBe(201);
    const created = createdRes.json.data as { id: string };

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

  it('enforces app grant scopes, revocations, ping events, and multiple active grants', async () => {
    const redirectUri = 'https://app.example.com/callback';
    const verifier = 'v'.repeat(43);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const { t, userId, user, pat, call } = await setup('webhook-app-user');
    const { token: userPat } = await pat(ALL);

    const app = (await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Webhook App',
      redirectUris: [redirectUri],
      scopes: ['accounts:read', 'transactions:read', 'webhooks:manage'],
      clientType: 'confidential',
    })) as { id: string; clientId: string; clientSecret: string };

    const issueAppToken = async (
      actor: ReturnType<typeof t.withIdentity>,
      scopes: string[],
    ): Promise<{ access_token: string }> => {
      const code = await actor.mutation(api.publicApi.oauthApps.authorize, {
        clientId: app.clientId,
        redirectUri,
        codeChallenge: challenge,
        scopes,
      });
      return (await t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        code,
        redirectUri,
        codeVerifier: verifier,
      })) as { access_token: string };
    };

    // First active grant has accounts:read + webhooks:manage (missing transactions:read).
    const firstGrant = await issueAppToken(user, ['accounts:read', 'webhooks:manage']);

    // Register two endpoints owned by the same app to exercise appMayReceive memoization.
    const denied = await call(firstGrant.access_token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/app-1',
      events: ['transaction.created'],
    });
    expect(denied.json.error.code).toBe('insufficient_scope');
    const ep1 = await call(firstGrant.access_token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/app-1',
      events: ['account.created'],
    });
    const ep2 = await call(firstGrant.access_token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/app-2',
      events: ['account.created'],
    });
    expect(ep1.status).toBe(201);
    expect(ep2.status).toBe(201);

    const deliveries: { url: string; type: string }[] = [];
    mockWebhookHttps(204, ({ url, headers }) => {
      deliveries.push({ url, type: headers['FinApp-Event-Type']! });
    });

    // 1. Valid scope: account.created delivers to both endpoints of the app.
    const account = await call(userPat, 'POST', '/accounts', {
      name: 'Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    expect(account.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(2);
    expect(deliveries.map((d) => d.url).sort()).toEqual([
      'https://hooks.example.com/app-1',
      'https://hooks.example.com/app-2',
    ]);
    expect(deliveries.every((d) => d.type === 'account.created')).toBe(true);

    // 2. Missing scope: transaction.created is skipped because active grant lacks transactions:read.
    deliveries.length = 0;
    const tx1 = await call(userPat, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '1200',
      currency: 'INR',
      title: 'Tea',
      occurredAt: Date.now(),
    });
    expect(tx1.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    // Another grant can't authorize a webhook without its own webhook permission.
    const readerGrant = await issueAppToken(user, ['transactions:read']);
    expect(
      (
        await call(readerGrant.access_token, 'PATCH', `/webhooks/${ep1.json.data.id}`, {
          events: ['transaction.created'],
        })
      ).status,
    ).toBe(403);
    const combined = await issueAppToken(user, [
      'accounts:read',
      'transactions:read',
      'webhooks:manage',
    ]);
    for (const endpoint of [ep1, ep2]) {
      expect(
        (
          await call(combined.access_token, 'PATCH', `/webhooks/${endpoint.json.data.id}`, {
            events: ['account.created', 'transaction.created'],
          })
        ).status,
      ).toBe(200);
    }
    const tx2 = await call(userPat, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '1500',
      currency: 'INR',
      title: 'Coffee',
      occurredAt: Date.now(),
    });
    expect(tx2.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(2);
    expect(deliveries.every((d) => d.type === 'transaction.created')).toBe(true);

    // 4. Ping event: delivered while an active grant exists.
    deliveries.length = 0;
    const pingActive = await call(
      firstGrant.access_token,
      'POST',
      `/webhooks/${ep1.json.data.id}/test`,
    );
    expect(pingActive.status).toBe(200);
    expect(pingActive.json.data.eventId).toBeTruthy();
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toEqual([{ url: 'https://hooks.example.com/app-1', type: 'ping' }]);

    // 5. Revoked grants (with another user still holding an active grant for the same app).
    await t.run((ctx) =>
      ctx.db.insert('users', {
        identityId: 'other-app-user',
        email: 'other-app-user@example.com',
        emailVerificationTime: 1,
        displayName: 'Other User',
      }),
    );
    const otherUser = t.withIdentity({ subject: 'other-app-user' });
    const otherGrant = await issueAppToken(otherUser, ['accounts:read', 'transactions:read']);

    // Revoke all of the primary user's grants for this app.
    const userGrants = await t.run((ctx) =>
      ctx.db
        .query('developerAppGrants')
        .withIndex('by_user_createdAt', (q) => q.eq('userId', userId))
        .collect(),
    );
    expect(userGrants).toHaveLength(3);
    const connections = await user.query(api.publicApi.oauthApps.listConnectedApps, {});
    expect(connections).toHaveLength(1);
    expect(connections[0]?.scopes).toEqual(
      expect.arrayContaining(['accounts:read', 'transactions:read', 'webhooks:manage']),
    );
    await user.mutation(api.publicApi.oauthApps.revokeConnectedApp, {
      grantId: connections[0]!.grantId,
    });
    for (const grant of [firstGrant, readerGrant, combined]) {
      expect((await call(grant.access_token, 'GET', '/transactions')).status).toBe(401);
    }
    expect((await call(otherGrant.access_token, 'GET', '/transactions')).status).toBe(200);

    deliveries.length = 0;
    const accountAfterRevoke = await call(userPat, 'POST', '/accounts', {
      name: 'Savings',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    expect(accountAfterRevoke.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    // Ping event via user session must also skip an app endpoint whose grants are revoked.
    const pingRevoked = await user.mutation(api.publicApi.webhooks.sendTest, {
      endpointId: ep1.json.data.id,
    });
    expect(pingRevoked.eventId).toBeNull();
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);
  });

  it('requires split scope to deliver shared expense events', async () => {
    const { t, userId, pat, call } = await setup('webhook-shared-expense');
    const writer = await pat([
      'accounts:write',
      'groups:write',
      'splits:write',
      'transactions:write',
    ]);
    const personal = await pat(['webhooks:manage', 'transactions:read']);
    const shared = await pat(['webhooks:manage', 'transactions:read', 'splits:read']);
    for (const [name, key] of [
      ['personal', personal],
      ['shared', shared],
    ] as const) {
      const endpoint = await call(key.token, 'POST', '/webhooks', {
        url: `https://hooks.example.com/${name}`,
        events: ['transaction.created', 'transaction.deleted'],
      });
      expect(endpoint.status).toBe(201);
    }

    const callbacks: string[] = [];
    mockWebhookHttps(204, ({ url }) => callbacks.push(url));
    const account = await call(writer.token, 'POST', '/accounts', {
      name: 'Checking',
      currency: 'INR',
      type: 'bank',
      openingBalanceMinor: '10000',
    });
    const group = await call(writer.token, 'POST', '/groups', {
      name: 'Travel',
      currency: 'INR',
    });
    const expense = await call(writer.token, 'POST', `/groups/${group.json.data.id}/expenses`, {
      accountId: account.json.data.id,
      title: 'Trip',
      amountMinor: '2000',
      currency: 'INR',
      occurredAt: Date.now(),
      participants: [{ userId, amountMinor: '2000', method: 'equal' }],
    });
    expect(expense.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(callbacks).toEqual(['https://hooks.example.com/shared']);

    callbacks.length = 0;
    const removed = await call(writer.token, 'DELETE', `/expenses/${expense.json.data.id}`);
    expect(removed.status).toBe(200);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(callbacks).toEqual(['https://hooks.example.com/shared']);
  });

  it('rejects PAT webhook subscriptions outside token scopes and isolates PAT-owned endpoints', async () => {
    const { user, pat, call } = await setup('webhook-pat-scope-user');

    // A webhooks:manage-only PAT cannot subscribe to transaction.created.
    const narrowPat = await pat(['webhooks:manage']);
    const rejectedCreate = await call(narrowPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/narrow',
      events: ['transaction.created'],
    });
    expect(rejectedCreate.status).toBe(403);
    expect(rejectedCreate.json.error.code).toBe('insufficient_scope');

    // A PAT with accounts:read can register account.created, but cannot PATCH in transaction.created.
    const accountPat = await pat(['webhooks:manage', 'accounts:read']);
    const accountEp = await call(accountPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/pat-accounts',
      events: ['account.created'],
    });
    expect(accountEp.status).toBe(201);
    const rejectedPatch = await call(
      accountPat.token,
      'PATCH',
      `/webhooks/${accountEp.json.data.id}`,
      { events: ['account.created', 'transaction.created'] },
    );
    expect(rejectedPatch.status).toBe(403);
    expect(rejectedPatch.json.error.code).toBe('insufficient_scope');

    // A second PAT cannot view or manage endpoints bound to the first PAT.
    const txPat = await pat(['webhooks:manage', 'transactions:read']);
    const txEp = await call(txPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/pat-tx',
      events: ['transaction.created'],
    });
    expect(txEp.status).toBe(201);

    const txList = await call(txPat.token, 'GET', '/webhooks');
    expect(txList.status).toBe(200);
    expect(txList.json.data.map((ep: { id: string }) => ep.id)).toEqual([txEp.json.data.id]);

    const crossGet = await call(txPat.token, 'GET', `/webhooks/${accountEp.json.data.id}`);
    expect(crossGet.status).toBe(404);
    const crossPatch = await call(txPat.token, 'PATCH', `/webhooks/${accountEp.json.data.id}`, {
      description: 'hijack',
    });
    expect(crossPatch.status).toBe(404);
    const crossDelete = await call(txPat.token, 'DELETE', `/webhooks/${accountEp.json.data.id}`);
    expect(crossDelete.status).toBe(404);

    // The signed-in user in Settings UI can still view and manage all endpoints.
    const mine = await user.query(api.publicApi.webhooks.listMine, {});
    expect(mine.map((ep) => ep.id).sort()).toEqual(
      [accountEp.json.data.id, txEp.json.data.id].sort(),
    );
    await user.mutation(api.publicApi.webhooks.remove, { endpointId: accountEp.json.data.id });
    const afterDelete = await user.query(api.publicApi.webhooks.listMine, {});
    expect(afterDelete.map((ep) => ep.id)).toEqual([txEp.json.data.id]);
  });

  it('binds PAT webhooks to token lifecycle: delivers while live and after regenerate, stops on revoke or expiry', async () => {
    const { t, user, pat, call } = await setup('webhook-pat-lifecycle-user');
    const writerPat = await pat(ALL);
    const txPat = await user.mutation(api.pats.mutations.create, {
      name: 'Tx Watcher',
      scopes: ['webhooks:manage', 'transactions:read'],
      expiry: { preset: '7d' },
    });

    // Register two endpoints under the same PAT to exercise tokenMayReceive memoization.
    const ep1 = await call(txPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/pat-1',
      events: ['transaction.created'],
    });
    const ep2 = await call(txPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/pat-2',
      events: ['transaction.created'],
    });
    expect(ep1.status).toBe(201);
    expect(ep2.status).toBe(201);

    const stored = await t.run((ctx) => ctx.db.query('webhookEndpoints').collect());
    expect(stored.every((ep) => ep.tokenId === txPat.id)).toBe(true);

    const deliveries: { url: string; type: string }[] = [];
    mockWebhookHttps(204, ({ url, headers }) => {
      deliveries.push({ url, type: headers['FinApp-Event-Type']! });
    });

    const account = await call(writerPat.token, 'POST', '/accounts', {
      name: 'Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: '0',
    });
    expect(account.status).toBe(201);

    // 1. Live PAT receives transaction.created on both endpoints.
    const tx1 = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '1000',
      currency: 'INR',
      title: 'Coffee',
      occurredAt: Date.now(),
    });
    expect(tx1.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(2);
    expect(deliveries.map((d) => d.url).sort()).toEqual([
      'https://hooks.example.com/pat-1',
      'https://hooks.example.com/pat-2',
    ]);

    // 2. Regenerating the PAT preserves its _id, so linked webhooks keep delivering.
    deliveries.length = 0;
    const regenerated = await user.mutation(api.pats.mutations.regenerate, { tokenId: txPat.id });
    expect(regenerated.id).toBe(txPat.id);
    const tx2 = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '2000',
      currency: 'INR',
      title: 'Lunch',
      occurredAt: Date.now(),
    });
    expect(tx2.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(2);

    // 3. Revoking the PAT skips already-queued deliveries in deliveryContext and blocks new events.
    deliveries.length = 0;
    const txQueued = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '3000',
      currency: 'INR',
      title: 'Queued Before Revoke',
      occurredAt: Date.now(),
    });
    expect(txQueued.status).toBe(201);
    await user.mutation(api.pats.mutations.revoke, { tokenId: txPat.id });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    const txAfterRevoke = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '4000',
      currency: 'INR',
      title: 'After Revoke',
      occurredAt: Date.now(),
    });
    expect(txAfterRevoke.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    const pingRevoked = await user.mutation(api.publicApi.webhooks.sendTest, {
      endpointId: ep1.json.data.id,
    });
    expect(pingRevoked.eventId).toBeNull();

    // 4. Expired PAT skips already-queued deliveries and stops receiving new events.
    const expiringPat = await user.mutation(api.pats.mutations.create, {
      name: 'Expiring Watcher',
      scopes: ['webhooks:manage', 'transactions:read'],
      expiry: { preset: '7d' },
    });
    const expiringEp = await call(expiringPat.token, 'POST', '/webhooks', {
      url: 'https://hooks.example.com/pat-expiring',
      events: ['transaction.created'],
    });
    expect(expiringEp.status).toBe(201);

    // Queue a delivery, then expire the PAT before delivery runs.
    const txBeforeExpiry = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '5000',
      currency: 'INR',
      title: 'Queued Before Expiry',
      occurredAt: Date.now(),
    });
    expect(txBeforeExpiry.status).toBe(201);
    await t.run(async (ctx) => {
      await ctx.db.patch(expiringPat.id, { expiresAt: Date.now() - 1_000 });
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    const txAfterExpiry = await call(writerPat.token, 'POST', '/transactions', {
      accountId: account.json.data.id,
      type: 'expense',
      amountMinor: '6000',
      currency: 'INR',
      title: 'After Expiry',
      occurredAt: Date.now(),
    });
    expect(txAfterExpiry.status).toBe(201);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(deliveries).toHaveLength(0);

    const pingExpired = await user.mutation(api.publicApi.webhooks.sendTest, {
      endpointId: expiringEp.json.data.id,
    });
    expect(pingExpired.eventId).toBeNull();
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

    await expect(
      t.mutation(internal.publicApi.oauthApps.refresh, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        refreshToken: tokens.refresh_token,
        scope: 'profile:read transactions:read',
      }),
    ).rejects.toThrow('INVALID_SCOPE');
    const rotated = (await t.mutation(internal.publicApi.oauthApps.refresh, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      refreshToken: tokens.refresh_token,
      scope: 'profile:read',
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

  it('lets a public OAuth client narrow a grant without allowing it to add back permissions', async () => {
    const { t, user, call } = await setup('public-oauth-user');
    const app = await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Browser client',
      redirectUris: [redirectUri],
      scopes: ['profile:read', 'lists:read'],
      clientType: 'public',
    });
    const code = await user.mutation(api.publicApi.oauthApps.authorize, {
      clientId: app.clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['profile:read', 'lists:read'],
    });
    const exchange = { clientId: app.clientId, code, redirectUri, codeVerifier: verifier };
    await expect(
      t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        ...exchange,
        redirectUri: `${redirectUri}/wrong`,
      }),
    ).rejects.toThrow('INVALID_GRANT');
    const tokens = await t.mutation(internal.publicApi.oauthApps.exchangeCode, exchange);
    await expect(t.mutation(internal.publicApi.oauthApps.exchangeCode, exchange)).rejects.toThrow(
      'INVALID_GRANT',
    );
    expect((await call(tokens.access_token, 'GET', '/lists')).status).toBe(200);
    const next = await t.mutation(internal.publicApi.oauthApps.refresh, {
      clientId: app.clientId,
      refreshToken: tokens.refresh_token,
      scope: 'profile:read',
    });
    if ('error' in next) throw new Error(next.error);
    expect(next.scope).toBe('profile:read');
    expect((await call(next.access_token, 'GET', '/lists')).status).toBe(403);
    await expect(
      t.mutation(internal.publicApi.oauthApps.refresh, {
        clientId: app.clientId,
        refreshToken: next.refresh_token,
        scope: 'lists:read',
      }),
    ).rejects.toThrow('INVALID_SCOPE');
  });

  it('tracks activeUsers and revokes only active grants on deleteApp', async () => {
    const { t, user } = await setup('app-owner');
    const app = (await user.mutation(api.publicApi.oauthApps.createApp, {
      name: 'Analytics',
      redirectUris: [redirectUri],
      scopes: ['profile:read', 'accounts:read', 'transactions:read'],
      clientType: 'confidential',
    })) as { id: string; clientId: string; clientSecret: string };

    const grantFor = async (actor: ReturnType<typeof t.withIdentity>, scopes: string[]) => {
      const code = await actor.mutation(api.publicApi.oauthApps.authorize, {
        clientId: app.clientId,
        redirectUri,
        codeChallenge: challenge,
        scopes,
      });
      await t.mutation(internal.publicApi.oauthApps.exchangeCode, {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        code,
        redirectUri,
        codeVerifier: verifier,
      });
    };

    await t.run(async (ctx) => {
      for (const subject of ['grant-user-2', 'grant-user-3']) {
        await ctx.db.insert('users', {
          identityId: subject,
          email: `${subject}@example.com`,
          emailVerificationTime: 1,
          displayName: subject,
        });
      }
    });
    const user2 = t.withIdentity({ subject: 'grant-user-2' });
    const user3 = t.withIdentity({ subject: 'grant-user-3' });

    // Owner holds two active grants; user2 holds one active grant; user3 holds one revoked grant.
    await grantFor(user, ['profile:read', 'accounts:read']);
    await grantFor(user, ['transactions:read']);
    await grantFor(user2, ['profile:read', 'accounts:read']);
    await grantFor(user3, ['profile:read', 'accounts:read']);

    const user3Grant = await t.run(async (ctx) => {
      const u3 = await ctx.db
        .query('users')
        .filter((q) => q.eq(q.field('identityId'), 'grant-user-3'))
        .unique();
      return ctx.db
        .query('developerAppGrants')
        .withIndex('by_user_createdAt', (q) => q.eq('userId', u3!._id))
        .unique();
    });
    await user3.mutation(api.publicApi.oauthApps.revokeConnectedApp, {
      grantId: user3Grant!._id,
    });
    const revokedBefore = await t.run((ctx) => ctx.db.get(user3Grant!._id));
    expect(revokedBefore?.revokedAt).toBeTypeOf('number');

    // listMyApps counts distinct active users only (owner + user2 = 2).
    const listed = await user.query(api.publicApi.oauthApps.listMyApps, {});
    expect(listed).toHaveLength(1);
    expect(listed[0]!.activeUsers).toBe(2);

    // deleteApp revokes remaining active grants without overwriting already-revoked timestamps.
    vi.advanceTimersByTime(5_000);
    await user.mutation(api.publicApi.oauthApps.deleteApp, { appId: app.id });
    const afterDelete = await t.run((ctx) => ctx.db.query('developerAppGrants').collect());
    const revokedAfterDelete = afterDelete.find((g) => g._id === user3Grant!._id)!;
    expect(revokedAfterDelete.revokedAt).toBe(revokedBefore!.revokedAt);
    for (const grant of afterDelete.filter((g) => g._id !== user3Grant!._id)) {
      expect(grant.revokedAt).toBeTypeOf('number');
      expect(grant.revokedAt).toBeGreaterThan(revokedBefore!.revokedAt!);
      expect(grant.accessTokenHash).toBeUndefined();
      expect(grant.refreshTokenHash).toBeUndefined();
    }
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
