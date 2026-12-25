import { createTokens, withAlpha } from '@finapp/ui/tokens';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { getFunctionName } from 'convex/server';
import { expect, it, vi } from 'vitest';
import { POST } from '../../apps/web/app/mcp/route';

vi.mock('@finapp/mcp/oauth', () => {
  const viewerAccents: Record<string, string | undefined> = {
    named: 'blue',
    custom: '#91C5FF',
    unset: undefined,
    invalid: 'rgb(255 0 0)',
  };
  return {
    mcpResourceUrl: () => 'https://finapp.test/mcp',
    verifyMcpAccessToken: async (token: string) => ({
      userId: token,
      grantId: `${token}-grant`,
      scopes: ['finapp:read'],
    }),
    mcpBackendClient: async ({ userId }: { userId: string }) => ({
      query: async (
        ref: Parameters<typeof getFunctionName>[0],
        args: { transactionId?: string },
      ) => {
        switch (getFunctionName(ref)) {
          case 'mcpOAuth:currentUser':
            return { id: userId, accent: viewerAccents[userId] };
          case 'mcpOAuth:accessPolicy':
            return {
              scopes: ['finapp:read'],
              settings: {
                enabled: true,
                readOnly: true,
                allowDestructive: false,
                blockedTools: [],
              },
            };
          case 'mcp:getTransaction':
            if (args.transactionId === 'missing') throw new Error('TRANSACTION_UNAVAILABLE');
            return { title: 'Coffee', currency: 'USD', amountMinor: 425n };
          default:
            throw new Error('Unexpected query');
        }
      },
      mutation: async () => undefined,
    }),
  };
});

async function callTool(
  viewer: string,
  name = 'finapp.finance.transactions.get',
  args: Record<string, unknown> = { transactionId: 'coffee' },
) {
  const response = await POST(
    new Request('https://finapp.test/mcp', {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${viewer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    }),
  );
  expect(response.status).toBe(200);
  const { result } = await response.json();
  return CallToolResultSchema.parse(result);
}

function expectedAppearance(saved?: string) {
  function forMode(mode: 'dark' | 'light', alpha: number) {
    const tokens = createTokens(mode, saved);
    const accent = saved ? tokens.primary : tokens.foreground;
    return {
      accent,
      ink: saved ? tokens.primaryForeground : tokens.background,
      soft: withAlpha(accent, alpha),
    };
  }
  return { light: forMode('light', 0.1), dark: forMode('dark', 0.14) };
}

it('keeps the saved viewer accent private and isolated while concurrent viewers receive unchanged data', async () => {
  const [named, custom] = await Promise.all([callTool('named'), callTool('custom')]);
  const data = { title: 'Coffee', currency: 'USD', amountMinor: '425', amountFormatted: '$4.25' };
  expect(named.structuredContent).toEqual({ data });
  expect(named.content).toEqual([{ type: 'text', text: JSON.stringify(data) }]);
  expect(custom.structuredContent).toEqual(named.structuredContent);
  expect(custom.content).toEqual(named.content);
  expect(named._meta).toEqual({ finappAppearance: expectedAppearance('blue') });
  expect(custom._meta).toEqual({ finappAppearance: expectedAppearance('#91C5FF') });
});

it.each(['unset', 'invalid'])('uses neutral palettes for a %s accent', async (viewer) => {
  expect((await callTool(viewer))._meta).toEqual({
    finappAppearance: expectedAppearance(),
  });
});

it('omits appearance metadata from failed and non-widget results', async () => {
  const failed = await callTool('named', undefined, { transactionId: 'missing' });
  expect(failed.isError).toBe(true);
  expect(failed).not.toHaveProperty('_meta.finappAppearance');
  const catalog = await callTool('custom', 'finapp.catalog', {});
  expect(catalog.structuredContent).toHaveProperty('data.domains');
  expect(catalog).not.toHaveProperty('_meta.finappAppearance');
});
