import dns from 'node:dns';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import {
  FINAI_DEFAULTS,
  finaiPreferencePrompt,
  finaiToolAllowed,
  resolveFinaiSettings,
} from '../../convex/shared/finaiSettings';
import { keyHint, validCustomBaseUrl } from '../../convex/shared/aiProviders';
import { executeValidatedRequest, isPublicIp, resolvePublicAddress } from '../../convex/ai/egress';
import {
  anthropicMessages,
  checkProviderKey,
  openAiMessages,
  providerChat,
  toJsonSchema,
} from '../../convex/ai/providers';
import { streamChat } from '../../convex/ai/geminiChat';
import { chatForUser } from '../../convex/ai/keys';
import { decryptSecret, encryptSecret } from '../../convex/ai/keyVault';

const modules = import.meta.glob('../../convex/**/*.ts');
const SECRET = Buffer.alloc(32, 7).toString('base64');

async function signedIn() {
  const t = convexTest(schema, modules);
  const subject = 'finai-settings-user';
  const userId = await t.run((ctx) =>
    ctx.db.insert('users', {
      identityId: subject,
      email: `${subject}@example.com`,
      displayName: 'Asha',
    }),
  );
  return { t, userId, me: t.withIdentity({ subject, email: `${subject}@example.com` }) };
}

describe('FinAI settings', () => {
  it('defaults, partial updates and validation', async () => {
    const { me, t } = await signedIn();
    expect(await me.query(api.ai.settings.get, {})).toEqual(FINAI_DEFAULTS);
    const next = await me.mutation(api.ai.settings.update, {
      tone: 'concise',
      dataScopes: { people: false },
      aboutMe: 'Student',
    });
    expect(next).toMatchObject({
      tone: 'concise',
      aboutMe: 'Student',
      dataScopes: { money: true, planning: true, groups: true, people: false },
    });
    expect(await me.query(api.ai.settings.get, {})).toEqual(next);
    await expect(
      me.mutation(api.ai.settings.update, { aboutMe: 'x'.repeat(1001) }),
    ).rejects.toThrow('TEXT_TOO_LONG');
    await expect(t.mutation(api.ai.settings.update, { tone: 'friendly' })).rejects.toThrow();
  });

  it('turns preferences into prompt lines and filters tools', () => {
    const settings = resolveFinaiSettings({
      tone: 'professional',
      language: 'Tamil',
      allowActions: false,
      dataScopes: { money: false, planning: true, groups: true, people: true, lists: true },
      customInstructions: 'Compare with last month.',
    });
    const prompt = finaiPreferencePrompt(settings);
    expect(prompt).toContain('always reply in Tamil');
    expect(prompt).toContain('access to: money');
    expect(prompt).toContain('Compare with last month.');
    expect(finaiToolAllowed(settings, 'search_transactions')).toBe(false);
    expect(finaiToolAllowed(settings, 'list_category_limits')).toBe(true);
    expect(finaiToolAllowed(settings, 'propose_transaction')).toBe(false);
  });

  it('drops unknown or malformed stored values', () => {
    expect(resolveFinaiSettings({ tone: 'angry' as never, enabled: 'yes' as never })).toMatchObject(
      {
        tone: 'friendly',
        enabled: true,
      },
    );
  });

  it('clears every conversation', async () => {
    const { me, t, userId } = await signedIn();
    await t.run(async (ctx) => {
      for (let index = 0; index < 3; index += 1)
        await ctx.db.insert('finaiConversations', { userId, createdAt: index, updatedAt: index });
    });
    expect(await me.mutation(api.ai.settings.clearHistory, {})).toEqual({
      deleted: 3,
      more: false,
    });
    expect(await t.run((ctx) => ctx.db.query('finaiConversations').collect())).toHaveLength(0);
  });
});

