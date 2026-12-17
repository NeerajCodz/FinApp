import { describe, expect, it } from 'vitest';
import nextConfig from '../../apps/web/next.config';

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
});
