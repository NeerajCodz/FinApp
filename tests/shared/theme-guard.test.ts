import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../packages/ui/src/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const webPrimitivesDir = join(root, 'web');

const DECORATIVE_BORDER_PATTERN =
  /--finapp-border(?:-subtle)?(?![\w-])|\btokens\.border(?:Subtle)?\b/;

/**
 * Non-interactive layout, display, and chrome primitives in packages/ui/src/web/
 * that intentionally use decorative border tokens (--finapp-border / --finapp-border-subtle).
 * Interactive controls must use --finapp-border-control / tokens.borderControl.
 */
const DECORATIVE_BORDER_WEB_FILES = new Set([
  'AspectRatio.tsx',
  'Bubble.tsx',
  'Chart.tsx',
  'ContextMenu.tsx',
  'DataTable.tsx',
  'HoverCard.tsx',
  'Item.tsx',
  'Kbd.tsx',
  'Marker.tsx',
  'Menubar.tsx',
  'Message.tsx',
  'NavigationMenu.tsx',
  'Spinner.tsx',
  'Table.tsx',
]);

function extractCssRuleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`Expected CSS rule for selector "${selector}"`);
  return match[1]!;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('theme guard', () => {
  it('keeps colour literals out of UI components (tokens only)', () => {
    const offenders: string[] = [];
    for (const path of files(root)) {
      if (!path.endsWith('.tsx')) continue;
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (/#[\da-f]{3,8}\b/i.test(line) && !line.includes('theme-exempt'))
            offenders.push(`${relative(root, path)}:${index + 1}: ${line.trim()}`);
        });
    }
    expect(
      offenders,
      'Use theme tokens, or mark a deliberate literal with // theme-exempt',
    ).toEqual([]);
    // Scans every UI source file; allow for slow disks in the full parallel suite.
  }, 30_000);

  it('keeps decorative border tokens out of interactive web UI controls', () => {
    const offenders: string[] = [];
    for (const path of files(webPrimitivesDir)) {
      if (!path.endsWith('.tsx')) continue;
      const rel = relative(webPrimitivesDir, path);
      if (DECORATIVE_BORDER_WEB_FILES.has(rel)) continue;
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (DECORATIVE_BORDER_PATTERN.test(line) && !line.includes('border-decorative-exempt'))
            offenders.push(`web/${rel}:${index + 1}: ${line.trim()}`);
        });
    }
    expect(
      offenders,
      'Interactive web controls must use --finapp-border-control or tokens.borderControl (mark non-interactive dividers with // border-decorative-exempt)',
    ).toEqual([]);
  }, 30_000);

  it('uses --finapp-border-control for interactive control resting borders in stylesheets', () => {
    const checks: ReadonlyArray<{ file: string; selectors: readonly string[] }> = [
      {
        file: 'packages/ui/src/web/styles.css',
        selectors: ['.finapp-button--outline', '.finapp-input', '.finapp-search-field'],
      },
      {
        file: 'packages/ui/src/finance/web/QuickForm.module.css',
        selectors: [
          '.iconButton',
          '.segment',
          '.amount',
          '.input',
          '.chip',
          '.action',
          '.method',
          '.basis',
          '.thumb',
          '.tile',
        ],
      },
      {
        file: 'apps/admin/app/admin.css',
        selectors: ['.admin-select', '.admin-textarea'],
      },
    ];

    for (const { file, selectors } of checks) {
      const css = readFileSync(join(repoRoot, file), 'utf8');
      for (const selector of selectors) {
        const body = extractCssRuleBody(css, selector);
        expect(body, `${file} ${selector} must use var(--finapp-border-control)`).toContain(
          'var(--finapp-border-control)',
        );
        expect(
          DECORATIVE_BORDER_PATTERN.test(body),
          `${file} ${selector} must not use decorative border tokens`,
        ).toBe(false);
      }
    }
  });
});
