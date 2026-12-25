import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { getOptionalUser, requireUser } from './shared/auth';
import { createNotification } from './notifications/mutations';
import { trackUsage } from './admin/usage';
import { takeToken, type BucketConfig } from './publicApi/rateLimit';
import {
  isCimdClientId,
  isConfidentialSecretMethod,
  isIssuedClientId,
  isValidClientId,
  MAX_REDIRECT_URIS,
  REFRESH_TOKEN_TTL_MS,
  validJwksUri,
  validRedirectUri,
  type TokenEndpointAuthMethod,
} from './shared/mcpClients';

const allowedScopes: Record<string, true> = {
  'finapp:read': true,
  'finapp:write:finance': true,
  'finapp:write:social': true,
  'finapp:write:groups': true,
  'finapp:write:personal': true,
};

/** ChatGPT's connector callbacks, preset for dashboard-created clients. */
export const CHATGPT_REDIRECT_URIS = ['https://chatgpt.com/connector_platform_oauth_redirect'];

/** Per-caller-IP token bucket for unauthenticated Dynamic Client Registration. */
export const DCR_IP_BUCKET: BucketConfig = { capacity: 5, refillPerSecond: 1 / 300 };
/** Global token bucket for Dynamic Client Registration (guards direct Convex callers too). */
export const DCR_GLOBAL_BUCKET: BucketConfig = { capacity: 30, refillPerSecond: 1 / 2 };
/** Maximum active DCR clients allowed before new registrations are throttled. */
export const DCR_MAX_ACTIVE_CLIENTS = 500;
/** Age after which an unused DCR client (no active grants or codes) is eligible for pruning. */
export const DCR_STALE_TTL_MS = 24 * 60 * 60 * 1000;
/** Maximum DCR client rows inspected per pruning batch. */
export const DCR_PRUNE_BATCH = 100;

/** Per-origin token bucket for outbound Client ID Metadata Document (CIMD) fetches. */
export const CIMD_ORIGIN_BUCKET: BucketConfig = { capacity: 15, refillPerSecond: 1 / 12 };
/** Global token bucket for outbound CIMD fetches across all origins. */
export const CIMD_GLOBAL_BUCKET: BucketConfig = { capacity: 30, refillPerSecond: 1 / 2 };
/** Maximum cached CIMD clients allowed before unused rows are evicted or throttled. */
export const CIMD_MAX_ACTIVE_CLIENTS = 500;
/** Age after which an unused CIMD client (no active grants or codes) is eligible for pruning. */
export const CIMD_STALE_TTL_MS = 24 * 60 * 60 * 1000;

async function consumeRateLimitBucket(
  ctx: MutationCtx,
  key: string,
  config: BucketConfig,
  now: number,
): Promise<void> {
  const bucket = await ctx.db
    .query('apiRateLimits')
    .withIndex('by_key', (index) => index.eq('key', key))
    .unique();
  const taken = takeToken(
    bucket ? { tokens: bucket.tokens, updatedAt: bucket.updatedAt } : null,
    now,
    config,
  );
  if (!taken.allowed) {
    throw new ConvexError({
      code: 'RATE_LIMITED',
      retryAfterSeconds: taken.retryAfterSeconds,
    });
  }
  if (bucket) await ctx.db.patch(bucket._id, taken.state);
  else await ctx.db.insert('apiRateLimits', { key, ...taken.state });
}

