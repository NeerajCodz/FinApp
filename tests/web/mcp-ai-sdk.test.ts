import { createMCPClient } from '@ai-sdk/mcp';
import { getFunctionName } from 'convex/server';
import { expect, it, vi } from 'vitest';

const audit = vi.hoisted(() => vi.fn());
const unexpected = vi.hoisted(() => vi.fn());
vi.mock('@finapp/mcp/oauth', () => ({
  mcpResourceUrl: () => 'https://finapp.test/mcp',
  verifyMcpAccessToken: async (token: string) =>
    token === 'fixture-only'
      ? { userId: 'synthetic-user', grantId: 'synthetic-grant', scopes: ['finapp:read'] }
      : null,
  mcpBackendClient: async () => ({
    query: async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name === 'mcpOAuth:currentUser') return { id: 'synthetic-user' };
      if (name === 'mcpOAuth:accessPolicy')
        return {
          scopes: ['finapp:read'],
          settings: { enabled: true, readOnly: true, allowDestructive: false, blockedTools: [] },
        };
      unexpected(name);
      throw new Error('Unexpected backend query');
    },
    mutation: async (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
      const name = getFunctionName(ref);
      if (name === 'mcpOAuth:recordToolInvocation') return audit(args);
      unexpected(name);
      throw new Error('Unexpected backend mutation');
    },
  }),
}));

import { POST } from '../../apps/web/app/mcp/route';

it('serves a Vercel AI SDK client the same catalog as an executable tool and a resource', async () => {
  const url = 'https://finapp.test/mcp';
  const methods: string[] = [];
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url,
      headers: { Authorization: 'Bearer fixture-only' },
      // Bind only this client to the actual route. No network, real account, model or API key.
      fetch: async (input, init) => {
        const req = new Request(input, init);
        expect(req.url).toBe(url);
        expect(req.method).toBe('POST');
        methods.push((await req.clone().json()).method);
        return POST(req);
      },
    },
  });
  try {
    const tools = await client.tools();
    const catalog = tools['finapp.catalog'];
    expect(typeof catalog?.execute).toBe('function');
    const result = await catalog.execute!({}, { toolCallId: 'catalog', messages: [], context: {} });
    expect(result).toMatchObject({
      structuredContent: { data: { domains: expect.any(Array), tools: expect.any(Array) } },
    });
    const uri = 'finapp://catalog';
    const { resources } = await client.listResources();
    expect(resources).toContainEqual(expect.objectContaining({ uri }));
    const { contents } = await client.readResource({ uri });
    expect(contents).toHaveLength(1);
    const resource = contents[0];
    expect(resource).toMatchObject({ uri, mimeType: 'application/json' });
    expect(result).toMatchObject({
      structuredContent: { data: JSON.parse(String(resource.text)) },
    });
    expect(methods).toEqual(
      expect.arrayContaining(['tools/list', 'tools/call', 'resources/list', 'resources/read']),
    );
    expect(audit.mock.calls).toEqual([
      [{ grantId: 'synthetic-grant', toolName: 'finapp.catalog', succeeded: true }],
    ]);
    expect(unexpected).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
}, 10_000);
