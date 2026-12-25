/**
 * Validates an optional `returnTo` query parameter so full-form creation routes
 * (`/categories/new`, `/accounts/new`) only redirect to safe, same-origin internal paths.
 */
export function safeInternalReturnPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  try {
    const parsed = new URL(trimmed, 'https://finapp.invalid');
    if (parsed.origin !== 'https://finapp.invalid' || !parsed.pathname.startsWith('/')) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
