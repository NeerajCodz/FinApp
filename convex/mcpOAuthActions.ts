'use node';

import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import { v } from 'convex/values';
import { createRemoteJWKSet, customFetch, jwtVerify, type FetchImplementation } from 'jose';
import { action, type ActionCtx } from './_generated/server';
import { internal } from './_generated/api';
import {
  CIMD_CACHE_MS,
  CIMD_MAX_BYTES,
  JWKS_MAX_BYTES,
  isCimdClientId,
  isPublicIpAddress,
  isValidClientId,
  parseCimdDocument,
  validJwksUri,
} from './shared/mcpClients';

type ResolvedClient = { clientId: string; clientName: string; redirectUris: string[] };
type PinnedAddress = { address: string; family: 4 | 6 };

const FETCH_TIMEOUT_MS = 5_000;

/**
 * Resolves all A and AAAA records for `hostname` and rejects if resolution fails, times out,
 * returns no addresses, or includes any non-public IP address (including dual-stack hosts).
 */
async function resolvePinnedPublicIp(
  hostname: string,
  signal: AbortSignal,
): Promise<PinnedAddress> {
  if (signal.aborted) throw new Error('REQUEST_ABORTED');

  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error('REQUEST_ABORTED'));
    signal.addEventListener('abort', onAbort, { once: true });
  });

  let records: Array<{ address: string; family: number }>;
  try {
    records = await Promise.race([dnsLookup(hostname, { all: true }), abortPromise]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('UNSAFE_HOST');
  }

  let pinned: PinnedAddress | null = null;
  for (const record of records) {
    const detectedFamily = isIP(record.address);
    if ((detectedFamily !== 4 && detectedFamily !== 6) || !isPublicIpAddress(record.address)) {
      throw new Error('UNSAFE_HOST');
    }
    if (!pinned) {
      pinned = { address: record.address, family: detectedFamily };
    }
  }

  if (!pinned) throw new Error('UNSAFE_HOST');
  return pinned;
}

function normalizeHeaders(
  input: Record<string, string> | Headers | [string, string][] | undefined,
  host: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (input instanceof Headers) {
    input.forEach((value, key) => {
      if (key.toLowerCase() !== 'host') out[key] = value;
    });
  } else if (Array.isArray(input)) {
    for (const [key, value] of input) {
      if (key.toLowerCase() !== 'host') out[key] = value;
    }
  } else if (input) {
    for (const [key, value] of Object.entries(input)) {
      if (key.toLowerCase() !== 'host') out[key] = value;
    }
  }
  out.Host = host;
  return out;
}

/**
 * Performs an HTTPS GET pinned to a DNS-validated public IP address.
 * Enforces port 443 only, TLS SNI, Host header, no redirects, timeout, and a strict byte cap.
 */