describe('BYOK adapters', () => {
  const contents = [
    { role: 'user' as const, parts: [{ text: 'How much on food?' }] },
    {
      role: 'model' as const,
      parts: [
        { text: 'Checking.' },
        { functionCall: { name: 'spending_breakdown', args: { days: 30 } } },
      ],
    },
    {
      role: 'user' as const,
      parts: [{ functionResponse: { name: 'spending_breakdown', response: { total: '₹4,320' } } }],
    },
  ];

  it('maps turns to OpenAI chat messages with paired tool call ids', () => {
    const messages = openAiMessages('System', contents);
    expect(messages[0]).toEqual({ role: 'system', content: 'System' });
    const assistant = messages[2] as {
      tool_calls: { id: string; function: { arguments: string } }[];
    };
    const tool = messages[3] as { role: string; tool_call_id: string; content: string };
    expect(assistant.tool_calls[0]!.function.arguments).toBe('{"days":30}');
    expect(tool.role).toBe('tool');
    expect(tool.tool_call_id).toBe(assistant.tool_calls[0]!.id);
  });

  it('maps turns to Anthropic blocks with alternating roles', () => {
    const messages = anthropicMessages(contents);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    const toolUse = messages[1]!.content[1] as { type: string; id: string };
    const toolResult = messages[2]!.content[0] as { type: string; tool_use_id: string };
    expect(toolUse.type).toBe('tool_use');
    expect(toolResult).toMatchObject({ type: 'tool_result', tool_use_id: toolUse.id });
  });

  it('converts Gemini schemas to JSON Schema', () => {
    expect(
      toJsonSchema({
        type: 'OBJECT',
        properties: { days: { type: 'INTEGER', description: 'd' } },
      } as never),
    ).toEqual({ type: 'object', properties: { days: { type: 'integer', description: 'd' } } });
  });

  it('validates base URLs and hides keys', () => {
    expect(validCustomBaseUrl('https://api.example.com/v1')).toBe(true);
    expect(validCustomBaseUrl('https://api.example.com:443/v1')).toBe(true);
    expect(validCustomBaseUrl('http://api.example.com/v1')).toBe(false);
    expect(validCustomBaseUrl('https://127.0.0.1/v1')).toBe(false);
    expect(validCustomBaseUrl('https://[::1]/v1')).toBe(false);
    for (const url of [
      'https://app.localhost:8080/v1',
      'https://metadata.google.internal/v1',
      'https://service.local:9443/v1',
      'https://localhost./v1',
      'https://sub.localhost/v1',
      'https://metadata.google.internal./v1',
      'https://router.lan/v1',
      'https://proxy.corp/v1',
      'https://nas.home.arpa/v1',
      'https://home.arpa/v1',
      'https://host.localdomain/v1',
      'https://api.example.com:8443/v1',
      'https://api.example.com/v1?key=secret',
      'https://api.example.com/v1?',
    ]) {
      expect(validCustomBaseUrl(url), url).toBe(false);
    }
    expect(keyHint('sk-proj-abcdefgh1234')).toBe('sk-…1234');
  });

  it('rejects 307 redirects without hitting the redirect target across providers', async () => {
    let targetHits = 0;
    const targetServer = createServer((_req, res) => {
      targetHits += 1;
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('canary');
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const targetPort = (targetServer.address() as AddressInfo).port;

    const redirectServer = createServer((_req, res) => {
      res.writeHead(307, { Location: `http://127.0.0.1:${targetPort}/canary` });
      res.end();
    });
    await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', resolve));
    const redirectPort = (redirectServer.address() as AddressInfo).port;
    const redirectBase = `http://127.0.0.1:${redirectPort}/v1`;

    try {
      for (const provider of ['custom', 'anthropic', 'gemini'] as const) {
        const chat = providerChat({
          provider,
          apiKey: 'test-key',
          model: 'test-model',
          baseUrl: redirectBase,
        });
        await expect(
          chat({
            role: 'chat',
            contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
            sleep: async () => undefined,
          }),
        ).rejects.toThrow('AI_UNAVAILABLE');
      }
      expect(targetHits).toBe(0);
    } finally {
      await new Promise<void>((resolve) => redirectServer.close(() => resolve()));
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
    }
  });
});

describe('BYOK key vault and storage', () => {
  beforeEach(() => vi.stubEnv('AI_KEYS_SECRET', SECRET));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('round-trips and binds ciphertext to the user', async () => {
    const stored = await encryptSecret('sk-secret', 'user-a');
    expect(stored).not.toContain('sk-secret');
    expect(await decryptSecret(stored, 'user-a')).toBe('sk-secret');
    await expect(decryptSecret(stored, 'user-b')).rejects.toThrow();
  });

  it('adds a checked key, activates it, and never returns the secret', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"data":[]}', { status: 200 })),
    );
    const { me } = await signedIn();
    const result = await me.action(api.ai.keys.add, {
      provider: 'openai',
      apiKey: 'sk-test-abcdefgh9999',
      model: 'gpt-5.1',
    });
    expect(result.status).toBe('ok');
    const listed = await me.query(api.ai.keys.list, {});
    expect(listed.vault).toBe(true);
    expect(listed.keys).toEqual([
      expect.objectContaining({
        provider: 'openai',
        active: true,
        keyHint: 'sk-…9999',
        status: 'ok',
      }),
    ]);
    expect(JSON.stringify(listed)).not.toContain('abcdefgh9999');
    await me.mutation(api.ai.keys.setActive, { keyId: null });
    expect((await me.query(api.ai.keys.list, {})).keys[0]!.active).toBe(false);
  });

  it('refuses a key the provider rejects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );
    const { me } = await signedIn();
    await expect(
      me.action(api.ai.keys.add, {
        provider: 'anthropic',
        apiKey: 'sk-ant-bad',
        model: 'claude-sonnet-5-5',
      }),
    ).rejects.toThrow('AI_KEY_INVALID');
    expect((await me.query(api.ai.keys.list, {})).keys).toHaveLength(0);
  });

  it('requires an HTTPS base URL for custom endpoints', async () => {
    const { me } = await signedIn();
    await expect(
      me.action(api.ai.keys.add, {
        provider: 'custom',
        apiKey: 'k',
        model: 'm',
        baseUrl: 'http://x.example.com',
      }),
    ).rejects.toThrow('INVALID_BASE_URL');
  });

  it('refuses stored keys with invalid base URLs during chatForUser and key testing', async () => {
    const fetchMock = vi.fn(async () => new Response('{"data":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { me, t, userId } = await signedIn();
    const encryptedKey = await encryptSecret('sk-stored-secret', String(userId));
    const keyId = await t.run((ctx) =>
      ctx.db.insert('aiProviderKeys', {
        userId,
        provider: 'custom',
        label: 'Legacy invalid',
        model: 'gpt-5.1',
        baseUrl: 'https://metadata.google.internal/v1',
        encryptedKey,
        keyHint: 'sk-…cret',
        active: true,
        status: 'ok',
        lastCheckedAt: Date.now(),
        createdAt: Date.now(),
      }),
    );

    const status = await me.action(api.ai.keys.test, { keyId });
    expect(status).toBe('unreachable');
    expect(fetchMock).not.toHaveBeenCalled();

    const fakeCtx = {
      runQuery: async () => t.run((ctx) => ctx.db.get(keyId)),
      runMutation: async () => null,
    } as never;
    const byok = await chatForUser(fakeCtx, userId);
    expect(byok.chat).toBeUndefined();
  });
});

