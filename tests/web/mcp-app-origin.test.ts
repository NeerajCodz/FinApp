import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_ORIGIN,
  formatTokenEndpointAuthMethod,
  getMcpDashboardUrl,
  getMcpServerUrl,
  resolveAppOrigin,
} from '../../packages/mcp/src/appOrigin';

describe('MCP app origin and auth label helpers', () => {
  it('resolves configured HTTP(S) origins and strips paths or trailing slashes', () => {
    expect(resolveAppOrigin('https://staging.fin.example.com/')).toBe(
      'https://staging.fin.example.com',
    );
    expect(resolveAppOrigin('http://localhost:3000/settings/ai/mcp')).toBe('http://localhost:3000');
  });

  it('falls back to the default origin when unset, blank, or invalid', () => {
    expect(resolveAppOrigin(undefined)).toBe(DEFAULT_APP_ORIGIN);
    expect(resolveAppOrigin('   ')).toBe(DEFAULT_APP_ORIGIN);
    expect(resolveAppOrigin('not-a-url')).toBe(DEFAULT_APP_ORIGIN);
    expect(resolveAppOrigin('javascript:alert(1)')).toBe(DEFAULT_APP_ORIGIN);
  });

  it('builds MCP server and dashboard URLs from configured origin', () => {
    expect(getMcpServerUrl('https://preview.fin.example.com/')).toBe(
      'https://preview.fin.example.com/mcp',
    );
    expect(getMcpDashboardUrl('https://preview.fin.example.com/')).toBe(
      'https://preview.fin.example.com/mcp/dashboard',
    );
    expect(getMcpServerUrl(undefined)).toBe(`${DEFAULT_APP_ORIGIN}/mcp`);
    expect(getMcpDashboardUrl(undefined)).toBe(`${DEFAULT_APP_ORIGIN}/mcp/dashboard`);
  });

  it('formats OAuth token endpoint auth methods into human-readable labels', () => {
    expect(formatTokenEndpointAuthMethod('none')).toBe('Public client (PKCE)');
    expect(formatTokenEndpointAuthMethod('client_secret_basic')).toBe('Client secret (Basic)');
    expect(formatTokenEndpointAuthMethod('client_secret_post')).toBe('Client secret (POST)');
    expect(formatTokenEndpointAuthMethod('private_key_jwt')).toBe('Signed key (JWT)');
    expect(formatTokenEndpointAuthMethod('unknown_method')).toBe('Custom authentication');
  });

  it('uses the fallback for unknown methods that match object property names', () => {
    for (const method of ['constructor', 'toString', 'hasOwnProperty']) {
      expect(formatTokenEndpointAuthMethod(method)).toBe('Custom authentication');
    }
  });
});
