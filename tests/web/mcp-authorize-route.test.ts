import { ConvexError } from 'convex/values';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const oauth = vi.hoisted(() => ({
  action: vi.fn(),
  clientFactory: vi.fn(),
}));

vi.mock('@finapp/mcp/oauth', () => ({
  convexClient: () => oauth.clientFactory(),
  mcpResourceUrl: () => 'https://finapp.test/api/mcp',
}));

vi.mock('@finapp/mcp/metadata', () => ({
  authorizationRedirect: (redirectUri: string, params: Record<string, string>) => {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url.toString();
  },
}));

vi.mock('@/lib/developerOAuth', () => ({
  isAppClientId: () => false,
  developerAuthorize: vi.fn(),
}));

import { GET } from '../../apps/web/app/oauth/authorize/route';

const validChallenge = 'a'.repeat(43);
const cimdClientId = 'https://cimd-probe.example/oauth/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';

function authorizeRequest(params: Record<string, string>) {
  const url = new URL('https://finapp.test/oauth/authorize');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url.toString(), { method: 'GET' });
}

beforeEach(() => {
  vi.resetAllMocks();
  oauth.clientFactory.mockReturnValue({ action: oauth.action });
  oauth.action.mockResolvedValue({
    clientId: cimdClientId,
    clientName: 'Probe Client',
    redirectUris: [redirectUri],
  });
});

describe('GET /oauth/authorize', () => {
  it('rejects missing or invalid response_type, state, and PKCE parameters before calling resolveClient', async () => {
    const base = {
      client_id: cimdClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state: 'state-123',
      code_challenge_method: 'S256',
      code_challenge: validChallenge,
    };

    const badResponseType = await GET(authorizeRequest({ ...base, response_type: 'token' }));
    expect(badResponseType.status).toBe(400);
    await expect(badResponseType.json()).resolves.toEqual({ error: 'unsupported_response_type' });

    const { state: _omitState, ...missingState } = base;
    const noState = await GET(authorizeRequest(missingState));
    expect(noState.status).toBe(400);
    await expect(noState.json()).resolves.toEqual({ error: 'invalid_request' });

    const badChallengeMethod = await GET(
      authorizeRequest({ ...base, code_challenge_method: 'plain' }),
    );
    expect(badChallengeMethod.status).toBe(400);
    await expect(badChallengeMethod.json()).resolves.toEqual({ error: 'invalid_request' });

    const badChallenge = await GET(authorizeRequest({ ...base, code_challenge: 'too-short' }));
    expect(badChallenge.status).toBe(400);
    await expect(badChallenge.json()).resolves.toEqual({ error: 'invalid_request' });

    expect(oauth.action).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After when resolveClient throws RATE_LIMITED', async () => {
    oauth.action.mockRejectedValue(
      new ConvexError({ code: 'RATE_LIMITED', retryAfterSeconds: 12 }),
    );

    const response = await GET(
      authorizeRequest({
        client_id: cimdClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        state: 'state-123',
        code_challenge_method: 'S256',
        code_challenge: validChallenge,
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('12');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });

  it('redirects to /mcp/authorize when OAuth parameters and resolved client are valid', async () => {
    const response = await GET(
      authorizeRequest({
        client_id: cimdClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        state: 'state-123',
        code_challenge_method: 'S256',
        code_challenge: validChallenge,
      }),
    );

    expect(response.status).toBe(302);
    expect(oauth.action).toHaveBeenCalledTimes(1);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname).toBe('/mcp/authorize');
    expect(location.searchParams.get('client_name')).toBe('Probe Client');
  });
});
