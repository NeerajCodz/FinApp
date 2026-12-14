'use node';

/**
 * SSRF-safe HTTPS fetch for user-supplied BYOK custom base URLs. Runs in Convex's Node action
 * runtime so we can resolve DNS with `node:dns`, fail closed when any returned A/AAAA record is
 * non-public, and connect directly to the validated public IP over TLS with SNI and `Host`
 * pinned to the original hostname (blocking DNS rebinding and redirects).
 */
import dns from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { v } from 'convex/values';
import { internalAction } from '../_generated/server';
import { ipv4Blocked, ipv6Blocked, isIpv4MappedIpv6 } from '../publicApi/webhookSigning';
import { validCustomBaseUrl } from '../shared/aiProviders';

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_FIRST_CHUNK_TIMEOUT_MS = 60_000;
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;

export type SafeFetchRequestArgs = {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  connectTimeoutMs?: number;
  firstChunkTimeoutMs?: number;
  idleTimeoutMs?: number;
};

export type SafeFetchResult =
  | {
      ok: true;
      status: number;
      headers: Record<string, string>;
      body: string;
    }
  | {
      ok: false;
      reason: 'invalid_base_url' | 'redirect' | 'timeout' | 'unavailable';
    };

export type SafeFetchDeps = {
  lookup?: (hostname: string, options: { all: true; verbatim: true }) => Promise<LookupAddress[]>;
  request?: typeof https.request;
};

/** True only for globally routable public IPv4/IPv6 literals (rejects IPv4-mapped IPv6 too). */
export function isPublicIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !ipv4Blocked(address);
  if (family === 6) return !isIpv4MappedIpv6(address) && !ipv6Blocked(address);
  return false;
}

/** Resolves `hostname` and fails closed if lookup fails or any returned IP is non-public. */
export async function resolveAndValidateHost(
  hostname: string,
  lookupImpl: NonNullable<SafeFetchDeps['lookup']> = (host, options) => dns.lookup(host, options),
): Promise<{ address: string; family: 4 | 6 }> {
  let records: LookupAddress[];
  try {
    records = await lookupImpl(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error('INVALID_BASE_URL');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('INVALID_BASE_URL');
  }
  for (const record of records) {
    if (!record || typeof record.address !== 'string' || !isPublicIp(record.address)) {
      throw new Error('INVALID_BASE_URL');
    }
  }
  const chosen = records.find((record) => record.family === 4) ?? records[0]!;
  return {
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

function parseSafeRequestUrl(raw: string): { url: URL; hostname: string } | null {
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      (url.port !== '' && url.port !== '443') ||
      url.username ||
      url.password ||
      url.hash ||
      !validCustomBaseUrl(url.origin)
    ) {
      return null;
    }
    const hostname = url.hostname.toLowerCase().replace(/\.+$/, '');
    return hostname ? { url, hostname } : null;
  } catch {
    return null;
  }
}

function sanitizeHeaders(
  input: Record<string, string> | undefined,
  hostname: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (input) {
    for (const [key, value] of Object.entries(input)) {
      if (key.toLowerCase() === 'host') continue;
      out[key] = value;
    }
  }
  out.host = hostname;
  return out;
}

function flattenHeaders(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    out[key] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

/**
 * Resolves the target hostname, validates all returned IPs are public, and executes an HTTPS
 * request pinned directly to the validated IP with TLS SNI and `Host` set to the original name.
 */
export async function safeHttpsRequest(
  args: SafeFetchRequestArgs,
  deps?: SafeFetchDeps,
): Promise<SafeFetchResult> {
  const parsed = parseSafeRequestUrl(args.url);
  if (!parsed) return { ok: false, reason: 'invalid_base_url' };

  let pinned: { address: string; family: 4 | 6 };
  try {
    pinned = await resolveAndValidateHost(parsed.hostname, deps?.lookup);
  } catch {
    return { ok: false, reason: 'invalid_base_url' };
  }

  const connectTimeoutMs = Math.max(1, args.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
  const firstChunkTimeoutMs = Math.max(
    1,
    args.firstChunkTimeoutMs ?? DEFAULT_FIRST_CHUNK_TIMEOUT_MS,
  );
  const idleTimeoutMs = Math.max(1, args.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
  const requestImpl = deps?.request ?? https.request;

  return new Promise<SafeFetchResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (result: SafeFetchResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const req = requestImpl(
      {
        hostname: pinned.address,
        family: pinned.family,
        port: 443,
        servername: parsed.hostname,
        path: `${parsed.url.pathname}${parsed.url.search}`,
        method: args.method ?? 'GET',
        headers: sanitizeHeaders(args.headers, parsed.hostname),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.destroy();
          req.destroy();
          finish({ ok: false, reason: 'redirect' });
          return;
        }
        armTimer(firstChunkTimeoutMs);
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer | string) => {
          armTimer(idleTimeoutMs);
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          totalBytes += buf.byteLength;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            res.destroy();
            req.destroy();
            finish({ ok: false, reason: 'unavailable' });
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          finish({
            ok: true,
            status,
            headers: flattenHeaders(res.headers),
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', () => {
          finish({ ok: false, reason: 'unavailable' });
        });
      },
    );

    const armTimer = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        req.destroy();
        finish({ ok: false, reason: 'timeout' });
      }, ms);
    };

    armTimer(connectTimeoutMs);
    req.on('error', () => {
      finish({ ok: false, reason: 'unavailable' });
    });

    if (args.body !== undefined) req.write(args.body);
    req.end();
  });
}

export const request = internalAction({
  args: {
    url: v.string(),
    method: v.optional(v.string()),
    headers: v.optional(v.record(v.string(), v.string())),
    body: v.optional(v.string()),
    connectTimeoutMs: v.optional(v.number()),
    firstChunkTimeoutMs: v.optional(v.number()),
    idleTimeoutMs: v.optional(v.number()),
  },
  handler: async (_ctx, args): Promise<SafeFetchResult> => safeHttpsRequest(args),
});
