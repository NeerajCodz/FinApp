import { ConvexError } from 'convex/values';
import { api } from '@convex/_generated/api';
import { authorizationRedirect } from '@finapp/mcp/metadata';
import { convexClient, mcpResourceUrl } from '@finapp/mcp/oauth';
import { developerAuthorize, isAppClientId } from '@/lib/developerOAuth';

export const runtime = 'nodejs';

const DEFAULT_RETRY_AFTER_SECONDS = 60;

const invalid = (error: string, status = 400) => Response.json({ error }, { status });

function rateLimitRetryAfter(cause: unknown): number | null {
  const data =
    cause instanceof ConvexError
      ? (cause.data as unknown)
      : cause && typeof cause === 'object' && 'data' in cause
        ? (cause as { data?: unknown }).data
        : undefined;
  if (data && typeof data === 'object' && (data as { code?: unknown }).code === 'RATE_LIMITED') {
    const raw = (data as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.max(1, Math.ceil(raw));
    }
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  if (cause instanceof Error && cause.message.includes('RATE_LIMITED')) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  return null;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const clientId = params.get('client_id');
  const redirectUri = params.get('redirect_uri');
  const state = params.get('state');
  if (!clientId || !redirectUri) return invalid('invalid_request');
  // Public API developer apps share this endpoint; MCP clients continue below.
  if (isAppClientId(clientId)) return developerAuthorize(request, params);

  // Validate required OAuth + PKCE parameters before resolving CIMD metadata so malformed
  // unauthenticated requests cannot trigger outbound metadata fetches.
  if (params.get('response_type') !== 'code') return invalid('unsupported_response_type');
  if (!state || state.length > 1024) return invalid('invalid_request');
  const challenge = params.get('code_challenge');
  if (
    params.get('code_challenge_method') !== 'S256' ||
    !challenge ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge)
  )
    return invalid('invalid_request');

  // Resolve the client: issued ids are looked up, HTTPS ids are Client ID Metadata
  // Documents that the backend fetches and validates.
  let client: { clientId: string; clientName: string; redirectUris: string[] } | null;
  try {
    client = await convexClient().action(api.mcpOAuthActions.resolveClient, { clientId });
  } catch (cause) {
    const retryAfter = rateLimitRetryAfter(cause);
    if (retryAfter !== null) {
      return Response.json(
        {
          error: 'rate_limited',
          error_description: 'Too many client metadata resolution requests. Try again later.',
        },
        {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(retryAfter),
          },
        },
      );
    }
    client = null;
  }
  // Never redirect to an unverified address (RFC 6749 §4.1.2.1).
  if (!client || !client.redirectUris.includes(redirectUri)) return invalid('invalid_client');

  // From here the redirect URI is trusted: report errors to it, with `iss` (RFC 9207).
  const fail = (error: string, description: string) =>
    Response.redirect(
      authorizationRedirect(redirectUri, {
        error,
        error_description: description,
        ...(state ? { state } : {}),
      }),
      302,
    );
  const resource = params.get('resource');
  if (resource && resource !== mcpResourceUrl()) return fail('invalid_target', 'Unknown resource.');

  const scopes = [
    ...new Set(['finapp:read', ...(params.get('scope') ?? '').split(/\s+/).filter(Boolean)]),
  ];
  const authorizeUrl = new URL('/mcp/authorize', request.url);
  for (const [key, value] of params.entries()) authorizeUrl.searchParams.set(key, value);
  authorizeUrl.searchParams.set('client_name', client.clientName);
  authorizeUrl.searchParams.set('scope', scopes.join(' '));
  return Response.redirect(authorizeUrl, 302);
}