function base64url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function isAllowedScope(scope: string): boolean {
  return Object.hasOwn(allowedScopes, scope);
}
function validateRefreshScopes(scopes: string[], grantScopes: string[]): string[] {
  const uniqueScopes = [...new Set(scopes)];
  if (
    uniqueScopes.length < 1 ||
    uniqueScopes.length > 5 ||
    !uniqueScopes.includes('finapp:read') ||
    uniqueScopes.some((scope) => !isAllowedScope(scope) || !grantScopes.includes(scope))
  )
    throw new Error('INVALID_SCOPE');
  return uniqueScopes;
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomSecret(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two equal-length hex digests. */
function sameDigest(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1)
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

function clientMethod(client: Doc<'mcpOAuthClients'>): TokenEndpointAuthMethod {
  return client.tokenEndpointAuthMethod ?? 'none';
}

function normalizeRedirects(redirectUris: readonly string[]): string[] {
  const redirects = [...new Set(redirectUris)];
  if (redirects.length < 1 || redirects.length > MAX_REDIRECT_URIS)
    throw new Error('INVALID_CLIENT_METADATA');
  if (redirects.some((uri) => !validRedirectUri(uri))) throw new Error('INVALID_REDIRECT_URI');
  return redirects;
}

async function findClientRecord(ctx: { db: QueryCtx['db'] }, clientId: string) {
  return ctx.db
    .query('mcpOAuthClients')
    .withIndex('by_client_id', (index) => index.eq('clientId', clientId))
    .unique();
}

async function findClient(ctx: { db: QueryCtx['db'] }, clientId: string) {
  const client = await findClientRecord(ctx, clientId);
  return client?.disabledAt === undefined ? client : null;
}
// Client transport detected by the OAuth token endpoint.
const clientAuthTransport = v.union(v.literal('none'), v.literal('basic'), v.literal('post'));

const refreshScopes = v.optional(v.array(v.string()));

const tokenAuthMethod = v.union(
  v.literal('none'),
  v.literal('client_secret_basic'),
  v.literal('client_secret_post'),
  v.literal('private_key_jwt'),
);

async function isUnusedOAuthClient(
  ctx: MutationCtx,
  client: Doc<'mcpOAuthClients'>,
  now: number,
): Promise<boolean> {
  if (client.ownerId !== undefined) return false;
  const activeGrant = await ctx.db
    .query('mcpOAuthGrants')
    .withIndex('by_client', (index) => index.eq('clientId', client.clientId))
    .filter((q) => q.eq(q.field('revokedAt'), undefined))
    .first();
  if (activeGrant) return false;
  const activeCode = await ctx.db
    .query('mcpOAuthCodes')
    .withIndex('by_client_expiresAt', (index) =>
      index.eq('clientId', client.clientId).gt('expiresAt', now),
    )
    .filter((q) => q.eq(q.field('consumedAt'), undefined))
    .first();
  if (activeCode) return false;
  return true;
}

/** Consumes per-origin and global rate-limit tokens before an outbound CIMD metadata fetch. */
export const consumeCimdFetchToken = internalMutation({
  args: { clientId: v.string() },
  handler: async (ctx, { clientId }) => {
    if (!isCimdClientId(clientId)) throw new Error('INVALID_CLIENT_METADATA');
    const now = Date.now();
    const originDigest = await hash(new URL(clientId).origin);
    await consumeRateLimitBucket(ctx, `mcp:cimd:origin:${originDigest}`, CIMD_ORIGIN_BUCKET, now);
    await consumeRateLimitBucket(ctx, 'mcp:cimd:global', CIMD_GLOBAL_BUCKET, now);
    return null;
  },
});

/** Dynamic Client Registration (RFC 7591). Server-only; secret clients get their secret once. */
export const registerClient = internalMutation({
  args: {
    clientName: v.string(),
    redirectUris: v.array(v.string()),
    tokenEndpointAuthMethod: v.optional(tokenAuthMethod),
    jwksUri: v.optional(v.string()),
    callerKey: v.string(),
  },
  handler: async (
    ctx,
    { clientName, redirectUris, tokenEndpointAuthMethod, jwksUri, callerKey },
  ) => {
    const now = Date.now();
    const trimmedCallerKey = callerKey.trim();
    if (!trimmedCallerKey) {
      throw new Error('INVALID_CALLER_KEY');
    }
    const ipDigest = /^[0-9a-f]{64}$/.test(trimmedCallerKey)
      ? trimmedCallerKey
      : await hash(trimmedCallerKey);
    await consumeRateLimitBucket(ctx, `mcp:dcr:ip:${ipDigest}`, DCR_IP_BUCKET, now);
    await consumeRateLimitBucket(ctx, 'mcp:dcr:global', DCR_GLOBAL_BUCKET, now);
    const name = clientName.trim();
    if (!name || name.length > 128) throw new Error('INVALID_CLIENT_METADATA');
    const redirects = normalizeRedirects(redirectUris);
    const method = tokenEndpointAuthMethod ?? 'none';
    if (method === 'private_key_jwt' && !validJwksUri(jwksUri))
      throw new Error('INVALID_CLIENT_METADATA');
    const existingDcr = await ctx.db
      .query('mcpOAuthClients')
      .withIndex('by_registration_createdAt', (index) => index.eq('registration', 'dcr'))
      .take(DCR_MAX_ACTIVE_CLIENTS);
    if (existingDcr.length >= DCR_MAX_ACTIVE_CLIENTS) {
      let evicted = false;
      for (const candidate of existingDcr) {
        if (await isUnusedOAuthClient(ctx, candidate, now)) {
          await ctx.db.delete(candidate._id);
          evicted = true;
          break;
        }
      }
      if (!evicted) {
        throw new ConvexError({ code: 'RATE_LIMITED', retryAfterSeconds: 3600 });
      }
    }
    const clientId = randomCode();
    const secret = isConfidentialSecretMethod(method) ? randomSecret() : undefined;
    await ctx.db.insert('mcpOAuthClients', {
      clientId,
      clientName: name,
      redirectUris: redirects,
      createdAt: now,
      registration: 'dcr',
      tokenEndpointAuthMethod: method,
      ...(secret ? { clientSecretHash: await hash(secret) } : {}),
      ...(method === 'private_key_jwt' && jwksUri ? { jwksUri } : {}),
    });
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: name,
      redirect_uris: redirects,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      ...(method === 'private_key_jwt' && jwksUri ? { jwks_uri: jwksUri } : {}),
    };
  },
});

/** Deletes stale unused DCR and CIMD clients in bounded batches; preserves clients with active grants or codes. */
export const pruneStaleDcrClients = internalMutation({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    phase: v.optional(v.union(v.literal('dcr'), v.literal('legacy'), v.literal('cimd'))),
  },
  handler: async (ctx, { cursor, phase }) => {
    const now = Date.now();
    const dcrCutoff = now - DCR_STALE_TTL_MS;
    const cimdCutoff = now - CIMD_STALE_TTL_MS;
    const currentPhase = phase ?? 'dcr';
    const cutoff = currentPhase === 'cimd' ? cimdCutoff : dcrCutoff;
    const registration =
      currentPhase === 'dcr' ? 'dcr' : currentPhase === 'cimd' ? 'cimd' : undefined;
    const page = await ctx.db
      .query('mcpOAuthClients')
      .withIndex('by_registration_createdAt', (index) =>
        index.eq('registration', registration).lt('createdAt', cutoff),
      )
      .paginate({ numItems: DCR_PRUNE_BATCH, cursor: cursor ?? null });

    let deleted = 0;
    let skipped = 0;
    for (const client of page.page) {
      if (
        (currentPhase === 'cimd' && (client.metadataFetchedAt ?? client.createdAt) >= cimdCutoff) ||
        !(await isUnusedOAuthClient(ctx, client, now))
      ) {
        skipped += 1;
        continue;
      }
      await ctx.db.delete(client._id);
      deleted += 1;
    }

    const scheduleCimdIfNeeded = async () => {
      const hasCimd = await ctx.db
        .query('mcpOAuthClients')
        .withIndex('by_registration_createdAt', (index) =>
          index.eq('registration', 'cimd').lt('createdAt', cimdCutoff),
        )
        .first();
      if (hasCimd) {
        await ctx.scheduler.runAfter(0, internal.mcpOAuth.pruneStaleDcrClients, {
          cursor: null,
          phase: 'cimd',
        });
      }
    };

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.mcpOAuth.pruneStaleDcrClients, {
        cursor: page.continueCursor,
        phase: currentPhase,
      });
    } else if (currentPhase === 'dcr') {
      const hasLegacy = await ctx.db
        .query('mcpOAuthClients')
        .withIndex('by_registration_createdAt', (index) =>
          index.eq('registration', undefined).lt('createdAt', dcrCutoff),
        )
        .first();
      if (hasLegacy) {
        await ctx.scheduler.runAfter(0, internal.mcpOAuth.pruneStaleDcrClients, {
          cursor: null,
          phase: 'legacy',
        });
      } else {
        await scheduleCimdIfNeeded();
      }
    } else if (currentPhase === 'legacy') {
      await scheduleCimdIfNeeded();
    }

    return { scanned: page.page.length, deleted, skipped };
  },
});

