import { describe, expect, it } from 'vitest';
import nextConfig from '../../apps/web/next.config';

function matchSource(source: string, path: string): boolean {
  const pattern = new RegExp(
    `^${source.replace(/\/:path\*/g, '(?:/.*)?').replace(/:[a-z]+/gi, '[^/]+')}$`,
  );
  return pattern.test(path);
}

async function headersFor(path: string): Promise<Map<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const resolved = new Map<string, string>();
  for (const rule of rules) {
    if (!matchSource(rule.source, path)) continue;
    for (const header of rule.headers) {
      resolved.set(header.key.toLowerCase(), header.value);
    }
  }
  return resolved;
}

describe('web security headers', () => {
  it('emits anti-framing and baseline security headers across all routes', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const globalRule = rules.find((rule) => rule.source === '/:path*');

    expect(globalRule).toBeDefined();

    const headerMap = new Map(
      (globalRule?.headers ?? []).map((header) => [header.key.toLowerCase(), header.value]),
    );

    expect(headerMap.get('x-frame-options')).toBe('DENY');
    expect(headerMap.get('content-security-policy')).toMatch(
      /(?:^|;\s*)frame-ancestors\s+'none'(?:\s*;|$)/i,
    );
    expect(headerMap.get('x-content-type-options')).toBe('nosniff');
    expect(headerMap.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });

  it('applies clickjacking and baseline hardening headers across web routes', async () => {
    for (const route of [
      '/',
      '/transactions',
      '/oauth/consent',
      '/oauth/authorize',
      '/mcp/authorize',
    ]) {
      const headers = await headersFor(route);
      expect(headers.get('x-frame-options')).toBe('DENY');
      expect(headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
      expect(headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  it('uses no-referrer on OAuth and MCP authorization routes and strict-origin-when-cross-origin elsewhere', async () => {
    for (const route of ['/oauth/consent', '/oauth/authorize', '/mcp/authorize']) {
      const headers = await headersFor(route);
      expect(headers.get('referrer-policy')).toBe('no-referrer');
    }

    for (const route of ['/', '/transactions', '/settings']) {
      const headers = await headersFor(route);
      expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    }
  });

  it('scopes CSP to frame-ancestors without restricting inline theme bootstrap script', async () => {
    const headers = await headersFor('/oauth/consent');
    const csp = headers.get('content-security-policy') ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('script-src');
  });
});
