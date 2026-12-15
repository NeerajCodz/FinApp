'use node';

/**
 * SSRF-safe Node.js egress helper for BYOK custom base URLs.
 *
 * Resolves hostnames with `dns.promises.lookup(..., { all: true })`, rejects any non-public IPv4
 * or IPv6 address (failing closed on multi-record responses or DNS errors), and pins the validated
 * IP on the outbound `node:https` connection while preserving TLS SNI (`servername`), the `Host`
 * header, and `redirect: 'error'` semantics to prevent both private-IP DNS records and TOCTOU DNS
 * rebinding.
 */
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { v } from 'convex/values';
import { internalAction } from '../_generated/server';
import { validCustomBaseUrl } from '../shared/aiProviders';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export type ValidatedAddress = {
  address: string;
  family: 4 | 6;
};

export type ValidatedHttpRequest = {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};

export type ValidatedHttpResponse =
  | {
      ok: true;
      status: number;
      headers: Record<string, string>;
      body: string;
    }
  | {
      ok: false;
      reason: 'INVALID_BASE_URL' | 'REDIRECT_BLOCKED' | 'TIMEOUT' | 'NETWORK_ERROR';
      detail?: string;
    };

/** Returns true only for globally routable public IPv4 addresses. */
export function isPublicIpv4(ip: string): boolean {
  if (!net.isIPv4(ip)) return false;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((octet) => Number.isNaN(octet) || octet < 0 || octet > 255))
    return false;
  const [a, b, c] = parts as [number, number, number, number];
  // 0.0.0.0/8 (unspecified / "this" network)
  if (a === 0) return false;
  // 10.0.0.0/8 (RFC 1918 private)
  if (a === 10) return false;
  // 100.64.0.0/10 (CGNAT / shared address space)
  if (a === 100 && b >= 64 && b <= 127) return false;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return false;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 169 && b === 254) return false;
  // 172.16.0.0/12 (RFC 1918 private)
  if (a === 172 && b >= 16 && b <= 31) return false;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return false;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return false;
  // 192.88.99.0/24 (deprecated 6to4 relay anycast)
  if (a === 192 && b === 88 && c === 99) return false;
  // 192.168.0.0/16 (RFC 1918 private)
  if (a === 192 && b === 168) return false;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return false;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return false;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return false;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved / broadcast)
  if (a >= 224) return false;
  return true;
}