/**
 * "Use your own client credentials": a signed-in user creates a confidential client on the MCP
 * dashboard and pastes its id and secret into ChatGPT (or another MCP client).
 */
export const createStaticClient = mutation({
  args: {
    clientName: v.string(),
    redirectUris: v.optional(v.array(v.string())),
    tokenEndpointAuthMethod: v.optional(
      v.union(v.literal('client_secret_basic'), v.literal('client_secret_post')),
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const owned = await ctx.db
      .query('mcpOAuthClients')
      .withIndex('by_owner_disabledAt', (index) =>
        index.eq('ownerId', user._id).eq('disabledAt', undefined),
      )
      .take(21);
    if (owned.length >= 20) throw new Error('TOO_MANY_CLIENTS');
    const name = args.clientName.trim();
    if (!name || name.length > 128) throw new Error('INVALID_CLIENT_METADATA');
    const redirects = normalizeRedirects(
      args.redirectUris?.length ? args.redirectUris : CHATGPT_REDIRECT_URIS,
    );
    const method = args.tokenEndpointAuthMethod ?? 'client_secret_basic';
    const clientId = randomCode();
    const secret = randomSecret();
    await ctx.db.insert('mcpOAuthClients', {
      clientId,
      clientName: name,
      redirectUris: redirects,
      createdAt: Date.now(),
      registration: 'static',
      tokenEndpointAuthMethod: method,
      clientSecretHash: await hash(secret),
      ownerId: user._id,
    });
    return {
      clientId,
      clientSecret: secret,
      redirectUris: redirects,
      tokenEndpointAuthMethod: method,
    };
  },
});

export const listMyClients = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) return [];
    const clients = await ctx.db
      .query('mcpOAuthClients')
      .withIndex('by_owner_disabledAt', (index) =>
        index.eq('ownerId', user._id).eq('disabledAt', undefined),
      )
      .take(20);
    return clients.map((client) => ({
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUris: client.redirectUris,
      tokenEndpointAuthMethod: clientMethod(client),
      createdAt: client.createdAt,
    }));
  },
});

