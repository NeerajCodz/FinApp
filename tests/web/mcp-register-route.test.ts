import { createHash } from 'node:crypto';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const oauth = vi.hoisted(() => ({
  mutation: vi.fn(),
  adminClientFactory: vi.fn(),
}));

vi.mock('@finapp/mcp/oauth', () => ({
  convexAdminClient: () => oauth.adminClientFactory(),
}));

import { POST } from '../../apps/web/app/oauth/register/route';

function jsonRequest(body: unknown, headers?: Record<string, string>) {
  return new Request('https://finapp.test/oauth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

const validPayload = {
  client_name: 'ChatGPT Connector',
  redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
};

const fallbackCallerKey = createHash('sha256').update('mcp:dcr:untrusted-caller').digest('hex');

beforeEach(() => {
  vi.resetAllMocks();
  oauth.adminClientFactory.mockReturnValue({ mutation: oauth.mutation });
  oauth.mutation.mockResolvedValue({
    client_id: 'a'.repeat(64),
    client_id_issued_at: 1_700_000_000,
    client_name: 'ChatGPT Connector',
    redirect_uris: validPayload.redirect_uris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /oauth/register', () => {
  it('ignores spoofable forwarding headers when no trusted proxy header is configured and uses the shared fallback callerKey', async () => {
    const response = await POST(
      jsonRequest(validPayload, {
        'cf-connecting-ip': '203.0.113.1',
        'x-real-ip': '203.0.113.2',
        'x-forwarded-for': '203.0.113.42, 10.0.0.1',
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(oauth.adminClientFactory).toHaveBeenCalledTimes(1);
    expect(oauth.mutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        clientName: 'ChatGPT Connector',
        redirectUris: validPayload.redirect_uris,
        callerKey: fallbackCallerKey,
      }),
    );
  });

  it('hashes only the configured MCP_DCR_TRUSTED_IP_HEADER and ignores other proxy headers', async () => {
    vi.stubEnv('MCP_DCR_TRUSTED_IP_HEADER', 'cf-connecting-ip');

    const response = await POST(
      jsonRequest(validPayload, {
        'cf-connecting-ip': '198.51.100.77',
        'x-real-ip': '203.0.113.2',
        'x-forwarded-for': '203.0.113.42, 10.0.0.1',
      }),
    );

    expect(response.status).toBe(201);
    expect(oauth.mutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        callerKey: createHash('sha256').update('198.51.100.77').digest('hex'),
      }),
    );
  });

  it('uses the rightmost entry when MCP_DCR_TRUSTED_IP_HEADER contains a comma-separated list', async () => {
    vi.stubEnv('MCP_DCR_TRUSTED_IP_HEADER', 'x-forwarded-for');

    const response = await POST(
      jsonRequest(validPayload, {
        'x-forwarded-for': '192.0.2.99, 198.51.100.12',
      }),
    );

    expect(response.status).toBe(201);
    expect(oauth.mutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        callerKey: createHash('sha256').update('198.51.100.12').digest('hex'),
      }),
    );
  });

  it('falls back to the shared callerKey when the configured trusted header is absent', async () => {
    vi.stubEnv('MCP_DCR_TRUSTED_IP_HEADER', 'cf-connecting-ip');

    const response = await POST(
      jsonRequest(validPayload, {
        'x-forwarded-for': '203.0.113.42',
      }),
    );

    expect(response.status).toBe(201);
    expect(oauth.mutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        callerKey: fallbackCallerKey,
      }),
    );
  });

  it('maps ConvexError RATE_LIMITED to HTTP 429 with Retry-After and Cache-Control: no-store', async () => {
    oauth.mutation.mockRejectedValue(
      new ConvexError({ code: 'RATE_LIMITED', retryAfterSeconds: 45 }),
    );

    const response = await POST(jsonRequest(validPayload, { 'x-real-ip': '198.51.100.7' }));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('45');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: 'rate_limited',
      error_description: 'Too many client registration requests. Try again later.',
    });
  });

  it('maps plain RATE_LIMITED errors to HTTP 429 with default Retry-After', async () => {
    oauth.mutation.mockRejectedValue(new Error('RATE_LIMITED'));

    const response = await POST(jsonRequest(validPayload));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('continues to return HTTP 400 invalid_client_metadata for metadata validation errors', async () => {
    oauth.mutation.mockRejectedValue(new Error('INVALID_CLIENT_METADATA'));

    const response = await POST(jsonRequest(validPayload));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_client_metadata' });
  });

  it('returns HTTP 503 server_error when the admin Convex client is not configured', async () => {
    oauth.adminClientFactory.mockImplementation(() => {
      throw new Error('CONVEX_DEPLOY_KEY is required');
    });

    const response = await POST(jsonRequest(validPayload));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'server_error' });
  });
});
