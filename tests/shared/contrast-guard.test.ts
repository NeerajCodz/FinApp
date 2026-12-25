import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { darkTokens, lightTokens, withAlpha } from '../../packages/ui/src/tokens';
import { widgetCss } from '../../packages/widgets/src/styles';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

type Rgba = { r: number; g: number; b: number; a: number };

function parseHex(hex: string): Rgba {
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(hex);
  if (short) {
    return {
      r: Number.parseInt(short[1]! + short[1]!, 16),
      g: Number.parseInt(short[2]! + short[2]!, 16),
      b: Number.parseInt(short[3]! + short[3]!, 16),
      a: 1,
    };
  }
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})([\da-f]{2})?$/i.exec(hex);
  if (!match) throw new Error(`Expected hex colour, received "${hex}"`);
  return {
    r: Number.parseInt(match[1]!, 16),
    g: Number.parseInt(match[2]!, 16),
    b: Number.parseInt(match[3]!, 16),
    a: match[4] ? Number.parseInt(match[4], 16) / 255 : 1,
  };
}

function compositeOver(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

function relativeLuminance(color: Rgba): number {
  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(color.r) + 0.7152 * linearize(color.g) + 0.0722 * linearize(color.b);
}

function contrastRatio(foregroundHex: string, backgroundHex: string, ...bases: string[]): number {
  let bg = parseHex(backgroundHex);
  for (const baseHex of bases) {
    if (bg.a < 1) bg = compositeOver(bg, parseHex(baseHex));
  }
  const rawFg = parseHex(foregroundHex);
  const fg = rawFg.a < 1 ? compositeOver(rawFg, bg) : rawFg;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function stripVarFunctions(value: string): string {
  let out = value;
  let prev = '';
  while (out !== prev) {
    prev = out;
    out = out.replace(/var\([^()]*\)/g, 'VAR_TOKEN');
  }
  return out;
}

function findHardcodedColorDeclarations(css: string): string[] {
  const offenders: string[] = [];
  const lines = css.split('\n');
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('--'))
      return;
    const decl = /^(color|background|background-color)\s*:\s*([^;]+);?/.exec(trimmed);
    if (!decl) return;
    const stripped = stripVarFunctions(decl[2]!);
    if (/#[\da-f]{3,8}\b/i.test(stripped)) {
      offenders.push(`L${index + 1}: ${trimmed}`);
    }
  });
  return offenders;
}

function extractRuleBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blocks: string[] = [];
  for (const match of css
    .replaceAll('\r\n', '\n')
    .matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g'))) {
    if (match[1]) blocks.push(match[1]);
  }
  expect(blocks.length, `Expected CSS rule for "${selector}"`).toBeGreaterThan(0);
  return blocks.join('\n');
}

function parseDeclarations(block: string): Record<string, string> {
  const declarations: Record<string, string> = {};
  for (const match of block.matchAll(/([-\w]+)\s*:\s*([^;]+);/g)) {
    const [, prop, value] = match;
    if (prop && value) {
      declarations[prop.trim()] = value.trim();
    }
  }
  return declarations;
}