/** Disables a dashboard client immediately, then reaps its grants in bounded batches. */
export const deleteMyClient = mutation({
  args: { clientId: v.string() },
  handler: async (ctx, { clientId }) => {
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const client = isIssuedClientId(clientId) ? await findClientRecord(ctx, clientId) : null;
    if (!client || client.ownerId !== user._id) throw new Error('CLIENT_NOT_FOUND');
    if (client.disabledAt === undefined) {
      const disabledAt = Date.now();
      await ctx.db.patch(client._id, { disabledAt });
      await ctx.scheduler.runAfter(0, internal.mcpOAuth.revokeClientGrantBatch, { clientId });
    }
    return { deleted: true };
  },
});

/** Revokes at most 100 grants per transaction, then removes the disabled client. */
export const revokeClientGrantBatch = internalMutation({
  args: { clientId: v.string(), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { clientId, cursor }) => {
    const client = await findClientRecord(ctx, clientId);
    if (!client || client.disabledAt === undefined) return;
    const result = await ctx.db
      .query('mcpOAuthGrants')
      .withIndex('by_client', (index) => index.eq('clientId', clientId))
      .paginate({ numItems: 100, cursor: cursor ?? null });
    const now = Date.now();
    for (const grant of result.page) {
      if (grant.revokedAt === undefined) await ctx.db.patch(grant._id, { revokedAt: now });
    }
    if (result.isDone) {
      await ctx.db.delete(client._id);
    } else {
      await ctx.scheduler.runAfter(0, internal.mcpOAuth.revokeClientGrantBatch, {
        clientId,
        cursor: result.continueCursor,
      });
    }
  },
});

export const client = query({
  args: { clientId: v.string() },
  handler: async (ctx, { clientId }) => {
    if (!isValidClientId(clientId)) return null;
    const record = await findClient(ctx, clientId);
    return record
      ? {
          clientId: record.clientId,
          clientName: record.clientName,
          redirectUris: record.redirectUris,
          registration: record.registration ?? 'dcr',
        }
      : null;
  },
});

/** For the CIMD resolver: the stored copy of a metadata-document client, if fresh enough. */
export const storedClient = internalQuery({
  args: { clientId: v.string() },
  handler: async (ctx, { clientId }) => {
    const record = await findClient(ctx, clientId);
    return record
      ? {
          clientId: record.clientId,
          clientName: record.clientName,
          redirectUris: record.redirectUris,
          registration: record.registration ?? 'dcr',
          tokenEndpointAuthMethod: clientMethod(record),
          jwksUri: record.jwksUri,
          metadataFetchedAt: record.metadataFetchedAt,
        }
      : null;
  },
});

/** Stores (or refreshes) a validated Client ID Metadata Document client. */
export const upsertMetadataClient = internalMutation({
  args: {
    clientId: v.string(),
    clientName: v.string(),
    redirectUris: v.array(v.string()),
    tokenEndpointAuthMethod: tokenAuthMethod,
    jwksUri: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const redirects = normalizeRedirects(args.redirectUris);
    const now = Date.now();
    const fields = {
      clientName: args.clientName.slice(0, 128),
      redirectUris: redirects,
      registration: 'cimd' as const,
      tokenEndpointAuthMethod: args.tokenEndpointAuthMethod,
      jwksUri: args.jwksUri,
      metadataFetchedAt: now,
    };
    const existing = await findClient(ctx, args.clientId);
    if (existing) {
      if ((existing.registration ?? 'dcr') !== 'cimd') throw new Error('INVALID_CLIENT');
      await ctx.db.patch(existing._id, fields);
    } else {
      const existingCimd = await ctx.db
        .query('mcpOAuthClients')
        .withIndex('by_registration_createdAt', (index) => index.eq('registration', 'cimd'))
        .take(CIMD_MAX_ACTIVE_CLIENTS);
      if (existingCimd.length >= CIMD_MAX_ACTIVE_CLIENTS) {
        let evicted = false;
        for (const candidate of existingCimd) {
          if (await isUnusedOAuthClient(ctx, candidate, now)) {
            await ctx.db.delete(candidate._id);
            evicted = true;
            break;
          }
        }
        if (!evicted) {
          throw new ConvexError({ code: 'RATE_LIMITED', retryAfterSeconds: 3600 });
        }
      }
      await ctx.db.insert('mcpOAuthClients', {
        clientId: args.clientId,
        createdAt: now,
        ...fields,
      });
    }
    return null;
  },
});

