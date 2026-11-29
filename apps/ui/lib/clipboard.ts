/**
 * The command that links workspace packages into another app of the monorepo. The packages are
 * private (never published), so they are added with Bun's `workspace:` protocol.
 */
export function buildAddCommand(
  appDir: string,
  packages: readonly string[] = ['@finapp/ui'],
): string {
  const list = packages.map((name) => `${name}@workspace:*`).join(' ');
  const cwd = appDir.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return cwd ? `bun add --cwd ${cwd} ${list}` : `bun add ${list}`;
}

/** Runs a root script. */
export function buildRunCommand(script: string): string {
  return `bun run ${script}`;
}

/**
 * Copies text with the async Clipboard API, falling back to a hidden textarea where the API is
 * blocked (insecure origins, some embedded previews).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the textarea fallback.
    }
  }
  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
