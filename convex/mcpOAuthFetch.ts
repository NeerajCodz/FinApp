'use node';

/**
 * DNS-validated, IP-pinned outbound HTTPS fetcher for MCP OAuth (CIMD and JWKS).
 * Runs in Convex's Node action runtime so DNS is resolved and screened before connecting,
 * and each TLS socket connects directly to a validated public IP with SNI + Host set to the
 * original hostname (blocking DNS-based SSRF and DNS rebinding).
 */
import dns from 'node:dns/promises';
import https from 'node:https';
import { v } from 'convex/values';
import { internalAction } from './_generated/server';
import { isCimdClientId, validJwksUri } from './shared/mcpClients';
import { isBlockedIp } from './shared/networkPolicy';

type FetchKind = 'cimd' | 'jwks';

type FetchResult =
  | { ok: true; text: string }
  | {
      ok: false;
      error: 'INVALID_CLIENT_METADATA' | 'CLIENT_METADATA_UNAVAILABLE' | 'INVALID_CLIENT';
    };

function errorCodes(kind: FetchKind): {
  invalidUrl: 'INVALID_CLIENT_METADATA' | 'INVALID_CLIENT';
  unavailable: 'CLIENT_METADATA_UNAVAILABLE' | 'INVALID_CLIENT';
  tooLarge: 'INVALID_CLIENT_METADATA' | 'INVALID_CLIENT';
} {
  if (kind === 'cimd') {
    return {
      invalidUrl: 'INVALID_CLIENT_METADATA',
      unavailable: 'CLIENT_METADATA_UNAVAILABLE',
      tooLarge: 'INVALID_CLIENT_METADATA',
    };
  }
  return {
    invalidUrl: 'INVALID_CLIENT',
    unavailable: 'INVALID_CLIENT',
    tooLarge: 'INVALID_CLIENT',
  };
}

function pinnedHttpsGet(params: {
  address: string;
  family: 4 | 6;
  hostname: string;
  path: string;
  kind: FetchKind;
  maxBytes: number;
  timeoutMs: number;
  accept?: string;
}): Promise<FetchResult> {
  const { unavailable, tooLarge } = errorCodes(params.kind);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: FetchResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(result);
    };

    const headers: Record<string, string> = {
      Host: params.hostname,
      ...(params.accept ? { Accept: params.accept } : {}),
    };

    const req = https.request(
      {
        protocol: 'https:',
        host: params.address,
        port: 443,
        family: params.family,
        path: params.path,
        method: 'GET',
        servername: params.hostname,
        headers,
        agent: false,
        timeout: params.timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const statusOk = params.kind === 'cimd' ? status >= 200 && status < 300 : status === 200;
        if (!statusOk) {
          res.destroy();
          finish({ ok: false, error: unavailable });
          return;
        }

        const rawContentLength = res.headers['content-length'];
        const contentLength = Number(
          Array.isArray(rawContentLength) ? rawContentLength[0] : rawContentLength,
        );
        if (Number.isFinite(contentLength) && contentLength > params.maxBytes) {
          res.destroy();
          finish({ ok: false, error: tooLarge });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          if (settled) return;
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          totalBytes += buf.byteLength;
          if (totalBytes > params.maxBytes) {
            res.destroy();
            finish({ ok: false, error: tooLarge });
            return;
          }
          chunks.push(buf);
        });

        res.on('end', () => {
          if (!res.complete) {
            finish({ ok: false, error: unavailable });
            return;
          }
          finish({ ok: true, text: Buffer.concat(chunks, totalBytes).toString('utf8') });
        });

        res.on('error', () => {
          finish({ ok: false, error: unavailable });
        });

        res.on('close', () => {
          if (!settled) {
            finish({ ok: false, error: unavailable });
          }
        });
      },
    );

    const deadline = setTimeout(() => {
      req.destroy();
      finish({ ok: false, error: unavailable });
    }, params.timeoutMs);

    req.on('timeout', () => {
      req.destroy();
      finish({ ok: false, error: unavailable });
    });

    req.on('error', () => {
      finish({ ok: false, error: unavailable });
    });

    req.end();
  });
}

/**
 * Resolves DNS for `url`, rejects any non-public IPv4/IPv6 record (fail-closed), and fetches the
 * HTTPS response body directly from a validated IP with TLS SNI and Host pinned to the hostname.
 */
export const fetchHttpsText = internalAction({
  args: {
    url: v.string(),
    kind: v.union(v.literal('cimd'), v.literal('jwks')),
    maxBytes: v.number(),
    timeoutMs: v.number(),
    accept: v.optional(v.string()),
  },
  handler: async (_ctx, { url, kind, maxBytes, timeoutMs, accept }): Promise<FetchResult> => {
    const { invalidUrl, unavailable } = errorCodes(kind);
    const valid = kind === 'cimd' ? isCimdClientId(url) : validJwksUri(url);
    if (!valid) return { ok: false, error: invalidUrl };

    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.port !== '') return { ok: false, error: invalidUrl };

    let records: Array<{ address: string; family: number }>;
    try {
      records = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
    } catch {
      return { ok: false, error: unavailable };
    }

    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, error: unavailable };
    }

    for (const record of records) {
      if (
        !record ||
        typeof record.address !== 'string' ||
        (record.family !== 4 && record.family !== 6) ||
        isBlockedIp(record.address)
      ) {
        return { ok: false, error: unavailable };
      }
    }

    const pinned = records[0]!;
    const boundedTimeout = Math.min(Math.max(Math.floor(timeoutMs), 100), 10_000);
    const boundedMaxBytes = Math.max(Math.floor(maxBytes), 1);

    return pinnedHttpsGet({
      address: pinned.address,
      family: pinned.family as 4 | 6,
      hostname: parsed.hostname,
      path: `${parsed.pathname}${parsed.search}`,
      kind,
      maxBytes: boundedMaxBytes,
      timeoutMs: boundedTimeout,
      accept,
    });
  },
});
