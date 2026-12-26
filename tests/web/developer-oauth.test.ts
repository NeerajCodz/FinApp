import { beforeEach, describe, expect, it, vi } from 'vitest';

const backend = vi.hoisted(() => ({ mutation: vi.fn() }));
vi.mock('@finapp/mcp/oauth', () => ({
  convexAdminClient: () => ({ mutation: backend.mutation }),
  mcpIssuer: () => 'https://finapp.test',
  mcpResourceUrl: () => 'https://finapp.test/mcp',
}));

import { OPTIONS as tokenOptions, POST as token } from '../../apps/web/app/oauth/token/route';
import { OPTIONS as revokeOptions, POST as revoke } from '../../apps/web/app/oauth/revoke/route';
import {
  authorizationServerMetadata,
  protectedResourceMetadata,
} from '../../packages/mcp/src/metadata';

const clientId = 'fa_app_000000000000000000000001';
const formRequest = (path: string, fields: Record<string, string>) =>
  new Request(`https://finapp.test/oauth/${path}`, {
    method: 'POST',
    headers: { Origin: 'https://partner.test' },
    body: new URLSearchParams({ client_id: clientId, ...fields }),
  });

beforeEach(() => backend.mutation.mockReset());

describe('developer OAuth browser interoperability', () => {
  it('advertises public API scopes without adding them to the MCP resource', () => {
    const metadata = authorizationServerMetadata();
    expect(metadata.revocation_endpoint).toBe('https://finapp.test/oauth/revoke');
    expect(metadata.scopes_supported).toEqual(
      expect.arrayContaining(['lists:read', 'receipts:read', 'finapp:read']),
    );
    expect(protectedResourceMetadata().scopes_supported).not.toContain('lists:read');
  });

  it('allows cross-origin token and revocation form posts without credentials or caching', async () => {
    for (const response of [tokenOptions(), revokeOptions()]) {
      expect(response.status).toBe(204);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      expect(response.headers.get('access-control-allow-headers')).toContain('Authorization');
      expect(response.headers.has('access-control-allow-credentials')).toBe(false);
    }

    backend.mutation.mockResolvedValueOnce({ access_token: 'test-access', scope: 'lists:read' });
    const response = await token(
      formRequest('token', {
        grant_type: 'authorization_code',
        code: 'test-code',
        redirect_uri: 'https://partner.test/callback',
        code_verifier: 'v'.repeat(43),
      }),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      access_token: 'test-access',
      scope: 'lists:read',
    });
    expect(backend.mutation.mock.calls[0]?.[1]).toMatchObject({ clientId, code: 'test-code' });

    backend.mutation.mockResolvedValueOnce({ revoked: true });
    const revoked = await revoke(formRequest('revoke', { token: 'test-access' }));
    expect(revoked.status).toBe(200);
    expect(revoked.headers.get('access-control-allow-origin')).toBe('*');
    expect(await revoked.text()).toBe('');
  });

  it('returns invalid_scope to a public browser client and forwards a narrowing request', async () => {
    backend.mutation.mockRejectedValueOnce(new Error('INVALID_SCOPE'));
    const response = await token(
      formRequest('token', {
        grant_type: 'refresh_token',
        refresh_token: 'test-refresh',
        scope: 'lists:read',
      }),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'invalid_scope' });
    expect(backend.mutation.mock.calls[0]?.[1]).toMatchObject({ clientId, scope: 'lists:read' });
  });
});
