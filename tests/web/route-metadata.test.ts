import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatDocumentTitle } from '@finapp/ui/web';

const repoRoot = resolve(process.cwd(), '../..');

function collectPageFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectPageFiles(full));
    } else if (entry === 'page.tsx') {
      results.push(full);
    }
  }
  return results.sort();
}

function isClientModule(source: string): boolean {
  return /^\s*['"]use client['"];?/m.test(source);
}

function hasGenerateMetadata(source: string): boolean {
  return /\bexport\s+(?:async\s+)?function\s+generateMetadata\b/.test(source);
}

function extractStaticTitle(
  source: string,
): { kind: 'string' | 'absolute' | 'object'; value: string; hasTemplate: boolean } | null {
  if (!/\bexport\s+const\s+metadata\b/.test(source)) return null;
  const absoluteMatch = source.match(
    /\btitle\s*:\s*\{[\s\S]*?\babsolute\s*:\s*(['"`])([^'"`]+)\1[\s\S]*?\}/,
  );
  if (absoluteMatch) {
    return { kind: 'absolute', value: absoluteMatch[2]!.trim(), hasTemplate: false };
  }
  const defaultMatch = source.match(
    /\btitle\s*:\s*\{[\s\S]*?\bdefault\s*:\s*(['"`])([^'"`]+)\1[\s\S]*?\}/,
  );
  if (defaultMatch) {
    const hasTemplate = /\btemplate\s*:\s*['"`]%s\s*·\s*Finapp(?:\s+Admin)?['"`]/.test(source);
    return { kind: 'object', value: defaultMatch[2]!.trim(), hasTemplate };
  }
  const stringMatch = source.match(/\btitle\s*:\s*(['"])([^'"]+)\1/);
  if (stringMatch) {
    return { kind: 'string', value: stringMatch[2]!.trim(), hasTemplate: false };
  }
  return null;
}

const SHARED_GROUP_LAYOUTS = new Set([
  'apps/web/app/layout.tsx',
  'apps/web/app/(finance)/layout.tsx',
  'apps/admin/app/layout.tsx',
  'apps/admin/app/(console)/layout.tsx',
]);

function auditAppRoutes(appDirRel: string, brandPattern: RegExp) {
  const appDir = join(repoRoot, appDirRel);
  const pages = collectPageFiles(appDir);
  const missing: string[] = [];
  const clientWithMetadata: string[] = [];
  const duplicatedBrand: string[] = [];
  const nonLeafLayoutMissingTemplate: string[] = [];

  for (const pagePath of pages) {
    const pageRel = relative(repoRoot, pagePath).replaceAll('\\', '/');
    const pageSource = readFileSync(pagePath, 'utf8');
    const pageIsClient = isClientModule(pageSource);
    const pageHasDynamicMeta = hasGenerateMetadata(pageSource);
    const pageStaticTitle = extractStaticTitle(pageSource);

    if (pageIsClient && (pageHasDynamicMeta || pageStaticTitle)) {
      clientWithMetadata.push(pageRel);
    }

    let resolvedTitle = !pageIsClient ? pageStaticTitle : null;
    let covered = !pageIsClient && (pageHasDynamicMeta || Boolean(pageStaticTitle?.value));

    if (!covered) {
      const pageDir = dirname(pagePath);
      const siblingLayoutPath = join(pageDir, 'layout.tsx');
      const siblingLayoutRel = relative(repoRoot, siblingLayoutPath).replaceAll('\\', '/');
      if (existsSync(siblingLayoutPath) && !SHARED_GROUP_LAYOUTS.has(siblingLayoutRel)) {
        const layoutSource = readFileSync(siblingLayoutPath, 'utf8');
        const layoutIsClient = isClientModule(layoutSource);
        const layoutHasDynamicMeta = hasGenerateMetadata(layoutSource);
        const layoutStaticTitle = extractStaticTitle(layoutSource);

        if (layoutIsClient && (layoutHasDynamicMeta || layoutStaticTitle)) {
          clientWithMetadata.push(siblingLayoutRel);
        }

        if (!layoutIsClient && (layoutHasDynamicMeta || Boolean(layoutStaticTitle?.value))) {
          covered = true;
          resolvedTitle = layoutStaticTitle;
          const hasChildRoutes = pages.some(
            (candidate) => candidate !== pagePath && candidate.startsWith(`${pageDir}/`),
          );
          if (hasChildRoutes && !layoutStaticTitle?.hasTemplate) {
            nonLeafLayoutMissingTemplate.push(siblingLayoutRel);
          }
        }
      }
    }

    if (!covered) {
      missing.push(pageRel);
    }

    if (
      resolvedTitle &&
      resolvedTitle.kind !== 'absolute' &&
      brandPattern.test(resolvedTitle.value)
    ) {
      duplicatedBrand.push(`${pageRel} ("${resolvedTitle.value}")`);
    }
  }

  return { pages, missing, clientWithMetadata, duplicatedBrand, nonLeafLayoutMissingTemplate };
}

describe('root layout metadata templates', () => {
  it('configures title.default and title.template in apps/web/app/layout.tsx', () => {
    const source = readFileSync(join(repoRoot, 'apps/web/app/layout.tsx'), 'utf8');
    expect(source).toMatch(/\btitle\s*:\s*\{[\s\S]*?\bdefault\s*:\s*['"][^'"]+['"]/);
    expect(source).toMatch(/\btemplate\s*:\s*['"]%s · Finapp['"]/);
  });

  it('configures title.default and title.template in apps/admin/app/layout.tsx', () => {
    const source = readFileSync(join(repoRoot, 'apps/admin/app/layout.tsx'), 'utf8');
    expect(source).toMatch(/\btitle\s*:\s*\{[\s\S]*?\bdefault\s*:\s*['"]Finapp Admin['"]/);
    expect(source).toMatch(/\btemplate\s*:\s*['"]%s · Finapp Admin['"]/);
  });

  it('uses an absolute title on apps/web/app/page.tsx to avoid brand duplication', () => {
    const source = readFileSync(join(repoRoot, 'apps/web/app/page.tsx'), 'utf8');
    const title = extractStaticTitle(source);
    expect(title?.kind).toBe('absolute');
    expect(title?.value).toBeTruthy();
  });
});

describe('apps/web route metadata coverage', () => {
  it('ensures every page.tsx under apps/web/app exports a server-rendered title without brand duplication', () => {
    const result = auditAppRoutes('apps/web/app', /\bfinapp\b/i);
    expect(result.pages.length).toBeGreaterThan(0);
    expect(result.missing, 'Routes missing server metadata title').toEqual([]);
    expect(result.clientWithMetadata, 'Client modules exporting Next.js metadata').toEqual([]);
    expect(result.duplicatedBrand, 'Routes duplicating the Finapp brand suffix').toEqual([]);
    expect(
      result.nonLeafLayoutMissingTemplate,
      'Non-leaf segment layouts resetting title.template',
    ).toEqual([]);
  });
});

describe('apps/admin route metadata coverage', () => {
  it('ensures every page.tsx under apps/admin/app exports a server-rendered title without brand duplication', () => {
    const result = auditAppRoutes('apps/admin/app', /\bfinapp(?:\s+admin)?\b/i);
    expect(result.pages.length).toBeGreaterThan(0);
    expect(result.missing, 'Admin routes missing server metadata title').toEqual([]);
    expect(result.clientWithMetadata, 'Admin client modules exporting Next.js metadata').toEqual(
      [],
    );
    expect(result.duplicatedBrand, 'Admin routes duplicating the brand suffix').toEqual([]);
    expect(
      result.nonLeafLayoutMissingTemplate,
      'Admin non-leaf segment layouts resetting title.template',
    ).toEqual([]);
  });
});

describe('formatDocumentTitle', () => {
  it('formats dynamic titles with the app suffix and ignores blank values', () => {
    expect(formatDocumentTitle('Weekend trip', 'Finapp')).toBe('Weekend trip · Finapp');
    expect(formatDocumentTitle('  Ticket #42  ', 'Finapp Admin')).toBe('Ticket #42 · Finapp Admin');
    expect(formatDocumentTitle('', 'Finapp')).toBeNull();
    expect(formatDocumentTitle('   ', 'Finapp')).toBeNull();
    expect(formatDocumentTitle(null, 'Finapp')).toBeNull();
    expect(formatDocumentTitle(undefined, 'Finapp')).toBeNull();
  });
});
