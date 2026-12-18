export const DEFAULT_APP_ORIGIN = 'https://fin.neeraj.fyi';

/**
 * Resolves the configured public app origin (from `NEXT_PUBLIC_APP_URL` or `EXPO_PUBLIC_APP_URL`),
 * falling back to Finapp's production origin if unset or invalid.
 */
export function resolveAppOrigin(configured?: string | null): string {
  const raw = configured?.trim();
  if (!raw) return DEFAULT_APP_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // Ignore malformed environment values and use the default origin.
  }
  return DEFAULT_APP_ORIGIN;
}

export function getMcpServerUrl(configuredOrigin?: string | null): string {
  return `${resolveAppOrigin(configuredOrigin)}/mcp`;
}

export function getMcpDashboardUrl(configuredOrigin?: string | null): string {
  return `${resolveAppOrigin(configuredOrigin)}/mcp/dashboard`;
}

const AUTH_METHOD_LABELS = new Map([
  ['none', 'Public client (PKCE)'],
  ['client_secret_basic', 'Client secret (Basic)'],
  ['client_secret_post', 'Client secret (POST)'],
  ['private_key_jwt', 'Signed key (JWT)'],
]);

/** Maps raw OAuth `token_endpoint_auth_method` values to human-readable labels. */
export function formatTokenEndpointAuthMethod(method: string): string {
  return AUTH_METHOD_LABELS.get(method) ?? 'Custom authentication';
}