/** Parses an IPv6 literal (including embedded IPv4 tails) into 8 16-bit groups. */
function parseIpv6Groups(raw: string): number[] | null {
  if (!raw || raw.includes('%')) return null;
  const lower = raw.toLowerCase();
  if (!net.isIPv6(lower)) return null;

  let normalized = lower;
  const lastColon = normalized.lastIndexOf(':');
  const tail = normalized.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!net.isIPv4(tail)) return null;
    const octets = tail.split('.').map(Number);
    if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return null;
    const [a, b, c, d] = octets as [number, number, number, number];
    const hi = ((a << 8) | b).toString(16);
    const lo = ((c << 8) | d).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const values: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      values.push(parseInt(token, 16));
    }
    return values;
  };

  if (halves.length === 1) {
    const groups = parsePart(halves[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parsePart(halves[0]!);
  const right = parsePart(halves[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/** Returns true only for globally routable public IPv6 addresses. */
export function isPublicIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return false;
  const [g0, g1, g2] = groups as [number, number, number];

  // Explicitly allow only Global Unicast (2000::/3). This rejects ::/128 (unspecified),
  // ::1/128 (loopback), ::ffff:0:0/96 (IPv4-mapped IPv6), ::/96 (IPv4-compatible),
  // 64:ff9b::/96 (NAT64), 100::/64 (discard), fc00::/7 (unique-local), fe80::/10 (link-local),
  // fec0::/10 (site-local), ff00::/8 (multicast), and all other non-global ranges.
  if ((g0 & 0xe000) !== 0x2000) return false;

  // Reserved / non-public allocations inside 2000::/3:
  // 2001:0000::/32 (Teredo)
  if (g0 === 0x2001 && g1 === 0x0000) return false;
  // 2001:0002::/48 (benchmarking)
  if (g0 === 0x2001 && g1 === 0x0002 && g2 === 0x0000) return false;
  // 2001:0010::/28 and 2001:0020::/28 (ORCHID / ORCHIDv2)
  if (g0 === 0x2001 && ((g1 & 0xfff0) === 0x0010 || (g1 & 0xfff0) === 0x0020)) return false;
  // 2001:0db8::/32 (documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) return false;
  // 2002::/16 (deprecated 6to4, can encapsulate private IPv4)
  if (g0 === 0x2002) return false;

  return true;
}

/** Returns true only when `ip` is a globally routable public IPv4 or IPv6 address. */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPublicIpv4(ip);
  if (net.isIPv6(ip)) return isPublicIpv6(ip);
  return false;
}

/** Validates the request URL lexically (HTTPS, port 443, public hostname, no credentials/hash). */
function parseAndValidateRequestUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' ||
      (parsed.port !== '' && parsed.port !== '443') ||
      parsed.username ||
      parsed.password ||
      parsed.hash
    ) {
      return null;
    }
    if (!validCustomBaseUrl(parsed.origin)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Resolves all DNS records for `hostname` and returns a pinned public address, or `null` if DNS
 * lookup fails, returns no records, or returns *any* non-public IPv4/IPv6 address.
 */
export async function resolvePublicAddress(hostname: string): Promise<ValidatedAddress | null> {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  if (!normalized) return null;
  let records: dns.LookupAddress[];
  try {
    records = await dns.promises.lookup(normalized, { all: true });
  } catch {
    return null;
  }
  if (!Array.isArray(records) || records.length === 0) return null;
  for (const record of records) {
    if (!record.address || !isPublicIp(record.address)) return null;
  }
  const preferred = records.find((record) => record.family === 4) ?? records[0]!;
  return {
    address: preferred.address,
    family: preferred.family === 6 ? 6 : 4,
  };
}

/**
 * Executes an HTTPS request to a custom BYOK URL after resolving and validating its IP address,
 * pinning the validated IP on the outbound connection and rejecting all 3xx redirects.
 */
export async function executeValidatedRequest(
  args: ValidatedHttpRequest,
): Promise<ValidatedHttpResponse> {
  const parsed = parseAndValidateRequestUrl(args.url);
  if (!parsed) return { ok: false, reason: 'INVALID_BASE_URL' };

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const pinned = await resolvePublicAddress(hostname);
  if (!pinned) return { ok: false, reason: 'INVALID_BASE_URL' };

  const method = args.method ?? 'GET';
  const timeoutMs =
    typeof args.timeoutMs === 'number' && args.timeoutMs > 0 ? args.timeoutMs : DEFAULT_TIMEOUT_MS;
  const headers: Record<string, string> = {};
  if (args.headers) {
    for (const [key, value] of Object.entries(args.headers)) {
      if (key.toLowerCase() === 'host') continue;
      headers[key] = value;
    }
  }
  headers.host = parsed.host;

  return new Promise<ValidatedHttpResponse>((resolve) => {
    let settled = false;
    const finish = (result: ValidatedHttpResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const pinnedLookup: NonNullable<https.RequestOptions['lookup']> = (
      _host,
      options,
      callback,
    ) => {
      if (typeof options === 'object' && options !== null && options.all) {
        callback(null, [{ address: pinned.address, family: pinned.family }]);
      } else {
        callback(null, pinned.address, pinned.family);
      }
    };

    const req = https.request(
      {
        protocol: 'https:',
        hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        servername: hostname,
        agent: false,
        lookup: pinnedLookup,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          req.destroy();
          finish({ ok: false, reason: 'REDIRECT_BLOCKED', detail: `Redirect blocked (${status})` });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          totalBytes += buf.byteLength;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            res.destroy();
            req.destroy();
            finish({ ok: false, reason: 'NETWORK_ERROR', detail: 'Response exceeded size limit' });
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          const responseHeaders: Record<string, string> = {};
          for (const [key, value] of Object.entries(res.headers)) {
            if (Array.isArray(value)) responseHeaders[key] = value.join(', ');
            else if (typeof value === 'string') responseHeaders[key] = value;
          }
          finish({
            ok: true,
            status,
            headers: responseHeaders,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', (error) => {
          finish({ ok: false, reason: 'NETWORK_ERROR', detail: String(error).slice(0, 200) });
        });
      },
    );

    const timer = setTimeout(() => {
      req.destroy();
      finish({ ok: false, reason: 'TIMEOUT', detail: 'Request timed out' });
    }, timeoutMs);

    req.on('error', (error) => {
      finish({ ok: false, reason: 'NETWORK_ERROR', detail: String(error).slice(0, 200) });
    });

    if (args.body !== undefined) {
      req.write(args.body);
    }
    req.end();
  });
}

/** Internal Node action invoked by V8 actions for all custom BYOK baseUrl requests. */
export const validatedRequest = internalAction({
  args: {
    url: v.string(),
    method: v.optional(v.union(v.literal('GET'), v.literal('POST'))),
    headers: v.optional(v.record(v.string(), v.string())),
    body: v.optional(v.string()),
    timeoutMs: v.optional(v.number()),
  },
  handler: async (_ctx, args): Promise<ValidatedHttpResponse> => executeValidatedRequest(args),
});