export const createAuthorizationCode = mutation({
  args: {
    clientId: v.string(),
    redirectUri: v.string(),
    codeChallenge: v.string(),
    scopes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    if (
      !isValidClientId(args.clientId) ||
      args.redirectUri.length > 2048 ||
      !/^[A-Za-z0-9_-]{43}$/.test(args.codeChallenge)
    ) {
      throw new Error('INVALID_CLIENT');
    }
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const client = await findClient(ctx, args.clientId);
    if (!client || !client.redirectUris.includes(args.redirectUri))
      throw new Error('INVALID_CLIENT');
    if (
      args.scopes.length < 1 ||
      args.scopes.length > 5 ||
      !args.scopes.includes('finapp:read') ||
      args.scopes.some((scope) => !isAllowedScope(scope))
    ) {
      throw new Error('INVALID_SCOPE');
    }
    const code = randomCode();
    const now = Date.now();
    await ctx.db.insert('mcpOAuthCodes', {
      codeHash: await hash(code),
      clientId: args.clientId,
      userId: user._id,
      redirectUri: args.redirectUri,
      codeChallenge: args.codeChallenge,
      scopes: [...new Set(args.scopes)],
      expiresAt: now + 5 * 60_000,
      createdAt: now,
    });
    return code;
  },
});

/**
 * Authenticates the client at the token endpoint per its registered method. `assertionVerified`
 * is only ever true from the internal path, after the action verified a `private_key_jwt`
 * assertion (signature, issuer, audience, expiry, one-time jti).
 */
async function authenticateClient(
  ctx: MutationCtx,
  clientId: string,
  credentials: {
    clientSecret?: string;
    assertionVerified: boolean;
    authTransport?: 'none' | 'basic' | 'post';
  },
) {
  const client = await findClient(ctx, clientId);
  if (!client) throw new Error('INVALID_CLIENT');
  const method = clientMethod(client);
  const transportMatches =
    (method === 'none' && credentials.authTransport === 'none') ||
    (method === 'client_secret_basic' && credentials.authTransport === 'basic') ||
    (method === 'client_secret_post' && credentials.authTransport === 'post');
  if (method !== 'private_key_jwt' && !transportMatches) throw new Error('INVALID_CLIENT');
  if (method === 'private_key_jwt') {
    if (!credentials.assertionVerified) throw new Error('INVALID_CLIENT');
  } else if (isConfidentialSecretMethod(method)) {
    if (!credentials.clientSecret || !client.clientSecretHash) throw new Error('INVALID_CLIENT');
    if (!sameDigest(await hash(credentials.clientSecret), client.clientSecretHash))
      throw new Error('INVALID_CLIENT');
  } else if (credentials.clientSecret) {
    // A public client presenting a secret is misconfigured; fail closed.
    throw new Error('INVALID_CLIENT');
  }
  return client;
}

async function issueRefreshToken(ctx: MutationCtx, grantId: Doc<'mcpOAuthGrants'>['_id']) {
  const refreshToken = randomSecret();
  await ctx.db.patch(grantId, {
    refreshTokenHash: await hash(refreshToken),
    refreshExpiresAt: Date.now() + REFRESH_TOKEN_TTL_MS,
  });
  return refreshToken;
}

const exchangeArgs = {
  code: v.string(),
  clientId: v.string(),
  redirectUri: v.string(),
  codeVerifier: v.string(),
};

