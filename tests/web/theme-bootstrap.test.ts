import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { darkTokens, lightTokens, type ThemeTokens } from '../../packages/ui/src/tokens';
import { ThemeProvider } from '../../packages/ui/src/web/ThemeProvider';
import { THEME_BOOTSTRAP_SCRIPT, THEME_COLORS } from '../../apps/web/lib/theme-bootstrap';

const REPO_ROOT = resolve(__dirname, '../..');

function toCssVarName(tokenKey: string): string {
  return `--finapp-${tokenKey.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function parseCssDeclarations(block: string): Record<string, string> {
  const declarations: Record<string, string> = {};
  for (const match of block.matchAll(/([-\w]+)\s*:\s*([^;]+);/g)) {
    const [, prop, value] = match;
    if (prop && value) {
      declarations[prop.trim()] = value.trim();
    }
  }
  return declarations;
}

function extractRuleBlock(css: string, selectorSnippet: string): string {
  const idx = css.indexOf(selectorSnippet);
  expect(idx).toBeGreaterThanOrEqual(0);
  const openBrace = css.indexOf('{', idx);
  const closeBrace = css.indexOf('}', openBrace);
  expect(openBrace).toBeGreaterThan(idx);
  expect(closeBrace).toBeGreaterThan(openBrace);
  return css.slice(openBrace + 1, closeBrace);
}

function runBootstrap({
  pathname,
  savedAppearance,
  prefersDark = true,
  throwOnStorage = false,
  throwOnMatchMedia = false,
  existingMetaCount = 2,
}: {
  pathname: string;
  savedAppearance?: string | null;
  prefersDark?: boolean;
  throwOnStorage?: boolean;
  throwOnMatchMedia?: boolean;
  existingMetaCount?: number;
}) {
  const attributes = new Map<string, string>();
  const style: Record<string, string> = {};
  const metas: Array<{
    name: string;
    content: string;
    setAttribute: (key: string, value: string) => void;
  }> = Array.from({ length: existingMetaCount }, () => ({
    name: 'theme-color',
    content: '#000000',
    setAttribute(key: string, value: string) {
      if (key === 'content') this.content = value;
    },
  }));

  const documentElement = {
    style,
    setAttribute(key: string, value: string) {
      attributes.set(key, value);
    },
    getAttribute(key: string) {
      return attributes.get(key) ?? null;
    },
  };

  const head = {
    appendChild(node: { name: string; content: string }) {
      metas.push({
        ...node,
        setAttribute(key: string, value: string) {
          if (key === 'content') this.content = value;
        },
      });
    },
  };

  const doc = {
    documentElement,
    head,
    querySelectorAll(selector: string) {
      return selector === 'meta[name="theme-color"]' ? metas : [];
    },
    createElement() {
      return { name: '', content: '' };
    },
  };

  const win = {
    location: { pathname },
    localStorage: {
      getItem() {
        if (throwOnStorage) throw new Error('Storage blocked');
        return savedAppearance ?? null;
      },
    },
    matchMedia() {
      if (throwOnMatchMedia) throw new Error('matchMedia blocked');
      return { matches: prefersDark };
    },
  };

  vm.runInNewContext(THEME_BOOTSTRAP_SCRIPT, {
    window: win,
    document: doc,
  });

  return {
    theme: attributes.get('data-theme'),
    appearance: attributes.get('data-appearance'),
    colorScheme: style.colorScheme,
    themeColors: metas.map((meta) => meta.content),
  };
}

describe('CSS root light and dark tokens', () => {
  const stylesCss = readFileSync(resolve(REPO_ROOT, 'packages/ui/src/web/styles.css'), 'utf8');

  function expectTokensMatchBlock(block: string, tokens: ThemeTokens, expectedScheme: string) {
    const declarations = parseCssDeclarations(block);
    expect(declarations['color-scheme']).toBe(expectedScheme);
    for (const [key, value] of Object.entries(tokens)) {
      if (typeof value !== 'string') continue;
      const cssVar = toCssVarName(key);
      expect(declarations[cssVar]?.toLowerCase(), `Mismatch for ${cssVar}`).toBe(
        value.toLowerCase(),
      );
    }
  }

  it('matches lightTokens for :root[data-theme="light"] and .finapp-ui-root[data-theme="light"]', () => {
    expect(stylesCss).toContain(":root[data-theme='light']");
    expect(stylesCss).toContain(".finapp-ui-root[data-theme='light']");
    const lightBlock = extractRuleBlock(stylesCss, ":root[data-theme='light']");
    expectTokensMatchBlock(lightBlock, lightTokens, 'light');
  });

  it('matches darkTokens for :root[data-theme="dark"] and .finapp-ui-root[data-theme="dark"]', () => {
    expect(stylesCss).toContain(":root[data-theme='dark']");
    expect(stylesCss).toContain(".finapp-ui-root[data-theme='dark']");
    const darkBlock = extractRuleBlock(stylesCss, ":root[data-theme='dark']");
    expectTokensMatchBlock(darkBlock, darkTokens, 'dark');
  });

  it('uses CSS variables on html in apps/web/app/globals.css', () => {
    const globalsCss = readFileSync(resolve(REPO_ROOT, 'apps/web/app/globals.css'), 'utf8');
    const htmlBlock = extractRuleBlock(globalsCss, 'html {');
    const declarations = parseCssDeclarations(htmlBlock);
    expect(declarations.background).toBe('var(--finapp-background, #000)');
    expect(declarations.color).toBe('var(--finapp-foreground, #fff)');
  });
});

describe('pre-paint theme bootstrap script', () => {
  it('forces dark mode on / even when saved appearance is light', () => {
    const result = runBootstrap({ pathname: '/', savedAppearance: 'light', prefersDark: false });
    expect(result).toEqual({
      theme: 'dark',
      appearance: 'dark',
      colorScheme: 'dark',
      themeColors: [THEME_COLORS.dark, THEME_COLORS.dark],
    });
  });

  it('applies light mode on app routes when saved appearance is light', () => {
    const result = runBootstrap({
      pathname: '/dashboard',
      savedAppearance: 'light',
      prefersDark: true,
    });
    expect(result).toEqual({
      theme: 'light',
      appearance: 'light',
      colorScheme: 'light',
      themeColors: [THEME_COLORS.light, THEME_COLORS.light],
    });
  });

  it('resolves system appearance via matchMedia on light and dark OS', () => {
    const lightOs = runBootstrap({
      pathname: '/sign-in',
      savedAppearance: 'system',
      prefersDark: false,
    });
    expect(lightOs).toEqual({
      theme: 'light',
      appearance: 'system',
      colorScheme: 'light',
      themeColors: [THEME_COLORS.light, THEME_COLORS.light],
    });

    const darkOs = runBootstrap({
      pathname: '/sign-in',
      savedAppearance: 'system',
      prefersDark: true,
    });
    expect(darkOs).toEqual({
      theme: 'dark',
      appearance: 'system',
      colorScheme: 'dark',
      themeColors: [THEME_COLORS.dark, THEME_COLORS.dark],
    });
  });

  it('falls back cleanly to dark mode when storage or matchMedia throws', () => {
    const storageBlocked = runBootstrap({
      pathname: '/dashboard',
      throwOnStorage: true,
      existingMetaCount: 0,
    });
    expect(storageBlocked).toEqual({
      theme: 'dark',
      appearance: 'dark',
      colorScheme: 'dark',
      themeColors: [THEME_COLORS.dark],
    });

    const mediaBlocked = runBootstrap({
      pathname: '/dashboard',
      savedAppearance: 'system',
      throwOnMatchMedia: true,
    });
    expect(mediaBlocked).toEqual({
      theme: 'dark',
      appearance: 'system',
      colorScheme: 'dark',
      themeColors: [THEME_COLORS.dark, THEME_COLORS.dark],
    });
  });
});

describe('ThemeProvider SSR output', () => {
  it('omits inline base palette variables and data-theme when syncDocumentRoot is enabled', () => {
    const html = renderToString(
      React.createElement(ThemeProvider, { syncDocumentRoot: true, children: 'content' }),
    );
    expect(html).toContain('class="finapp-ui-root"');
    expect(html).not.toContain('--finapp-background');
    expect(html).not.toContain('style=');
    expect(html).not.toContain('data-theme=');
  });

  it('emits data-theme without inline base palette styles when forcedMode is provided', () => {
    const lightHtml = renderToString(
      React.createElement(ThemeProvider, { forcedMode: 'light', children: 'light preview' }),
    );
    expect(lightHtml).toContain('data-theme="light"');
    expect(lightHtml).toContain('data-appearance="light"');
    expect(lightHtml).not.toContain('--finapp-background');
    expect(lightHtml).not.toContain('style=');

    const darkHtml = renderToString(
      React.createElement(ThemeProvider, {
        forcedMode: 'dark',
        syncDocumentRoot: true,
        children: 'landing',
      }),
    );
    expect(darkHtml).toContain('data-theme="dark"');
    expect(darkHtml).toContain('data-appearance="dark"');
    expect(darkHtml).not.toContain('--finapp-background');
  });
});
