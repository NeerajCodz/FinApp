import { v } from 'convex/values';
import { createRemoteJWKSet, customFetch, jwtVerify, type FetchImplementation } from 'jose';
import { action, type ActionCtx } from './_generated/server';
import { internal } from './_generated/api';
import {
  CIMD_CACHE_MS,
  CIMD_MAX_BYTES,
  JWKS_MAX_BYTES,
  isCimdClientId,
  isValidClientId,
  parseCimdDocument,
  validJwksUri,
} from './shared/mcpClients';

type ResolvedClient = { clientId: string; clientName: string; redirectUris: string[] };

/** Fetches a Client ID Metadata Document: HTTPS only, DNS-validated, IP-pinned, no redirects. */
async function fetchMetadataDocument(ctx: ActionCtx, url: string): Promise<unknown> {
  if (!isCimdClientId(url)) throw new Error('INVALID_CLIENT_METADATA');
  let result:
    | { ok: true; text: string }
    | {
        ok: false;
        error: 'INVALID_CLIENT_METADATA' | 'CLIENT_METADATA_UNAVAILABLE' | 'INVALID_CLIENT';
      };
  try {
    result = await ctx.runAction(internal.mcpOAuthFetch.fetchHttpsText, {
      url,
      kind: 'cimd',
      maxBytes: CIMD_MAX_BYTES,
      timeoutMs: 5_000,
      accept: 'application/json',
    });
  } catch {
    throw new Error('CLIENT_METADATA_UNAVAILABLE');
  }
  if (!result.ok) {
    throw new Error(
      result.error === 'INVALID_CLIENT_METADATA'
        ? 'INVALID_CLIENT_METADATA'
        : 'CLIENT_METADATA_UNAVAILABLE',
    );
  }
  try {
    return JSON.parse(result.text) as unknown;
  } catch {
    throw new Error('INVALID_CLIENT_METADATA');
  }
}

/** Fetches a remote JWKS document through the DNS-validated, IP-pinned Node action. */
function createFetchJwks(ctx: ActionCtx): FetchImplementation {
  return async (url, options) => {
    if (!validJwksUri(url)) throw new Error('INVALID_CLIENT');
    const accept = options.headers.get('accept') ?? undefined;
    let result:
      | { ok: true; text: string }
      | {
          ok: false;
          error: 'INVALID_CLIENT_METADATA' | 'CLIENT_METADATA_UNAVAILABLE' | 'INVALID_CLIENT';
        };
    try {
      result = await ctx.runAction(internal.mcpOAuthFetch.fetchHttpsText, {
        url,
        kind: 'jwks',
        maxBytes: JWKS_MAX_BYTES,
        timeoutMs: 5_000,
        ...(accept ? { accept } : {}),
      });
    } catch {
      throw new Error('INVALID_CLIENT');
    }
    if (!result.ok) throw new Error('INVALID_CLIENT');
    return new Response(result.text, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

/**
 * Resolves a client for /oauth/authorize. Issued ids are looked up; HTTPS ids are Client ID
 * Metadata Documents, fetched and validated here (never trusted from the caller) and cached.
 */
export const resolveClient = action({
  args: { clientId: v.string() },
  handler: async (ctx, { clientId }): Promise<ResolvedClient | null> => {
    if (!isValidClientId(clientId)) return null;
    const stored = await ctx.runQuery(internal.mcpOAuth.storedClient, { clientId });
    if (!isCimdClientId(clientId)) return stored;
    if (
      stored &&
      stored.registration === 'cimd' &&
      (stored.metadataFetchedAt ?? 0) > Date.now() - CIMD_CACHE_MS
    )
      return stored;
    await ctx.runMutation(internal.mcpOAuth.consumeCimdFetchToken, { clientId });
    const parsed = parseCimdDocument(clientId, await fetchMetadataDocument(ctx, clientId));
    await ctx.runMutation(internal.mcpOAuth.upsertMetadataClient, { clientId, ...parsed });
    return { clientId, clientName: parsed.clientName, redirectUris: parsed.redirectUris };
  },
});

function issuer(): string {
  const value = process.env.MCP_ISSUER_URL?.trim();
  if (!value) throw new Error('MCP_ISSUER_URL is required');
  return new URL(value).origin;
}

/** Verifies a `private_key_jwt` client assertion against the client's registered JWKS. */
async function verifyAssertion(ctx: ActionCtx, clientId: string, assertion: string) {
  const client = await ctx.runQuery(internal.mcpOAuth.storedClient, { clientId });
  if (
    !client ||
    client.tokenEndpointAuthMethod !== 'private_key_jwt' ||
    !validJwksUri(client.jwksUri)
  )
    throw new Error('INVALID_CLIENT');
  const origin = issuer();
  const jwks = createRemoteJWKSet(new URL(client.jwksUri), {
    timeoutDuration: 5_000,
    [customFetch]: createFetchJwks(ctx),
  });
  const { payload } = await jwtVerify(assertion, jwks, {
    issuer: clientId,
    subject: clientId,
    audience: [`${origin}/oauth/token`, origin],
    maxTokenAge: '10m',
    clockTolerance: 30,
  }).catch(() => {
    throw new Error('INVALID_CLIENT');
  });
  if (typeof payload.jti !== 'string' || typeof payload.exp !== 'number')
    throw new Error('INVALID_CLIENT');
  return { assertionJti: payload.jti, assertionExpiresAt: payload.exp * 1000 };
}

/** Authorization-code exchange for `private_key_jwt` clients (e.g. ChatGPT via CIMD). */
export const exchangeWithClientAssertion = action({
  args: {
    code: v.string(),
    clientId: v.string(),
    redirectUri: v.string(),
    codeVerifier: v.string(),
    clientAssertion: v.string(),
  },
  handler: async (
    ctx,
    { clientAssertion, ...args },
  ): Promise<{ userId: string; scopes: string[]; grantId: string; refreshToken: string }> => {
    if (!isValidClientId(args.clientId)) throw new Error('INVALID_CLIENT');
    const verified = await verifyAssertion(ctx, args.clientId, clientAssertion);
    return ctx.runMutation(internal.mcpOAuth.exchangeAuthorizationCodeWithAssertion, {
      ...args,
      ...verified,
    });
  },
});

/** Refresh-token grant for `private_key_jwt` clients. */
export const refreshWithClientAssertion = action({
  args: {
    refreshToken: v.string(),
    clientId: v.string(),
    clientAssertion: v.string(),
    requestedScopes: v.optional(v.array(v.string())),
  },
  handler: async (
    ctx,
    { clientAssertion, ...args },
  ): Promise<{ userId: string; scopes: string[]; grantId: string; refreshToken: string }> => {
    if (!isValidClientId(args.clientId)) throw new Error('INVALID_CLIENT');
    const verified = await verifyAssertion(ctx, args.clientId, clientAssertion);
    return ctx.runMutation(internal.mcpOAuth.refreshAccessGrantWithAssertion, {
      ...args,
      ...verified,
    });
  },
});