async function exchangeCode(
  ctx: MutationCtx,
  args: { code: string; clientId: string; redirectUri: string; codeVerifier: string },
  credentials: {
    clientSecret?: string;
    assertionVerified: boolean;
    authTransport?: 'none' | 'basic' | 'post';
  },
) {
  if (
    !/^[a-f\d]{64}$/.test(args.code) ||
    !isValidClientId(args.clientId) ||
    args.redirectUri.length > 2048 ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(args.codeVerifier)
  ) {
    throw new Error('INVALID_GRANT');
  }
  await authenticateClient(ctx, args.clientId, credentials);
  const codeHash = await hash(args.code);
  const code = await ctx.db
    .query('mcpOAuthCodes')
    .withIndex('by_code_hash', (index) => index.eq('codeHash', codeHash))
    .unique();
  if (
    !code ||
    code.consumedAt !== undefined ||
    code.expiresAt <= Date.now() ||
    code.clientId !== args.clientId ||
    code.redirectUri !== args.redirectUri
  ) {
    throw new Error('INVALID_GRANT');
  }
  const challenge = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(args.codeVerifier),
  );
  if (base64url(new Uint8Array(challenge)) !== code.codeChallenge) {
    throw new Error('INVALID_GRANT');
  }
  await ctx.db.patch(code._id, { consumedAt: Date.now() });
  const grantId = await ctx.db.insert('mcpOAuthGrants', {
    clientId: code.clientId,
    userId: code.userId,
    scopes: code.scopes,
    createdAt: Date.now(),
  });
  const refreshToken = await issueRefreshToken(ctx, grantId);
  const client = await findClient(ctx, code.clientId);
  await createNotification(
    ctx,
    code.userId,
    `mcp-connected:${String(grantId)}`,
    'security',
    'mcpConnection',
    String(grantId),
    'New app connected',
    `${client?.clientName ?? 'An AI app'} can now use your Finapp (${code.scopes.length} ${code.scopes.length === 1 ? 'permission' : 'permissions'}). Not you? Disconnect it in Settings → AI → MCP connections.`,
  );
  return { userId: code.userId, scopes: code.scopes, grantId, refreshToken };
}

/** Code exchange for public and secret clients after token-route authentication. */
export const exchangeAuthorizationCode = internalMutation({
  args: {
    ...exchangeArgs,
    clientSecret: v.optional(v.string()),
    authTransport: v.optional(clientAuthTransport),
  },
  handler: async (ctx, { clientSecret, authTransport, ...args }) =>
    exchangeCode(ctx, args, { clientSecret, authTransport, assertionVerified: false }),
});

/** Code exchange after the action verified a `private_key_jwt` client assertion. */
export const exchangeAuthorizationCodeWithAssertion = internalMutation({
  args: { ...exchangeArgs, assertionJti: v.string(), assertionExpiresAt: v.number() },
  handler: async (ctx, { assertionJti, assertionExpiresAt, ...args }) => {
    await useAssertionJti(ctx, args.clientId, assertionJti, assertionExpiresAt);
    return exchangeCode(ctx, args, { assertionVerified: true });
  },
});

async function refreshGrant(
  ctx: MutationCtx,
  args: { refreshToken: string; clientId: string; requestedScopes?: string[] },
  credentials: {
    clientSecret?: string;
    assertionVerified: boolean;
    authTransport?: 'none' | 'basic' | 'post';
  },
) {
  if (!args.refreshToken || args.refreshToken.length > 256 || !isValidClientId(args.clientId))
    throw new Error('INVALID_GRANT');
  await authenticateClient(ctx, args.clientId, credentials);
  const refreshTokenHash = await hash(args.refreshToken);
  const grant = await ctx.db
    .query('mcpOAuthGrants')
    .withIndex('by_refresh_hash', (index) => index.eq('refreshTokenHash', refreshTokenHash))
    .unique();
  if (
    !grant ||
    grant.clientId !== args.clientId ||
    grant.revokedAt !== undefined ||
    (grant.refreshExpiresAt ?? 0) <= Date.now()
  )
    throw new Error('INVALID_GRANT');
  const user = await ctx.db.get(grant.userId);
  if (!user || user.deletedAt !== undefined) throw new Error('INVALID_GRANT');
  const scopes = validateRefreshScopes(args.requestedScopes ?? grant.scopes, grant.scopes);
  if (args.requestedScopes) await ctx.db.patch(grant._id, { scopes });
  const refreshToken = await issueRefreshToken(ctx, grant._id);
  return { userId: grant.userId, scopes, grantId: grant._id, refreshToken };
}

/** Refresh-token grant after token-route authentication. */
export const refreshAccessGrant = internalMutation({
  args: {
    refreshToken: v.string(),
    clientId: v.string(),
    clientSecret: v.optional(v.string()),
    authTransport: v.optional(clientAuthTransport),
    requestedScopes: refreshScopes,
  },
  handler: async (ctx, { clientSecret, authTransport, ...args }) =>
    refreshGrant(ctx, args, { clientSecret, authTransport, assertionVerified: false }),
});

/** Refresh, validate/reduce scopes, and rotate in one atomic transaction. */
export const refreshAccessGrantWithAssertion = internalMutation({
  args: {
    refreshToken: v.string(),
    clientId: v.string(),
    assertionJti: v.string(),
    assertionExpiresAt: v.number(),
    requestedScopes: refreshScopes,
  },
  handler: async (ctx, { assertionJti, assertionExpiresAt, ...args }) => {
    await useAssertionJti(ctx, args.clientId, assertionJti, assertionExpiresAt);
    return refreshGrant(ctx, args, { assertionVerified: true });
  },
});

