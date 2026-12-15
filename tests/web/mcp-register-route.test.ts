import { createHash } from 'node:crypto';
import { ConvexError } from 'convex/values';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const oauth = vi.hoisted(() => ({
  mutation: vi.fn(),
}));

vi.mock('@finapp/mcp/oauth', () => ({
  convexClient: () => ({ mutation: oauth.mutation }),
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

beforeEach(() => {
  vi.resetAllMocks();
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

describe('POST /oauth/register', () => {
  it('returns 201 with Cache-Control: no-store and forwards a hashed caller IP key', async () => {
    const response = await POST(
      jsonRequest(validPayload, { 'x-forwarded-for': '203.0.113.42, 10.0.0.1' }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(oauth.mutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        clientName: 'ChatGPT Connector',
        redirectUris: validPayload.redirect_uris,
        callerKey: createHash('sha256').update('203.0.113.42').digest('hex'),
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
});
