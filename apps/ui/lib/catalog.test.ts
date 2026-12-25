import { describe, expect, it } from 'vitest';
import {
  CATALOG,
  CATALOG_CATEGORIES,
  documentedExports,
  getEntry,
  importSnippet,
  searchCatalog,
} from './catalog';
import { readRepoFile, valueExports } from './testing/source';

const webExports = valueExports(readRepoFile('packages/ui/src/web/index.tsx'));
const nativeExports = valueExports(readRepoFile('packages/ui/src/native/index.tsx'));
const chartExports = valueExports(readRepoFile('packages/ui/src/charts/web/index.ts'));
const nativeChartExports = valueExports(readRepoFile('packages/ui/src/charts/native/index.ts'));
const analyticsExports = valueExports(readRepoFile('packages/ui/src/analytics/web/index.ts'));
const nativeAnalyticsExports = valueExports(
  readRepoFile('packages/ui/src/analytics/native/index.ts'),
);

/** Non-component helpers exported next to the primitives. */
const WEB_HELPERS = new Set([
  'getTouchTargetStyle',
  'useCopyStatus',
  'useRovingFocus',
  'useGridNavigation',
  'useDialogFocus',
  'createHoverFocusPopupController',
  'DEFAULT_HOVER_CLOSE_DELAY_MS',
  'useHoverFocusPopup',
  'useModalFocusTrap',
  'usePopoverDismiss',
  'useRovingMenu',
  'useResponsiveDrawer',
  'formatDocumentTitle',
  'useDocumentTitle',
]);
const CHART_COMPONENTS = [...chartExports].filter((name) => /^[A-Z]/.test(name));

describe('catalog', () => {
  it('documents every component exported by @finapp/ui/web', () => {
    const documented = documentedExports('@finapp/ui/web');
    const missing = [...webExports].filter(
      (name) => !WEB_HELPERS.has(name) && !documented.has(name),
    );
    expect(missing).toEqual([]);
  });

  it('documents every chart component exported by @finapp/ui/charts', () => {
    const documented = documentedExports('@finapp/ui/charts');
    expect(CHART_COMPONENTS.filter((name) => !documented.has(name))).toEqual([]);
  });

  it('only documents exports that exist', () => {
    const sources = {
      '@finapp/ui/web': webExports,
      '@finapp/ui/charts': chartExports,
      '@finapp/ui/analytics': analyticsExports,
    } as const;
    for (const entry of CATALOG) {
      for (const name of entry.exports) {
        expect(sources[entry.importPath].has(name), `${entry.slug}: ${name}`).toBe(true);
      }
    }
  });

  it('marks native parity only where the native build exports the same names', () => {
    const nativeSources = {
      '@finapp/ui/web': nativeExports,
      '@finapp/ui/charts': nativeChartExports,
      '@finapp/ui/analytics': nativeAnalyticsExports,
    } as const;
    for (const entry of CATALOG.filter((item) => item.native)) {
      for (const name of entry.exports) {
        expect(nativeSources[entry.importPath].has(name), `${entry.slug}: ${name}`).toBe(true);
      }
    }
  });

  it('has unique slugs, known categories and valid related links', () => {
    const slugs = CATALOG.map((entry) => entry.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const entry of CATALOG) {
      expect(CATALOG_CATEGORIES).toContain(entry.category);
      expect(entry.a11y.length).toBeGreaterThan(0);
      for (const related of entry.related ?? []) {
        expect(getEntry(related), `${entry.slug} → ${related}`).toBeDefined();
      }
    }
  });

  it('points every entry at a source file that exports it', () => {
    for (const entry of CATALOG) {
      const source = readRepoFile(entry.source);
      expect(source, entry.slug).toContain(entry.exports[0]!);
    }
  });

  it('ranks exact and prefix matches first', () => {
    expect(searchCatalog('button')[0]!.slug).toBe('button');
    expect(searchCatalog('donu')[0]!.slug).toBe('donut-chart');
    expect(searchCatalog('autocomplete').map((entry) => entry.slug)).toContain('combobox');
    expect(searchCatalog('   ')).toHaveLength(CATALOG.length);
    expect(searchCatalog('zzzz-nothing')).toEqual([]);
  });

  it('builds import snippets from the entry exports', () => {
    expect(importSnippet(getEntry('sidebar')!)).toBe(
      "import { Sidebar, SidebarHeader, SidebarContent, SidebarFooter, SidebarItem } from '@finapp/ui/web';",
    );
  });
});
