import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');

function readStylesheet(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

describe('input focus-ring CSS tokens and forced-colors safeguards', () => {
  it('moves InputOTP focus ring onto visible .finapp-otp__cells with shared tokens and fallbacks', () => {
    const css = readStylesheet('packages/ui/src/web/styles.css');

    expect(css).not.toMatch(/\.finapp-otp__input:focus-visible\s*\{/);
    expect(css).toMatch(
      /\.finapp-otp:has\(\.finapp-otp__input:focus-visible\)\s+\.finapp-otp__cells\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width\)\s+solid\s+var\(--finapp-focus-ring-color\)/s,
    );
    expect(css).toMatch(
      /@supports\s+not\s+selector\(:has\(\*\)\)\s*\{[^}]*\.finapp-otp:focus-within\s+\.finapp-otp__cells\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width\)\s+solid\s+var\(--finapp-focus-ring-color\)/s,
    );
    expect(css).toMatch(
      /@media\s*\(forced-colors:\s*active\)[\s\S]*\.finapp-otp:has\(\.finapp-otp__input:focus-visible\)\s+\.finapp-otp__cells/,
    );
  });

  it('replaces outline suppression in QuickForm.module.css with shared focus-ring tokens', () => {
    const css = readStylesheet('packages/ui/src/finance/web/QuickForm.module.css');

    expect(css).not.toMatch(/\.input:focus\s*\{[^}]*outline:\s*(none|0)\b/s);
    expect(css).toMatch(
      /\.input:focus-visible\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width,\s*2px\)\s+solid\s+var\(--finapp-ring\)/s,
    );
    expect(css).toMatch(
      /\.amount:has\(\.amountInput:focus-visible\)\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width,\s*2px\)\s+solid\s+var\(--finapp-ring\)/s,
    );
    expect(css).toMatch(
      /@supports\s+not\s+selector\(:has\(\*\)\)\s*\{[^}]*\.amount:focus-within\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width,\s*2px\)\s+solid\s+var\(--finapp-ring\)/s,
    );
    expect(css).toMatch(/@media\s*\(forced-colors:\s*active\)/);
  });

  it('removes outline: none from AI keys inputs and adds them to the shared focus-visible rule', () => {
    const css = readStylesheet('apps/web/app/(finance)/settings/ai/keys/keys.module.css');

    expect(css).not.toMatch(/\.form\s+input:focus\s*\{[^}]*outline:\s*(none|0)\b/s);
    expect(css).toMatch(
      /\.form\s+input:focus-visible[\s\S]*?outline:\s*2px\s+solid\s+var\(--finapp-ring\)/,
    );
    expect(css).toMatch(/@media\s*\(forced-colors:\s*active\)/);
  });

  it('compensates borderless .mcp-search input with wrapper focus outline and fallback', () => {
    const css = readStylesheet('apps/web/app/mcp.css');

    expect(css).toMatch(
      /\.mcp-search:has\(input:focus-visible\)\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--finapp-ring,\s*var\(--mcp-accent\)\)/s,
    );
    expect(css).toMatch(
      /@supports\s+not\s+selector\(:has\(\*\)\)\s*\{[^}]*\.mcp-search:focus-within\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--finapp-ring,\s*var\(--mcp-accent\)\)/s,
    );
    expect(css).toMatch(/@media\s*\(forced-colors:\s*active\)/);
  });

  it('removes outline: none from docs search dialog input and applies inset focus-visible ring', () => {
    const css = readStylesheet('apps/docs/app/docs.css');

    expect(css).not.toMatch(/\.search-dialog\s+input\s*\{[^}]*outline:\s*(none|0)\b/s);
    expect(css).toMatch(
      /\.search-dialog\s+input:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--finapp-ring\);\s*outline-offset:\s*-2px;/s,
    );
    expect(css).toMatch(/@media\s*\(forced-colors:\s*active\)/);
  });
});