function mockHttpsResponse(statusCode: number, body: string, headers: Record<string, string> = {}) {
  return (
    _options: https.RequestOptions,
    callback?: (res: import('node:http').IncomingMessage) => void,
  ) => {
    const req = new EventEmitter() as EventEmitter & {
      write: ReturnType<typeof vi.fn>;
      end: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
    };
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = vi.fn(() => {
      const res = new EventEmitter() as EventEmitter & {
        statusCode: number;
        headers: Record<string, string>;
        resume: ReturnType<typeof vi.fn>;
        destroy: ReturnType<typeof vi.fn>;
      };
      res.statusCode = statusCode;
      res.headers = headers;
      res.resume = vi.fn();
      res.destroy = vi.fn();
      callback?.(res as unknown as import('node:http').IncomingMessage);
      if (statusCode < 300 || statusCode >= 400) {
        queueMicrotask(() => {
          if (body) res.emit('data', Buffer.from(body));
          res.emit('end');
        });
      }
    });
    return req as unknown as import('node:http').ClientRequest;
  };
}

describe('BYOK egress IP validation and pinning', () => {
  beforeEach(() => vi.stubEnv('AI_KEYS_SECRET', SECRET));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('classifies public vs non-public IPv4 and IPv6 addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '127.255.255.254',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '100.127.255.254',
      '0.0.0.0',
      '0.1.2.3',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      '0:0:0:0:0:0:0:1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fe80::1%eth0',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '::ffff:8.8.8.8',
      '64:ff9b::10.0.0.1',
      '2001:db8::1',
      'ff02::1',
      'not-an-ip',
    ]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }

    for (const ip of [
      '1.1.1.1',
      '8.8.8.8',
      '93.184.216.34',
      '172.32.0.1',
      '100.128.0.1',
      '2606:4700:4700::1111',
      '2001:4860:4860::8888',
    ]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });

  it('rejects multi-record DNS responses with any non-public IP and DNS lookup failures', async () => {
    const lookupSpy = vi.spyOn(dns.promises, 'lookup');

    lookupSpy.mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ] as never);
    expect(await resolvePublicAddress('mixed.example.test')).toBeNull();

    lookupSpy.mockRejectedValueOnce(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
    expect(await resolvePublicAddress('nxdomain.example.test')).toBeNull();

    lookupSpy.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }] as never);
    expect(await resolvePublicAddress('public.example.test')).toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });

  it('pins the validated public IP, preserves SNI and Host header, and blocks 3xx redirects', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);

    let capturedOptions: https.RequestOptions | undefined;
    const requestSpy = vi.spyOn(https, 'request').mockImplementation(((
      options: https.RequestOptions,
      callback?: (res: import('node:http').IncomingMessage) => void,
    ) => {
      capturedOptions = options;
      return mockHttpsResponse(200, '{"ok":true}', { 'content-type': 'application/json' })(
        options,
        callback,
      );
    }) as typeof https.request);

    const okResult = await executeValidatedRequest({
      url: 'https://api.public.example/v1/models',
      method: 'GET',
      headers: { authorization: 'Bearer sk-test', host: 'spoofed.example' },
    });
    expect(okResult).toEqual({
      ok: true,
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    });
    expect(lookupSpy).toHaveBeenCalledTimes(1);
    expect(capturedOptions?.servername).toBe('api.public.example');
    expect((capturedOptions?.headers as Record<string, string>)?.host).toBe('api.public.example');
    expect(capturedOptions?.agent).toBe(false);

    // Verify custom lookup pins the pre-validated IP without triggering another DNS lookup.
    const singlePinned = await new Promise<{ address: string; family: number }>((resolve, reject) =>
      capturedOptions?.lookup?.('api.public.example', {}, (err, address, family) => {
        if (err) reject(err);
        else resolve({ address: String(address), family: Number(family) });
      }),
    );
    expect(singlePinned).toEqual({ address: '93.184.216.34', family: 4 });
    const allPinned = await new Promise<dns.LookupAddress[]>((resolve, reject) =>
      capturedOptions?.lookup?.('api.public.example', { all: true }, (err, addresses) => {
        if (err) reject(err);
        else resolve(addresses as dns.LookupAddress[]);
      }),
    );
    expect(allPinned).toEqual([{ address: '93.184.216.34', family: 4 }]);
    expect(lookupSpy).toHaveBeenCalledTimes(1);

    // Verify 3xx redirects are rejected without following.
    requestSpy.mockImplementationOnce(
      mockHttpsResponse(307, '', {
        location: 'https://169.254.169.254/latest/meta-data/',
      }) as typeof https.request,
    );
    const redirectResult = await executeValidatedRequest({
      url: 'https://api.public.example/v1/models',
      method: 'GET',
    });
    expect(redirectResult).toMatchObject({ ok: false, reason: 'REDIRECT_BLOCKED' });
  });

  it('rejects non-public resolved IPs and DNS failures before any outbound request across add, test, and chat streaming', async () => {
    const TARGET_BASE_URL = 'https://private-target.example.test/v1';
    const cases: Array<{
      name: string;
      setup: (spy: ReturnType<typeof vi.spyOn>) => void;
    }> = [
      {
        name: 'loopback',
        setup: (spy) => spy.mockResolvedValue([{ address: '127.0.0.1', family: 4 }] as never),
      },
      {
        name: 'RFC 1918 private',
        setup: (spy) => spy.mockResolvedValue([{ address: '10.0.0.1', family: 4 }] as never),
      },
      {
        name: 'cloud metadata',
        setup: (spy) => spy.mockResolvedValue([{ address: '169.254.169.254', family: 4 }] as never),
      },
      {
        name: 'IPv4-mapped IPv6',
        setup: (spy) =>
          spy.mockResolvedValue([{ address: '::ffff:127.0.0.1', family: 6 }] as never),
      },
      {
        name: 'mixed public and private multi-record',
        setup: (spy) =>
          spy.mockResolvedValue([
            { address: '93.184.216.34', family: 4 },
            { address: '192.168.1.1', family: 4 },
          ] as never),
      },
      {
        name: 'DNS resolution failure',
        setup: (spy) =>
          spy.mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })),
      },
    ];

    const lookupSpy = vi.spyOn(dns.promises, 'lookup');
    const httpsRequestSpy = vi.spyOn(https, 'request');
    const fetchMock = vi.fn(async () => new Response('{"data":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    for (const testCase of cases) {
      lookupSpy.mockReset();
      httpsRequestSpy.mockReset();
      fetchMock.mockClear();
      testCase.setup(lookupSpy);

      const { me, t, userId } = await signedIn();

      // 1. api.ai.keys.add must reject before contacting TARGET_BASE_URL and must not store key.
      await expect(
        me.action(api.ai.keys.add, {
          provider: 'custom',
          apiKey: 'sk-test-marker-0001',
          model: 'test-model',
          baseUrl: TARGET_BASE_URL,
        }),
        `keys.add (${testCase.name})`,
      ).rejects.toThrow('INVALID_BASE_URL');
      expect((await me.query(api.ai.keys.list, {})).keys).toHaveLength(0);
      expect(httpsRequestSpy).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();

      // 2. api.ai.keys.test must mark stored custom key unreachable without contacting target.
      const encryptedKey = await encryptSecret('sk-test-marker-0002', String(userId));
      const keyId = await t.run((ctx) =>
        ctx.db.insert('aiProviderKeys', {
          userId,
          provider: 'custom',
          label: `Private ${testCase.name}`,
          model: 'test-model',
          baseUrl: TARGET_BASE_URL,
          encryptedKey,
          keyHint: 'sk-…0002',
          active: true,
          status: 'ok',
          lastCheckedAt: Date.now(),
          createdAt: Date.now(),
        }),
      );
      const testStatus = await me.action(api.ai.keys.test, { keyId });
      expect(testStatus, `keys.test (${testCase.name})`).toBe('unreachable');
      expect(httpsRequestSpy).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();

      // 3. BYOK chat streaming via chatForUser must fail closed across OpenAI, Anthropic, and Gemini.
      for (const provider of ['custom', 'anthropic', 'gemini'] as const) {
        await t.run((ctx) => ctx.db.patch(keyId, { provider }));
        const actionCtx = {
          runQuery: async () => t.run((ctx) => ctx.db.get(keyId)),
          runMutation: async () => null,
          runAction: async (_fn: unknown, args: Parameters<typeof executeValidatedRequest>[0]) =>
            t.action(internal.ai.egress.validatedRequest, args),
        } as never;
        const byok = await chatForUser(actionCtx, userId);
        expect(byok.chat).toBeDefined();
        await expect(
          byok.chat!({
            role: 'chat',
            contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
            sleep: async () => undefined,
          }),
          `chatForUser/${provider} (${testCase.name})`,
        ).rejects.toThrow('AI_UNAVAILABLE');
      }
      expect(httpsRequestSpy).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('routes valid public custom BYOK endpoints through pinned egress for add, test, and chat streaming', async () => {
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never);
    const fetchMock = vi.fn(
      async () => new Response('should-not-use-direct-fetch', { status: 500 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const httpsRequestSpy = vi.spyOn(https, 'request').mockImplementation(((
      options: https.RequestOptions,
      callback?: (res: import('node:http').IncomingMessage) => void,
    ) => {
      if (options.path?.endsWith('/models')) {
        return mockHttpsResponse(200, '{"data":[]}', { 'content-type': 'application/json' })(
          options,
          callback,
        );
      }
      const sse = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello from pinned BYOK!' } }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}`,
        'data: [DONE]',
      ].join('\n\n');
      return mockHttpsResponse(200, `${sse}\n\n`, { 'content-type': 'text/event-stream' })(
        options,
        callback,
      );
    }) as typeof https.request);

    const { me, t, userId } = await signedIn();
    const added = await me.action(api.ai.keys.add, {
      provider: 'custom',
      apiKey: 'sk-public-1234',
      model: 'gpt-custom',
      baseUrl: 'https://api.public.example/v1',
    });
    expect(added.status).toBe('ok');

    const tested = await me.action(api.ai.keys.test, { keyId: added.id });
    expect(tested).toBe('ok');

    const actionCtx = {
      runQuery: async () => t.run((ctx) => ctx.db.get(added.id)),
      runMutation: async () => null,
      runAction: async (_fn: unknown, args: Parameters<typeof executeValidatedRequest>[0]) =>
        t.action(internal.ai.egress.validatedRequest, args),
    } as never;
    const byok = await chatForUser(actionCtx, userId);
    const result = await byok.chat!({
      role: 'chat',
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      sleep: async () => undefined,
    });
    expect(result.text).toBe('Hello from pinned BYOK!');
    expect(httpsRequestSpy).toHaveBeenCalledTimes(3);
    expect(fetchMock).not.toHaveBeenCalled();

    // Simulate DNS rebinding to link-local metadata IP after the key was saved.
    httpsRequestSpy.mockClear();
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '169.254.169.254', family: 4 },
    ] as never);

    expect(await me.action(api.ai.keys.test, { keyId: added.id })).toBe('unreachable');
    await expect(
      byok.chat!({
        role: 'chat',
        contents: [{ role: 'user', parts: [{ text: 'hi again' }] }],
        sleep: async () => undefined,
      }),
    ).rejects.toThrow('AI_UNAVAILABLE');
    expect(httpsRequestSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses raw unvalidated fetch in checkProviderKey, providerChat, and streamChat when baseUrl is set', async () => {
    const fetchMock = vi.fn(async () => new Response('{"data":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await checkProviderKey({
        provider: 'custom',
        apiKey: 'sk-test',
        baseUrl: 'https://private-target.example.test/v1',
      }),
    ).toBe('INVALID_BASE_URL');

    await expect(
      providerChat({
        provider: 'custom',
        apiKey: 'sk-test',
        model: 'gpt-test',
        baseUrl: 'https://private-target.example.test/v1',
      })({
        role: 'chat',
        contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
        sleep: async () => undefined,
      }),
    ).rejects.toThrow('AI_UNAVAILABLE');

    await expect(
      streamChat({
        role: 'chat',
        apiKey: 'test-key',
        model: 'gemini-test',
        baseUrl: 'https://private-target.example.test/v1beta',
        contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
        sleep: async () => undefined,
      }),
    ).rejects.toThrow('AI_UNAVAILABLE');

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
