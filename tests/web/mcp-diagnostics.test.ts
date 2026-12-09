import { afterEach, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getFunctionName } from 'convex/server';
import { createMcpServer } from '@finapp/mcp/server';
import { POST } from '../../apps/web/app/mcp/route';

vi.mock('@finapp/mcp/server', async (load) => {
  const original = await load<typeof import('@finapp/mcp/server')>();
  return { ...original, createMcpServer: vi.fn(original.createMcpServer) };
});
vi.mock('@finapp/mcp/oauth', () => ({
  mcpResourceUrl: () => 'https://finapp.test/mcp',
  verifyMcpAccessToken: async (token: string) => ({
    userId: 'fixture',
    scopes: token === 'insufficient-fixture' ? [] : ['finapp:read'],
    grantId: 'fixture',
  }),
  mcpBackendClient: async () => ({
    query: async (ref: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(ref) === 'mcpOAuth:currentUser'
        ? { id: 'fixture' }
        : {
            scopes: ['finapp:read'],
            settings: { enabled: true, readOnly: true, blockedTools: [] },
          },
  }),
}));
const request = (method: string, auth: string | null = 'Bearer fixture-token') =>
  new Request('https://finapp.test/mcp', {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...(auth === null ? {} : { Authorization: auth }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'private-fixture-id', method }),
  });
const header = 'X-FinApp-MCP-Request-ID';
afterEach(() => vi.restoreAllMocks());

it('keeps the discovery challenge quiet but correlates present invalid credentials', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const discovery = await POST(request('ping', null));
  expect(discovery.status).toBe(401);
  expect(log).not.toHaveBeenCalled();
  for (const [auth, step] of [
    ['Basic private-fixture', 'authorization_format'],
    ['Bearer ' + 'x'.repeat(8193), 'authorization_size'],
  ]) {
    const response = await POST(request('ping', auth));
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe(
      discovery.headers.get('WWW-Authenticate'),
    );
    expect(response.headers.get(header)).toMatch(/^[a-f0-9-]{36}$/);
    expect(log.mock.lastCall).toEqual([
      'MCP request rejected',
      { requestId: response.headers.get(header), step, status: 401 },
    ]);
  }
});
it('correlates server registration failure without leaking its message', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(createMcpServer).mockImplementationOnce(() => {
    throw Error('private-registration-detail');
  });
  const response = await POST(request('ping'));
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('private-registration-detail');
  expect(log.mock.calls).toEqual([
    [
      'MCP request rejected',
      { requestId: response.headers.get(header), step: 'initialization', status: 500 },
    ],
  ]);
});
it('preserves and correlates a real SDK protocol error inside HTTP 200', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const response = await POST(request('fixture/unknown'));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    jsonrpc: '2.0',
    id: 'private-fixture-id',
    error: { code: -32601 },
  });
  expect(response.headers.get(header)).toMatch(/^[a-f0-9-]{36}$/);
  expect(log.mock.calls).toEqual([
    [
      'MCP protocol error',
      { step: 'protocol', requestId: response.headers.get(header), status: 200 },
    ],
  ]);
});
it('returns the original response when cleanup fails', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(McpServer.prototype, 'close').mockRejectedValueOnce(Error('private-cleanup-detail'));
  const response = await POST(request('ping'));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ result: {}, id: 'private-fixture-id' });
  expect(log.mock.calls).toEqual([
    [
      'MCP cleanup failed',
      { step: 'cleanup', requestId: response.headers.get(header), status: 200 },
    ],
  ]);
});

it('keeps the original SDK rejection and shares one diagnostic ID if cleanup also fails', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(McpServer.prototype, 'close').mockRejectedValueOnce(Error('private-cleanup-detail'));
  const input = request('ping');
  input.headers.set('Accept', 'text/plain');
  input.headers.set(header, 'private-client-id');
  const response = await POST(input);
  expect(response.status).toBe(406);
  expect(await response.json()).toMatchObject({
    jsonrpc: '2.0',
    error: { code: expect.any(Number) },
  });
  const requestId = response.headers.get(header);
  expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(log.mock.calls).toEqual([
    ['MCP request rejected', { step: 'transport', requestId, status: 406 }],
    ['MCP cleanup failed', { step: 'cleanup', requestId, status: 406 }],
  ]);
});

it('returns a scope challenge only for a verified token without the required scope', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const response = await POST(request('ping', 'Bearer insufficient-fixture'));
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: 'insufficient_scope' });
  const challenge = response.headers.get('WWW-Authenticate');
  expect(challenge).toContain('error="insufficient_scope"');
  expect(challenge).toContain('scope="finapp:read"');
  expect(challenge).toContain(
    'resource_metadata="https://finapp.test/.well-known/oauth-protected-resource/mcp"',
  );
  expect(log.mock.calls).toEqual([
    [
      'MCP request rejected',
      { step: 'token_scope', requestId: response.headers.get(header), status: 403 },
    ],
  ]);
});