/** Each client assertion is single-use (RFC 7523 §3, jti). */
async function useAssertionJti(ctx: MutationCtx, clientId: string, jti: string, expiresAt: number) {
  if (!jti || jti.length > 256) throw new Error('INVALID_CLIENT');
  const key = await hash(`${clientId}\n${jti}`);
  const seen = await ctx.db
    .query('mcpOAuthAssertionJtis')
    .withIndex('by_key', (index) => index.eq('key', key))
    .unique();
  if (seen) throw new Error('INVALID_CLIENT');
  await ctx.db.insert('mcpOAuthAssertionJtis', { key, expiresAt });
  // Opportunistic cleanup of a few expired entries.
  const expired = await ctx.db
    .query('mcpOAuthAssertionJtis')
    .withIndex('by_expiresAt', (index) => index.lt('expiresAt', Date.now()))
    .take(20);
  for (const row of expired) await ctx.db.delete(row._id);
}

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) return null;
    return {
      id: user._id,
      displayName: user.displayName ?? user.name ?? 'Finapp user',
      accent: user.accent,
    };
  },
});
export const listGrants = query({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) return [];
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const grants = await ctx.db
      .query('mcpOAuthGrants')
      .withIndex('by_user_createdAt', (index) => index.eq('userId', user._id))
      .order('desc')
      .take(safeLimit);
    return Promise.all(
      grants.map(async (grant) => {
        const client = await ctx.db
          .query('mcpOAuthClients')
          .withIndex('by_client_id', (index) => index.eq('clientId', grant.clientId))
          .unique();
        const revokedAt = grant.revokedAt ?? client?.disabledAt;
        return {
          id: grant._id,
          clientName: client?.clientName ?? 'Removed MCP client',
          scopes: grant.scopes,
          createdAt: grant.createdAt,
          revokedAt,
        };
      }),
    );
  },
});

async function findActiveGrant(ctx: QueryCtx, grantId: Id<'mcpOAuthGrants'>) {
  const user = await getOptionalUser(ctx);
  if (!user || user.deletedAt !== undefined) return null;
  const grant = await ctx.db.get(grantId);
  if (
    !grant ||
    grant.userId !== user._id ||
    grant.revokedAt !== undefined ||
    !(await findClient(ctx, grant.clientId))
  )
    return null;
  return { user, grant };
}

/**
 * @deprecated Use `api.mcpOAuth.accessPolicy` instead. Retained as a compatibility alias
 * until deployed-client rollout is verified.
 */
export const activeGrant = query({
  args: { grantId: v.id('mcpOAuthGrants') },
  handler: async (ctx, { grantId }) => Boolean(await findActiveGrant(ctx, grantId)),
});

export const revokeGrant = mutation({
  args: { grantId: v.id('mcpOAuthGrants') },
  handler: async (ctx, { grantId }) => {
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const grant = await ctx.db.get(grantId);
    if (!grant || grant.userId !== user._id) throw new Error('GRANT_NOT_FOUND');
    if (grant.revokedAt === undefined) await ctx.db.patch(grantId, { revokedAt: Date.now() });
    return { revoked: true };
  },
});

export const recordToolInvocation = mutation({
  args: {
    grantId: v.id('mcpOAuthGrants'),
    toolName: v.string(),
    succeeded: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (
      !user ||
      user.deletedAt !== undefined ||
      !/^finapp\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/.test(args.toolName)
    ) {
      throw new Error('INVALID_ACTIVITY');
    }
    const grant = await ctx.db.get(args.grantId);
    if (!grant || grant.userId !== user._id || grant.revokedAt !== undefined) {
      throw new Error('GRANT_NOT_FOUND');
    }
    await ctx.db.insert('mcpOAuthActivity', {
      userId: user._id,
      grantId: args.grantId,
      toolName: args.toolName,
      succeeded: args.succeeded,
      createdAt: Date.now(),
    });
    await trackUsage(ctx, user._id, 'mcp.tool_call');
    const recent = await ctx.db
      .query('mcpOAuthActivity')
      .withIndex('by_user_createdAt', (index) => index.eq('userId', user._id))
      .order('desc')
      .take(101);
    const oldest = recent[100];
    if (oldest) await ctx.db.delete(oldest._id);
  },
});