describe('CSS contrast and semantic token guard', () => {
  it('keeps hardcoded hex colour/background literals out of apps/web/app/mcp.css', () => {
    const mcpCss = readFileSync(resolve(REPO_ROOT, 'apps/web/app/mcp.css'), 'utf8');
    expect(findHardcodedColorDeclarations(mcpCss)).toEqual([]);

    const primaryButton = parseDeclarations(extractRuleBlock(mcpCss, '.mcp-button.is-primary'));
    expect(primaryButton.color).toContain('var(--finapp-primary-foreground');
    expect(primaryButton.background).toBe('var(--mcp-accent)');

    expect(
      contrastRatio(lightTokens.primaryForeground, lightTokens.primary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens.primaryForeground, darkTokens.primary)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('keeps hardcoded hex colour/background literals out of apps/web/app/mcp/auth.css', () => {
    const authCss = readFileSync(resolve(REPO_ROOT, 'apps/web/app/mcp/auth.css'), 'utf8');
    expect(findHardcodedColorDeclarations(authCss)).toEqual([]);
    expect(authCss).not.toContain('#d7ff87');

    const accessLink = parseDeclarations(
      extractRuleBlock(authCss, '.mcp-access-page a:not(.finapp-skip-link)'),
    );
    expect(accessLink.color).toBe('inherit');

    const storyEm = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-story em'));
    expect(storyEm.color).toBe('var(--access-muted)');

    const details = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-details'));
    const detailsSummary = parseDeclarations(
      extractRuleBlock(authCss, '.mcp-access-details summary'),
    );
    const detailsDd = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-details dd'));
    expect(details.background).toContain('var(--finapp-surface-subtle');
    expect(detailsSummary.color).toContain('var(--finapp-foreground-strong');
    expect(detailsDd.color).toContain('var(--finapp-foreground');

    const scope = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-scope'));
    const scopeHover = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-scope:hover'));
    expect(scope.background).toContain('var(--finapp-surface-subtle');
    expect(scopeHover.background).toContain('var(--finapp-surface-raised');

    const actionsBtn = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-actions button'));
    const primaryLink = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-primary'));
    const hoverRule = parseDeclarations(
      extractRuleBlock(
        authCss,
        '.mcp-access-primary:hover,\n.mcp-access-actions button:not(:disabled):hover',
      ),
    );
    expect(actionsBtn.color).toContain('var(--finapp-primary-foreground');
    expect(primaryLink.color).toContain('var(--finapp-primary-foreground');
    expect(hoverRule.filter).toBe('brightness(1.06)');

    const errorBanner = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-error'));
    expect(errorBanner.color).toContain('var(--finapp-destructive');
    expect(errorBanner.background).toContain('var(--finapp-destructive-soft');

    const currentStep = parseDeclarations(
      extractRuleBlock(authCss, '.mcp-access-steps li[aria-current] > span'),
    );
    const stepStrong = parseDeclarations(extractRuleBlock(authCss, '.mcp-access-steps strong'));
    expect(currentStep.color).toContain('var(--finapp-primary-foreground');
    expect(stepStrong.color).toContain('var(--finapp-foreground');

    for (const [mode, tokens] of [
      ['light', lightTokens],
      ['dark', darkTokens],
    ] as const) {
      expect(
        contrastRatio(tokens.foregroundMuted, tokens.background),
        `${mode} .mcp-access-story em`,
      ).toBeGreaterThanOrEqual(4.5);

      const raisedBg = compositeOver(parseHex(tokens.surfaceRaised), parseHex(tokens.background));
      const raisedHex = `#${[raisedBg.r, raisedBg.g, raisedBg.b]
        .map((c) => Math.round(c).toString(16).padStart(2, '0'))
        .join('')}`;

      expect(
        contrastRatio(tokens.foregroundStrong, tokens.surfaceSubtle, raisedHex),
        `${mode} .mcp-access-details summary`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(tokens.foreground, tokens.surfaceSubtle, raisedHex),
        `${mode} .mcp-access-details dd / .mcp-access-scope`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(tokens.destructive, withAlpha(tokens.destructive, 0.14), tokens.background),
        `${mode} .mcp-access-error`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(tokens.foreground, tokens.background),
        `${mode} .mcp-access-steps strong`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('does not force dark mode on MCP auth screens', () => {
    const authScreens = [
      'apps/web/app/mcp/login/screen.tsx',
      'apps/web/app/mcp/authorize/screen.tsx',
      'apps/web/app/oauth/consent/screen.tsx',
    ];
    for (const screenPath of authScreens) {
      const source = readFileSync(resolve(REPO_ROOT, screenPath), 'utf8');
      expect(source, screenPath).not.toContain('forcedMode="dark"');
    }
  });

  it('uses semantic primary tokens on shared .finapp-skip-link with >= 4.5:1 contrast', () => {
    const uiStyles = readFileSync(resolve(REPO_ROOT, 'packages/ui/src/web/styles.css'), 'utf8');
    const skipLink = parseDeclarations(extractRuleBlock(uiStyles, '.finapp-skip-link'));
    expect(skipLink.color).toBe('var(--finapp-primary-foreground)');
    expect(skipLink.background).toBe('var(--finapp-primary)');

    expect(
      contrastRatio(lightTokens.primaryForeground, lightTokens.primary),
      'light SkipLink',
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkTokens.primaryForeground, darkTokens.primary),
      'dark SkipLink',
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('uses --finapp-foreground-subtle for SearchField placeholders with >= 4.5:1 contrast', () => {
    const uiStyles = readFileSync(resolve(REPO_ROOT, 'packages/ui/src/web/styles.css'), 'utf8');
    const placeholder = parseDeclarations(
      extractRuleBlock(uiStyles, '.finapp-search-field__input::placeholder'),
    );
    expect(placeholder.color).toBe('var(--finapp-foreground-subtle)');
    expect(placeholder.opacity).toBe('1');

    expect(
      contrastRatio(
        lightTokens.foregroundSubtle,
        lightTokens.surfaceSubtle,
        lightTokens.background,
      ),
      'light SearchField placeholder',
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(darkTokens.foregroundSubtle, darkTokens.surfaceSubtle, darkTokens.background),
      'dark SearchField placeholder',
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('meets WCAG AA contrast for widget light and dark tokens including --expense', () => {
    const light = parseDeclarations(extractRuleBlock(widgetCss, ':root'));
    const dark = {
      ...light,
      ...parseDeclarations(extractRuleBlock(widgetCss, ":root[data-theme='dark']")),
    };

    expect(light['--expense']).toBe(lightTokens.expense);
    expect(dark['--expense']).toBe(darkTokens.expense);

    for (const [mode, vars] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      const panel = vars['--panel']!;
      const panel2 = vars['--panel2']!;

      expect(
        contrastRatio(vars['--expense']!, panel),
        `${mode} widget --expense on --panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--expense']!, panel2),
        `${mode} widget --expense on --panel2`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--income']!, panel),
        `${mode} widget --income on --panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--warn']!, panel),
        `${mode} widget --warn on --panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--text']!, panel),
        `${mode} widget --text on --panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--muted']!, panel),
        `${mode} widget --muted on --panel`,
      ).toBeGreaterThanOrEqual(4.5);
      const [ink, accent] = ['--accent-ink', '--accent'].map((name) => {
        const value = vars[name]!;
        const ref = /^var\((--[-\w]+)\)$/.exec(value)?.[1];
        return ref ? vars[ref]! : value;
      });
      expect(
        contrastRatio(ink!, accent!),
        `${mode} widget --accent-ink on --accent`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
