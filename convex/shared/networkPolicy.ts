/**
 * Pure IPv4 and IPv6 blocklist helpers shared by webhook URL screening and MCP OAuth outbound
 * network policy (no Node or runtime-specific dependencies).
 */

const IPV4_LITERAL = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Parses a canonical dotted-quad IPv4 address into four 0..255 octets, or null if invalid. */
export function parseIpv4(host: string): [number, number, number, number] | null {
  if (!IPV4_LITERAL.test(host)) return null;
  const octets = host.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  return octets as [number, number, number, number];
}

/**
 * Returns true if `host` is an IPv4 literal in a non-public / reserved range:
 * unspecified (0.0.0.0/8), RFC 1918 private, CGNAT (100.64.0.0/10), loopback (127.0.0.0/8),
 * link-local (169.254.0.0/16), IETF protocol / TEST-NET-1 (192.0.0.0/16), benchmarking
 * (198.18.0.0/15), multicast (224.0.0.0/4), and reserved/broadcast (240.0.0.0/4).
 *
 * Returns false if `host` is not an IPv4 literal (so callers screening hostnames can combine it
 * with hostname rules). For resolved IP addresses, use `isBlockedIp` which fails closed.
 */
export function ipv4Blocked(host: string): boolean {
  const octets = parseIpv4(host);
  if (!octets) return false;
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Parses an IPv6 address (with optional `[...]` brackets and `%zone`) into 8 16-bit groups. */
export function parseIpv6(host: string): number[] | null {
  const value = host
    .replace(/^\[|\]$/g, '')
    .split('%', 1)[0]!
    .toLowerCase();
  if (!value.includes(':')) return null;

  const halves = value.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part: string, allowIpv4Tail: boolean): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]!;
      if (allowIpv4Tail && i === tokens.length - 1 && token.includes('.')) {
        const ipv4 = parseIpv4(token);
        if (!ipv4) return null;
        out.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parsePart(halves[0]!, true);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parsePart(halves[0]!, false);
  const right = parsePart(halves[1]!, true);
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * Returns true if `host` is an IPv6 literal in a non-public / reserved range:
 * unspecified (`::/128`), loopback (`::1/128`), IPv4-mapped (`::ffff:0:0/96`),
 * IPv4-compatible (`::/96`), IPv4-translated (`::ffff:0:0:0/96`), NAT64 (`64:ff9b::/96`,
 * `64:ff9b:1::/48`), discard (`100::/64`), unique-local (`fc00::/7`), link-local (`fe80::/10`),
 * deprecated site-local (`fec0::/10`), multicast (`ff00::/8`), or malformed IPv6 syntax.
 *
 * Returns false if `host` does not contain `:` (not an IPv6 literal).
 */
export function ipv6Blocked(host: string): boolean {
  const value = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!value.includes(':')) return false;
  const groups = parseIpv6(value);
  if (!groups) return true; // fail closed on malformed IPv6 literal

  const [g0, g1, g2, g3, g4, g5] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const firstFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // ::/96 (includes ::, ::1, and deprecated IPv4-compatible ::w.x.y.z)
  if (firstFiveZero && g5 === 0) return true;
  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (firstFiveZero && g5 === 0xffff) return true;
  // ::ffff:0:0:0/96 (IPv4-translated RFC 2765)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return true;
  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
  if (
    g0 === 0x0064 &&
    g1 === 0xff9b &&
    ((g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) || g2 === 1)
  )
    return true;
  // 100::/64 (discard-only RFC 6666)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  // fc00::/7 (unique-local)
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local) and fec0::/10 (deprecated site-local)
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (multicast)
  if ((g0 & 0xff00) === 0xff00) return true;
  return false;
}

/**
 * Validates a resolved IP address (IPv4 or IPv6). Fails closed (`true`) if the address is
 * private, reserved, or not a valid IP literal.
 */
export function isBlockedIp(address: string): boolean {
  const trimmed = address.trim();
  if (!trimmed) return true;
  if (parseIpv4(trimmed)) return ipv4Blocked(trimmed);
  if (trimmed.includes(':')) return ipv6Blocked(trimmed);
  return true;
}