export const listActivity = query({
  args: {
    limit: v.number(),
    domain: v.optional(
      v.union(
        v.literal('finance'),
        v.literal('social'),
        v.literal('groups'),
        v.literal('personal'),
      ),
    ),
    succeeded: v.optional(v.boolean()),
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined)
      return { events: [], retained: 0, matching: 0, hasMore: false };
    const safeLimit = Math.max(1, Math.min(50, Math.floor(args.limit)));
    const recent = await ctx.db
      .query('mcpOAuthActivity')
      .withIndex('by_user_createdAt', (index) => index.eq('userId', user._id))
      .order('desc')
      .take(100);
    const filtered = recent.filter((event) => {
      const domain = event.toolName.split('.')[1];
      return (
        (!args.domain || domain === args.domain) &&
        (args.succeeded === undefined || event.succeeded === args.succeeded) &&
        (args.startAt === undefined || event.createdAt >= args.startAt) &&
        (args.endAt === undefined || event.createdAt < args.endAt)
      );
    });
    const events = await Promise.all(
      filtered.slice(0, safeLimit).map(async (event) => {
        const grant = await ctx.db.get(event.grantId);
        const client = grant
          ? await ctx.db
              .query('mcpOAuthClients')
              .withIndex('by_client_id', (index) => index.eq('clientId', grant.clientId))
              .unique()
          : null;
        return {
          id: event._id,
          toolName: event.toolName,
          succeeded: event.succeeded,
          createdAt: event.createdAt,
          clientName: client?.clientName ?? 'Removed MCP client',
        };
      }),
    );
    return {
      events,
      retained: recent.length,
      matching: filtered.length,
      hasMore: filtered.length > safeLimit,
    };
  },
});

const MCP_DEFAULTS = {
  enabled: true,
  readOnly: false,
  allowDestructive: true,
  blockedTools: [] as string[],
};

async function mcpSettingsFor(ctx: { db: QueryCtx['db'] }, userId: Doc<'users'>['_id']) {
  const row = await ctx.db
    .query('mcpSettings')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  return row
    ? {
        enabled: row.enabled,
        readOnly: row.readOnly,
        allowDestructive: row.allowDestructive,
        blockedTools: row.blockedTools,
      }
    : MCP_DEFAULTS;
}

/** Your MCP access-control settings. */
export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined) return MCP_DEFAULTS;
    return mcpSettingsFor(ctx, user._id);
  },
});

export const updateSettings = mutation({
  args: {
    enabled: v.optional(v.boolean()),
    readOnly: v.optional(v.boolean()),
    allowDestructive: v.optional(v.boolean()),
    blockedTools: v.optional(v.array(v.string())),
  },
  handler: async (ctx, patch) => {
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    if (patch.blockedTools) {
      if (patch.blockedTools.length > 300) throw new Error('TOO_MANY_TOOLS');
      if (patch.blockedTools.some((name) => !/^finapp\.[a-z0-9_.]{1,120}$/.test(name)))
        throw new Error('INVALID_TOOL_NAME');
    }
    const current = await mcpSettingsFor(ctx, user._id);
    const next = {
      enabled: patch.enabled ?? current.enabled,
      readOnly: patch.readOnly ?? current.readOnly,
      allowDestructive: patch.allowDestructive ?? current.allowDestructive,
      blockedTools: patch.blockedTools ? [...new Set(patch.blockedTools)] : current.blockedTools,
      updatedAt: Date.now(),
    };
    const row = await ctx.db
      .query('mcpSettings')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .unique();
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert('mcpSettings', { userId: user._id, ...next });
    const { updatedAt: _updatedAt, ...result } = next;
    return result;
  },
});

/** Changes what one connected app may do (read is always included). Applies on its next request. */
export const updateGrantScopes = mutation({
  args: { grantId: v.id('mcpOAuthGrants'), scopes: v.array(v.string()) },
  handler: async (ctx, { grantId, scopes }) => {
    const user = await requireUser(ctx);
    if (!user || user.deletedAt !== undefined) throw new Error('AUTH_REQUIRED');
    const grant = await ctx.db.get(grantId);
    if (
      !grant ||
      grant.userId !== user._id ||
      grant.revokedAt !== undefined ||
      !(await findClient(ctx, grant.clientId))
    )
      throw new Error('GRANT_NOT_FOUND');
    const next = [...new Set(['finapp:read', ...scopes])];
    if (next.some((scope) => !isAllowedScope(scope))) throw new Error('INVALID_SCOPE');
    await ctx.db.patch(grantId, { scopes: next });
    return next;
  },
});

/**
 * What the MCP server may do for this grant right now: whether it's active, its current scopes
 * (editable in settings, so newer than the access token) and the user's access-control settings.
 */
export const accessPolicy = query({
  args: { grantId: v.id('mcpOAuthGrants') },
  handler: async (ctx, { grantId }) => {
    const active = await findActiveGrant(ctx, grantId);
    if (!active) return null;
    return {
      scopes: active.grant.scopes,
      settings: await mcpSettingsFor(ctx, active.user._id),
    };
  },
});