async function pinnedHttpsGet(options: {
  url: string;
  headers?: Record<string, string> | Headers | [string, string][];
  maxBytes: number;
  tooLargeError: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ statusCode: number; body: string }> {
  const parsed = new URL(options.url);
  if (parsed.protocol !== 'https:' || (parsed.port !== '' && parsed.port !== '443')) {
    throw new Error('UNSAFE_URL');
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const pinned = await resolvePinnedPublicIp(parsed.hostname, controller.signal);
    const servername = parsed.hostname.replace(/\.+$/, '');
    const headers = normalizeHeaders(options.headers, parsed.hostname);

    return await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      let settled = false;
      const finish = (err?: Error, result?: { statusCode: number; body: string }) => {
        if (settled) return;
        settled = true;
        controller.signal.removeEventListener('abort', onAbort);
        if (err) reject(err);
        else resolve(result!);
      };

      const req = https.request(
        {
          protocol: 'https:',
          hostname: parsed.hostname,
          port: 443,
          path: `${parsed.pathname}${parsed.search}`,
          method: 'GET',
          servername,
          headers,
          agent: false,
          lookup: (_hostname, lookupOptions, callback) => {
            if (typeof lookupOptions === 'function') {
              (lookupOptions as unknown as (err: null, address: string, family: number) => void)(
                null,
                pinned.address,
                pinned.family,
              );
              return;
            }
            if (
              lookupOptions &&
              typeof lookupOptions === 'object' &&
              'all' in lookupOptions &&
              lookupOptions.all
            ) {
              callback(null, [{ address: pinned.address, family: pinned.family }]);
            } else {
              callback(null, pinned.address, pinned.family);
            }
          },
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;
          const rawLength = res.headers['content-length'];
          const contentLength = Number(Array.isArray(rawLength) ? rawLength[0] : rawLength);
          if (Number.isFinite(contentLength) && contentLength > options.maxBytes) {
            res.destroy();
            finish(new Error(options.tooLargeError));
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;

          res.on('data', (chunk: Buffer | string) => {
            const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
            totalBytes += buf.byteLength;
            if (totalBytes > options.maxBytes) {
              res.destroy();
              finish(new Error(options.tooLargeError));
              return;
            }
            chunks.push(buf);
          });

          res.on('end', () => {
            finish(undefined, {
              statusCode,
              body: Buffer.concat(chunks, totalBytes).toString('utf8'),
            });
          });

          res.on('error', (err) => {
            finish(err instanceof Error ? err : new Error('REQUEST_FAILED'));
          });

          res.on('aborted', () => {
            finish(new Error('REQUEST_ABORTED'));
          });
        },
      );

      const onAbort = () => {
        req.destroy(new Error('REQUEST_ABORTED'));
        finish(new Error('REQUEST_ABORTED'));
      };
      if (controller.signal.aborted) {
        onAbort();
        return;
      }
      controller.signal.addEventListener('abort', onAbort, { once: true });

      req.on('error', (err) => {
        finish(err instanceof Error ? err : new Error('REQUEST_FAILED'));
      });

      req.end();
    });
  } finally {
    clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener('abort', onExternalAbort);
  }
}

/** Fetches a Client ID Metadata Document: HTTPS only, DNS-pinned public IP, no redirects, small, quick. */
async function fetchMetadataDocument(url: string): Promise<unknown> {
  if (!isCimdClientId(url)) throw new Error('INVALID_CLIENT_METADATA');
  try {
    const { statusCode, body } = await pinnedHttpsGet({
      url,
      headers: { Accept: 'application/json' },
      maxBytes: CIMD_MAX_BYTES,
      tooLargeError: 'INVALID_CLIENT_METADATA',
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    if (statusCode < 200 || statusCode >= 300) throw new Error('CLIENT_METADATA_UNAVAILABLE');
    return JSON.parse(body) as unknown;
  } catch (cause) {
    if (cause instanceof Error && cause.message === 'INVALID_CLIENT_METADATA') throw cause;
    if (cause instanceof Error && cause.message === 'CLIENT_METADATA_UNAVAILABLE') throw cause;
    throw new Error('CLIENT_METADATA_UNAVAILABLE', { cause });
  }
}

/** Fetches a remote JWKS document with strict URL + DNS IP validation, no redirects, and a byte cap. */
const fetchJwks: FetchImplementation = async (url, options) => {
  if (!validJwksUri(url)) throw new Error('INVALID_CLIENT');
  try {
    const { statusCode, body } = await pinnedHttpsGet({
      url,
      headers: options.headers,
      maxBytes: JWKS_MAX_BYTES,
      tooLargeError: 'INVALID_CLIENT',
      signal: options.signal,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    if (statusCode !== 200) throw new Error('INVALID_CLIENT');
    return new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch {
    throw new Error('INVALID_CLIENT');
  }
};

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
    const parsed = parseCimdDocument(clientId, await fetchMetadataDocument(clientId));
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
    [customFetch]: fetchJwks,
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
