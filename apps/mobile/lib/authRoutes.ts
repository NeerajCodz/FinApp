export function isGroupInvitationToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}
/**
 * Accept only a same-origin MCP route. URL parsing also rejects paths whose
 * dot segments would escape `/mcp/`, while the prefix check rejects relatives.
 */
export function isMcpReturnPath(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/mcp/') ||
    value.startsWith('//') ||
    value.includes('\\')
  ) {
    return false;
  }
  try {
    const target = new URL(value, 'https://finapp.invalid');
    return target.origin === 'https://finapp.invalid' && target.pathname.startsWith('/mcp/');
  } catch {
    return false;
  }
}

/** Allow the caller to return only to an internal public list-link route after sign-in. */
export function isPublicListReturnPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (/^\/(?:list|lists)\/shared\/[0-9a-f]{64}$/.test(value) ||
      /^\/lists\/[A-Za-z0-9_-]+$/.test(value)) &&
    !value.includes('\\')
  );
}

export function isAuthReturnPath(value: unknown): value is string {
  return isMcpReturnPath(value) || isPublicListReturnPath(value);
}
