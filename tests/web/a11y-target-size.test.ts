import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');

function read(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

describe('WCAG 2.2 SC 2.5.8 minimum target size CSS enforcement', () => {
  it('stretches SearchField input and sizes clear button with --finapp-target-min', () => {
    const css = read('packages/ui/src/web/styles.css');

    expect(css).toContain('--finapp-target-min: 24px;');
    expect(css).toMatch(
      /\.finapp-search-field__input\s*\{[^}]*align-self:\s*stretch;[^}]*min-height:\s*var\(--finapp-target-min,\s*24px\);/s,
    );
    expect(css).toMatch(
      /\.finapp-search-field__clear\s*\{[^}]*width:\s*var\(--finapp-target-min,\s*24px\);[^}]*height:\s*var\(--finapp-target-min,\s*24px\);[^}]*flex:\s*0\s+0\s+var\(--finapp-target-min,\s*24px\);/s,
    );
  });

  it('enforces --finapp-target-min on MCP back link and footer links', () => {
    const css = read('apps/web/app/mcp.css');

    expect(css).toMatch(
      /\.mcp-back-link\s*\{[^}]*min-width:\s*var\(--finapp-target-min,\s*24px\);[^}]*min-height:\s*44px;/s,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.mcp-back-link\s*\{[^}]*justify-content:\s*center;[^}]*min-width:\s*var\(--finapp-target-min,\s*24px\);/s,
    );
    expect(css).toMatch(
      /\.mcp-workspace-footer\s+a\s*\{[^}]*min-width:\s*var\(--finapp-target-min,\s*24px\);[^}]*min-height:\s*var\(--finapp-target-min,\s*24px\);/s,
    );
  });

  it('enforces --finapp-target-min with flex centering on docs copy buttons and TOC links', () => {
    const css = read('apps/docs/app/docs.css');

    expect(css).toMatch(
      /\.copy\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;[^}]*min-width:\s*var\(--finapp-target-min,\s*24px\);[^}]*min-height:\s*var\(--finapp-target-min,\s*24px\);/s,
    );
    expect(css).toMatch(
      /\.toc\s+a\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*min-width:\s*var\(--finapp-target-min,\s*24px\);[^}]*min-height:\s*var\(--finapp-target-min,\s*24px\);/s,
    );
  });
});
